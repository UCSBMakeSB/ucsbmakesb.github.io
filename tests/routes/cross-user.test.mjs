import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  DRAFT_COOKIE,
  formRequest,
  getRequest,
  jsonRequest,
  pdf,
} from "../support/helpers.mjs";
import { addApplication, addDraft, addUser, db, resetDb, signInAs } from "../support/fakes/db.mjs";

const settings = await import("../../app/api/settings/route.js");
const profile = await import("../../app/api/profile/route.js");
const application = await import("../../app/api/application/route.js");
const claimDraft = await import("../../app/api/apply/claim-draft/route.js");

const appFor = (user) => db.tables.applications.find((row) => row.user_id === user.id);

describe("cross-user application access", () => {
  let alice;
  let bob;

  beforeEach(() => {
    resetDb();
    alice = addUser({ email: "alice@ucsb.edu" });
    bob = addUser({ email: "bob@ucsb.edu" });
    addApplication({ user: alice, preferred_first_name: "Alice", resume_path: `applications/${alice.id}.pdf` });
    addApplication({ user: bob, preferred_first_name: "Bob", resume_path: `applications/${bob.id}.pdf` });
    db.storage.set(`resumes/applications/${alice.id}.pdf`, { size: 1 });
    db.storage.set(`resumes/applications/${bob.id}.pdf`, { size: 1 });
  });

  it("GET /api/application returns only the signed-in user's application", async () => {
    signInAs(alice);
    const asAlice = await (await application.GET(getRequest("/api/application"))).json();
    assert.equal(asAlice.account.firstName, "Alice");
    assert.equal(asAlice.account.email, "alice@ucsb.edu");

    signInAs(bob);
    const asBob = await (await application.GET(getRequest("/api/application"))).json();
    assert.equal(asBob.account.firstName, "Bob");
    assert.equal(asBob.account.email, "bob@ucsb.edu");
  });

  it("identity comes from the session, never from request parameters", async () => {
    signInAs(alice);
    const response = await application.GET(
      getRequest(`/api/application?user_id=${bob.id}&userId=${bob.id}&email=bob@ucsb.edu`, {
        headers: { "x-user-id": bob.id },
      }),
    );
    assert.equal((await response.json()).account.firstName, "Alice");
  });

  it("PATCH /api/profile edits only the caller's row and ignores injected identity fields", async () => {
    signInAs(alice);
    const response = await profile.PATCH(
      jsonRequest("/api/profile", {
        method: "PATCH",
        body: {
          preferredFirstName: "Mallory",
          user_id: bob.id,
          id: appFor(bob).id,
          email: "bob@ucsb.edu",
          resume_path: "applications/stolen.pdf",
        },
      }),
    );
    assert.equal(response.status, 200);
    assert.equal(appFor(alice).preferred_first_name, "Mallory");
    assert.equal(appFor(alice).user_id, alice.id, "ownership must not be reassignable");
    assert.equal(appFor(alice).email, "alice@ucsb.edu");
    assert.equal(appFor(alice).resume_path, `applications/${alice.id}.pdf`);
    assert.equal(appFor(bob).preferred_first_name, "Bob");
    assert.equal(appFor(bob).email, "bob@ucsb.edu");
  });

  it("PATCH /api/profile preserves an existing school bucket and rejects a new one", async () => {
    signInAs(alice);
    appFor(alice).school = "other-cc";
    const save = (body) => profile.PATCH(jsonRequest("/api/profile", { method: "PATCH", body }));

    assert.equal((await save({ school: "other-cc" })).status, 200);
    assert.equal((await save({ school: "other-cc", mobileNumber: "555-0100" })).status, 200);
    assert.equal(appFor(alice).mobile_number, "555-0100");
    assert.equal(appFor(alice).school, "other-cc");
    assert.equal((await save({ school: "out-of-state" })).status, 400);
    assert.equal((await save({ school: "Stanford University" })).status, 200);
    assert.equal(appFor(alice).school, "Stanford University");
  });

  it("PATCH /api/settings (profile) edits only the caller's row", async () => {
    signInAs(alice);
    const response = await settings.PATCH(
      jsonRequest("/api/settings", {
        method: "PATCH",
        body: { section: "profile", firstName: "Alicia", lastName: "Gaucho", user_id: bob.id },
      }),
    );
    assert.equal(response.status, 200);
    assert.equal(appFor(alice).preferred_first_name, "Alicia");
    assert.equal(appFor(bob).preferred_first_name, "Bob");
    assert.equal(appFor(bob).last_name, "Student");
  });

  it("PATCH /api/application lets the caller edit application questions after review", async () => {
    signInAs(alice);
    db.tables.decisions.push({
      application_id: appFor(alice).id,
      user_id: alice.id,
      reviewed: true,
      accepted: false,
      wave: 1,
    });
    const form = new FormData();
    for (let question = 1; question <= 8; question += 1) {
      form.set(`application_question_${question}`, `Answer ${question}`);
    }
    const response = await application.PATCH(formRequest("/api/application", form, { method: "PATCH" }));
    assert.equal(response.status, 200);

    assert.equal(appFor(bob).application_question_1, undefined);
    for (let question = 1; question <= 8; question += 1) {
      assert.equal(
        appFor(alice)[`application_question_${question}`],
        `Answer ${question}`,
      );
    }
    assert.equal(
      db.queries.some(({ table }) => table === "decisions"),
      false,
      "application saves do not query the decisions table",
    );
    assert.equal(appFor(alice).resume_path, `applications/${alice.id}.pdf`);
    assert.ok(db.storage.has(`resumes/applications/${bob.id}.pdf`), "bob's resume is untouched");
  });

  it("PATCH /api/profile replaces resumes even when complete and decided", async () => {
    signInAs(alice);
    appFor(alice).complete = true;
    db.tables.decisions.push({
      application_id: appFor(alice).id,
      user_id: alice.id,
      reviewed: true,
      accepted: true,
      wave: 1,
    });

    const form = new FormData();
    form.set("resume", pdf("new-resume.pdf"));
    const response = await profile.PATCH(
      formRequest("/api/profile", form, { method: "PATCH" }),
    );
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.account.complete, true);
    assert.equal(data.account.resume.name, appFor(alice).resume_path.split("/").pop());
    assert.ok(appFor(alice).resume_path.startsWith(`applications/${alice.id}-`));
    assert.ok(db.storage.has(`resumes/${appFor(alice).resume_path}`));
    assert.ok(!db.storage.has(`resumes/applications/${alice.id}.pdf`));
    assert.ok(db.storage.has(`resumes/applications/${bob.id}.pdf`));
    assert.equal(
      db.queries.some(({ table }) => table === "decisions"),
      false,
      "resume uploads do not query the decisions table",
    );
  });

  it("rejects invalid resume files without changing the saved resume", async () => {
    signInAs(alice);
    const form = new FormData();
    form.set("resume", pdf("not-a-resume.exe"));

    const response = await profile.PATCH(
      formRequest("/api/profile", form, { method: "PATCH" }),
    );

    assert.equal(response.status, 400);
    assert.equal(appFor(alice).resume_path, `applications/${alice.id}.pdf`);
    assert.ok(db.storage.has(`resumes/applications/${alice.id}.pdf`));
  });

  it("cleans up an uploaded resume if saving its path fails", async () => {
    signInAs(alice);
    db.failures.set("applications.update", { message: "injected failure" });
    const form = new FormData();
    form.set("resume", pdf("retry-resume.pdf"));

    const response = await profile.PATCH(
      formRequest("/api/profile", form, { method: "PATCH" }),
    );

    assert.equal(response.status, 500);
    assert.equal(appFor(alice).resume_path, `applications/${alice.id}.pdf`);
    assert.ok(db.storage.has(`resumes/applications/${alice.id}.pdf`));
    assert.equal(
      [...db.storage.keys()].filter((path) =>
        path.startsWith(`resumes/applications/${alice.id}-`),
      ).length,
      0,
    );
  });

  it("allows only one concurrent resume replacement to win without orphaning files", async () => {
    signInAs(alice);
    const upload = (name) => {
      const form = new FormData();
      form.set("resume", pdf(name));
      return profile.PATCH(
        formRequest("/api/profile", form, { method: "PATCH" }),
      );
    };

    const responses = await Promise.all([
      upload("first-resume.pdf"),
      upload("second-resume.pdf"),
    ]);

    assert.deepEqual(
      responses.map((response) => response.status).sort(),
      [200, 409],
    );
    const savedPath = appFor(alice).resume_path;
    const aliceResumePaths = [...db.storage.keys()].filter((path) =>
      path.startsWith(`resumes/applications/${alice.id}`),
    );
    assert.deepEqual(aliceResumePaths, [`resumes/${savedPath}`]);
    assert.ok(db.storage.has(`resumes/applications/${bob.id}.pdf`));
  });

  it("PATCH /api/application directs resume uploads to the profile", async () => {
    signInAs(alice);
    const form = new FormData();
    form.set("resume", pdf("new-resume.pdf"));

    const response = await application.PATCH(
      formRequest("/api/application", form, { method: "PATCH" }),
    );

    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /profile page/);
    assert.equal(appFor(alice).resume_path, `applications/${alice.id}.pdf`);
  });

  it("completion requires saved questions and profile details, and locks edits until withdrawn", async () => {
    signInAs(alice);
    const completionRequest = (complete) => {
      const form = new FormData();
      form.set("complete", String(complete));
      return application.PATCH(
        formRequest("/api/application", form, { method: "PATCH" }),
      );
    };

    const missingAnswers = await completionRequest(true);
    assert.equal(missingAnswers.status, 400);
    assert.equal((await missingAnswers.json()).code, "application_incomplete");
    assert.equal(appFor(alice).complete, false);

    // Only the first question is required, and drafts can leave it blank.
    const save = (answers) => {
      const form = new FormData();
      for (const [question, answer] of Object.entries(answers)) {
        form.set(`application_question_${question}`, answer);
      }
      return application.PATCH(
        formRequest("/api/application", form, { method: "PATCH" }),
      );
    };
    assert.equal((await save({ 1: "  ", 2: "A robot" })).status, 200);
    assert.equal(appFor(alice).application_question_2, "A robot");
    const blankFirstAnswer = await completionRequest(true);
    assert.equal(blankFirstAnswer.status, 400);
    assert.match((await blankFirstAnswer.json()).error, /Why do you want to come/);
    assert.equal(
      (await save({ 1: "Answer 1", 2: "", 3: "", 4: "" })).status,
      200,
    );

    appFor(alice).major = "";
    const incompleteProfile = await completionRequest(true);
    assert.equal(incompleteProfile.status, 400);
    const profileError = await incompleteProfile.json();
    assert.equal(profileError.code, "profile_incomplete");
    assert.match(profileError.error, /college major/);
    assert.equal(appFor(alice).complete, false);

    appFor(alice).major = "computer-engineering";
    const markComplete = await completionRequest(true);
    assert.equal(markComplete.status, 200);
    assert.equal((await markComplete.json()).account.complete, true);
    assert.equal(appFor(alice).complete, true);

    const edit = new FormData();
    for (let question = 1; question <= 8; question += 1) {
      edit.set(`application_question_${question}`, `Updated ${question}`);
    }
    const lockedEdit = await application.PATCH(
      formRequest("/api/application", edit, { method: "PATCH" }),
    );
    assert.equal(lockedEdit.status, 409);
    assert.equal(appFor(alice).application_question_1, "Answer 1");

    const markIncomplete = await completionRequest(false);
    assert.equal(markIncomplete.status, 200);
    assert.equal(appFor(alice).complete, false);
    const editable = await application.PATCH(
      formRequest("/api/application", edit, { method: "PATCH" }),
    );
    assert.equal(editable.status, 200);
    assert.equal(appFor(alice).application_question_1, "Updated 1");
  });

  it("a signed-in user with no application gets 404 and cannot touch anyone else's", async () => {
    const carol = addUser({ email: "carol@ucsb.edu" });
    signInAs(carol);

    const results = await Promise.all([
      application.GET(getRequest("/api/application")),
      profile.PATCH(jsonRequest("/api/profile", { method: "PATCH", body: { preferredFirstName: "Hijack" } })),
      settings.PATCH(jsonRequest("/api/settings", { method: "PATCH", body: { section: "profile", firstName: "Hijack", lastName: "Hijack" } })),
    ]);
    for (const response of results) assert.equal(response.status, 404);
    assert.equal(appFor(alice).preferred_first_name, "Alice");
    assert.equal(appFor(bob).preferred_first_name, "Bob");
  });

  it("a user cannot claim a draft that belongs to a different email", async () => {
    const draft = addDraft({ email: "bob-draft@ucsb.edu", resumePath: "drafts/bobs.pdf" });
    signInAs(alice);

    const response = await claimDraft.POST(
      jsonRequest("/api/apply/claim-draft", { cookies: { [DRAFT_COOKIE]: draft.id } }),
    );
    assert.equal(response.status, 404);
    assert.equal(db.tables.application_drafts.length, 1);
    assert.equal(db.tables.application_drafts[0].claimed_at, null, "the owner's draft must stay claimable");
    assert.ok(db.storage.has("resumes/drafts/bobs.pdf"));
    assert.equal(db.tables.applications.length, 2, "no new application was created");
  });

  it("a password change for one user never touches another user's credentials", async () => {
    signInAs(alice);
    const response = await settings.PATCH(
      jsonRequest("/api/settings", {
        method: "PATCH",
        body: {
          section: "password",
          currentPassword: alice.password,
          newPassword: "Brand-New-Pass-42!",
          confirmPassword: "Brand-New-Pass-42!",
          userId: bob.id,
          user_id: bob.id,
        },
      }),
    );
    assert.equal(response.status, 200);
    assert.equal(alice.password, "Brand-New-Pass-42!");
    assert.equal(bob.password, "Correct-Horse-9!");
    const updates = db.calls.filter((call) => call.type === "admin.updateUserById");
    assert.deepEqual(updates.map((call) => call.id), [alice.id]);
  });
});
