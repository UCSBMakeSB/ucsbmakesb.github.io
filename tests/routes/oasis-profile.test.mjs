import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  formRequest,
  getRequest,
  jsonRequest,
  pdf,
} from "../support/helpers.mjs";
import { addUser, db, resetDb, signInAs } from "../support/fakes/db.mjs";

const profileRoute = await import("../../app/api/oasis/profile/route.js");

function participantRow(user, overrides = {}) {
  return {
    id: `${user.id}-participant`,
    user_id: user.id,
    preferred_first_name: "Gaucho",
    last_name: "Student",
    email: user.email,
    mobile_number: "805-555-0100",
    emergency_contact_name: "Parent Student",
    emergency_contact_mobile_number: "805-555-0101",
    major: "computer-engineering",
    year: "junior",
    age: "20",
    country: "united-states",
    school: "ucsb",
    food_allergies: "None",
    prior_hackathon_experience: false,
    resume_path: `participants/${user.id}.pdf`,
    ...overrides,
  };
}

describe("OASIS participant profile API", () => {
  let alice;
  let bob;

  beforeEach(() => {
    resetDb();
    alice = addUser({ email: "alice@ucsb.edu" });
    bob = addUser({ email: "bob@ucsb.edu" });
    db.tables.participants.push(participantRow(alice), participantRow(bob));
    db.storage.set(`resumes/participants/${alice.id}.pdf`, {
      contentType: "application/pdf",
      size: 10,
    });
    db.storage.set(`resumes/participants/${bob.id}.pdf`, {
      contentType: "application/pdf",
      size: 10,
    });
  });

  it("denies unsigned profile reads", async () => {
    const response = await profileRoute.GET(getRequest("/api/oasis/profile"));

    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: "You must be signed in.",
    });
    assert.deepEqual(db.queries, []);
  });

  it("denies signed-in accounts without a participant row", async () => {
    signInAs(alice);
    db.tables.participants.length = 0;

    const response = await profileRoute.PATCH(
      jsonRequest("/api/oasis/profile", {
        method: "PATCH",
        body: { preferredFirstName: "Not a participant" },
      }),
    );

    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      error: "Participant access required.",
    });
    assert.deepEqual(db.queries, [{ table: "participants", op: "select" }]);
  });

  it("returns only the caller's participant profile and lists missing fields", async () => {
    signInAs(alice);
    db.tables.participants[0].food_allergies = null;
    db.tables.participants[0].school = "other";
    db.tables.participants[0].resume_path = null;

    const response = await profileRoute.GET(getRequest("/api/oasis/profile"));
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("cache-control"),
      "private, no-store, max-age=0",
    );
    assert.equal(data.profile.preferredFirstName, "Gaucho");
    assert.equal(data.profile.experience, "no");
    assert.deepEqual(data.missingFields, [
      "School",
      "Food allergies or restrictions (enter None if none)",
      "Resume",
    ]);
    assert.deepEqual(db.queries, [{ table: "participants", op: "select" }]);
  });

  it("updates only the signed-in participant row and only allowlisted fields", async () => {
    signInAs(alice);

    const response = await profileRoute.PATCH(
      jsonRequest("/api/oasis/profile", {
        method: "PATCH",
        body: {
          preferredFirstName: "  Alice  ",
          foodAllergies: "None",
          experience: "yes",
        },
      }),
    );
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.profile.preferredFirstName, "Alice");
    assert.equal(data.profile.foodAllergies, "None");
    assert.equal(data.profile.experience, "yes");
    assert.equal(db.tables.participants[0].preferred_first_name, "Alice");
    assert.equal(db.tables.participants[1].preferred_first_name, "Gaucho");
    assert.equal(db.tables.participants[0].prior_hackathon_experience, true);
    assert.ok(db.queries.every(({ table }) => table === "participants"));
    assert.equal(
      db.queries.some(({ table }) => table === "applications"),
      false,
    );
  });

  it("rejects attempts to edit participant ownership or team fields", async () => {
    signInAs(alice);

    const response = await profileRoute.PATCH(
      jsonRequest("/api/oasis/profile", {
        method: "PATCH",
        body: { team_id: "attacker-team" },
      }),
    );

    assert.equal(response.status, 400);
    assert.equal(db.tables.participants[0].team_id, undefined);
    assert.deepEqual(db.queries, []);
  });

  it("replaces only the caller's resume and updates only their participant row", async () => {
    signInAs(alice);
    const form = new FormData();
    form.set("resume", pdf("new-resume.pdf"));

    const response = await profileRoute.PATCH(
      formRequest("/api/oasis/profile", form, { method: "PATCH" }),
    );
    const data = await response.json();

    assert.equal(response.status, 200);
    const newResumePath = db.tables.participants[0].resume_path;
    assert.match(
      newResumePath,
      new RegExp(`^participants/${db.tables.participants[0].id}-[0-9a-f-]+\\.pdf$`),
    );
    assert.equal(data.profile.resume.name, newResumePath.split("/").pop());
    assert.equal(db.tables.participants[1].resume_path, `participants/${bob.id}.pdf`);
    assert.equal(db.storage.has(`resumes/participants/${alice.id}.pdf`), true);
    assert.equal(db.storage.has(`resumes/participants/${bob.id}.pdf`), true);
    assert.ok(db.storage.has(`resumes/${db.tables.participants[0].resume_path}`));
    assert.ok(db.queries.every(({ table }) => table === "participants"));
  });

  it("cleans up an uploaded resume if its participant update fails", async () => {
    signInAs(alice);
    db.failures.set("participants.update", { message: "injected failure" });
    const form = new FormData();
    form.set("resume", pdf("retry-resume.pdf"));

    const response = await profileRoute.PATCH(
      formRequest("/api/oasis/profile", form, { method: "PATCH" }),
    );

    assert.equal(response.status, 500);
    assert.equal(
      db.tables.participants[0].resume_path,
      `participants/${alice.id}.pdf`,
    );
    assert.equal(db.storage.has(`resumes/participants/${alice.id}.pdf`), true);
    assert.equal(
      [...db.storage.keys()].filter((path) =>
        path.startsWith(`resumes/participants/${db.tables.participants[0].id}-`),
      ).length,
      0,
    );
  });
});
