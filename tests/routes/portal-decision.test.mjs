import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { getRequest, jsonRequest } from "../support/helpers.mjs";
import {
  addApplication,
  addUser,
  db,
  resetDb,
  signInAs,
} from "../support/fakes/db.mjs";

const decisionRoute = await import("../../app/api/decision/route.js");
const acceptRoute = await import("../../app/api/decision/accept/route.js");

describe("portal decision API", () => {
  let alice;
  let bob;
  let aliceApplication;
  let bobApplication;

  beforeEach(() => {
    resetDb();
    alice = addUser({ email: "alice@ucsb.edu" });
    bob = addUser({ email: "bob@ucsb.edu" });
    aliceApplication = addApplication({ user: alice });
    bobApplication = addApplication({ user: bob });
  });

  it("returns only the signed-in user's name and decision, ignoring supplied application IDs", async () => {
    db.tables.decisions.push(
      {
        application_id: aliceApplication.id,
        user_id: alice.id,
        reviewed: true,
        accepted: true,
      },
      {
        application_id: bobApplication.id,
        user_id: bob.id,
        reviewed: true,
        accepted: false,
      },
    );
    signInAs(alice);

    const response = await decisionRoute.GET(
      getRequest(`/api/decision?applicationId=${bobApplication.id}`),
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      decision: {
        reviewed: true,
        accepted: true,
      },
      firstName: "Gaucho",
      waitlisted: false,
      participant: false,
    });
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(
      db.queries.map(({ table, op }) => ({ table, op })),
      [
        { table: "applications", op: "select" },
        { table: "decisions", op: "select" },
        { table: "waitlist", op: "select" },
        { table: "participants", op: "select" },
      ],
    );
  });

  it("reports existing waitlist and participant membership on initial load", async () => {
    signInAs(alice);
    db.tables.waitlist.push({
      application_id: aliceApplication.id,
      joined_at: new Date().toISOString(),
      rank: 7,
    });

    const response = await decisionRoute.GET(getRequest("/api/decision"));

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      decision: null,
      firstName: "Gaucho",
      waitlisted: true,
      participant: false,
    });

    db.tables.waitlist.length = 0;
    db.tables.participants.push({ id: aliceApplication.id });
    const participantResponse = await decisionRoute.GET(
      getRequest("/api/decision"),
    );
    assert.deepEqual(await participantResponse.json(), {
      decision: null,
      firstName: "Gaucho",
      waitlisted: false,
      participant: true,
    });
  });

  it("requires the decision user ID to match the current user as well", async () => {
    db.tables.decisions.push({
      application_id: aliceApplication.id,
      user_id: bob.id,
      reviewed: true,
      accepted: true,
    });
    signInAs(alice);

    const response = await decisionRoute.GET(getRequest("/api/decision"));

    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).decision, null);
  });

  it("denies unsigned requests before querying application or decision data", async () => {
    const response = await decisionRoute.GET(getRequest("/api/decision"));

    assert.equal(response.status, 401);
    assert.deepEqual(db.queries, []);
  });

  it("returns an explicit error when the user's application lookup fails", async () => {
    signInAs(alice);
    db.failures.set("applications.select", { message: "injected failure" });

    const response = await decisionRoute.GET(getRequest("/api/decision"));

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
      error: "Couldn't load your decision.",
    });
  });

  it("adds the signed-in applicant to the waitlist with a timestamp and rank", async () => {
    signInAs(alice);
    db.tables.decisions.push({
      application_id: aliceApplication.id,
      user_id: alice.id,
      reviewed: true,
      accepted: false,
    });

    const response = await decisionRoute.POST(
      jsonRequest("/api/decision", {
        body: { applicationId: bobApplication.id },
      }),
    );

    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), {
      waitlisted: true,
      participant: false,
    });
    assert.equal(db.tables.waitlist.length, 1);
    assert.equal(db.tables.waitlist[0].application_id, aliceApplication.id);
    assert.ok(Number.isInteger(db.tables.waitlist[0].rank));
    assert.ok(db.tables.waitlist[0].rank > 0);
    assert.ok(Number.isFinite(Date.parse(db.tables.waitlist[0].joined_at)));
  });

  it("does not allow applicants without a reviewed waitlist decision to join", async () => {
    signInAs(alice);
    db.tables.decisions.push({
      application_id: aliceApplication.id,
      user_id: alice.id,
      reviewed: false,
      accepted: false,
    });

    const response = await decisionRoute.POST(
      jsonRequest("/api/decision", { body: {} }),
    );

    assert.equal(response.status, 403);
    assert.deepEqual(db.tables.waitlist, []);
  });

  it("does not allow accepted applicants to join the waitlist", async () => {
    signInAs(alice);
    db.tables.decisions.push({
      application_id: aliceApplication.id,
      user_id: alice.id,
      reviewed: true,
      accepted: true,
    });

    const response = await decisionRoute.POST(
      jsonRequest("/api/decision", { body: {} }),
    );

    assert.equal(response.status, 403);
    assert.deepEqual(db.tables.waitlist, []);
  });

  it("denies unsigned waitlist joins before looking up an application", async () => {
    const response = await decisionRoute.POST(
      jsonRequest("/api/decision", { body: {} }),
    );

    assert.equal(response.status, 401);
    assert.deepEqual(db.queries, []);
    assert.deepEqual(db.tables.waitlist, []);
  });

  it("does not allow confirmed participants to join the waitlist", async () => {
    signInAs(alice);
    db.tables.decisions.push({
      application_id: aliceApplication.id,
      user_id: alice.id,
      reviewed: true,
      accepted: false,
    });
    db.tables.participants.push({ id: aliceApplication.id });

    const response = await decisionRoute.POST(
      jsonRequest("/api/decision", { body: {} }),
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      waitlisted: false,
      participant: true,
    });
    assert.deepEqual(db.tables.waitlist, []);
  });

  it("treats a repeated waitlist join as an idempotent success", async () => {
    signInAs(alice);
    db.tables.decisions.push({
      application_id: aliceApplication.id,
      user_id: alice.id,
      reviewed: true,
      accepted: false,
    });
    db.tables.waitlist.push({
      application_id: aliceApplication.id,
      joined_at: new Date().toISOString(),
      rank: 8,
    });

    const response = await decisionRoute.POST(
      jsonRequest("/api/decision", { body: {} }),
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      waitlisted: true,
      participant: false,
    });
    assert.equal(db.tables.waitlist.length, 1);
  });

  it("accepts only the signed-in accepted applicant and copies their application fields", async () => {
    const application = Object.assign(aliceApplication, {
      preferred_first_name: "Alice",
      last_name: "Applicant",
      email: "alice@ucsb.edu",
      mobile_number: "805-555-1000",
      emergency_contact_name: "Parent",
      emergency_contact_mobile_number: "805-555-1001",
      major: "computer-engineering",
      year: "junior",
      age: "20",
      country: "united-states",
      school: "ucsb",
      food_allergies: "Peanuts",
      prior_hackathon_experience: true,
      resume_path: "alice/resume.pdf",
    });
    signInAs(alice);
    db.tables.decisions.push({
      application_id: application.id,
      user_id: alice.id,
      reviewed: true,
      accepted: true,
    });

    const response = await acceptRoute.POST(
      jsonRequest("/api/decision/accept", {
        body: { applicationId: bobApplication.id },
      }),
    );

    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { participant: true });
    assert.equal(db.tables.participants.length, 1);
    const savedParticipant = db.tables.participants[0];
    assert.ok(Number.isFinite(Date.parse(savedParticipant.accepted_at)));
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(savedParticipant).filter(
          ([field]) => field !== "accepted_at",
        ),
      ),
      {
        id: application.id,
        user_id: alice.id,
        preferred_first_name: "Alice",
        last_name: "Applicant",
        email: "alice@ucsb.edu",
        mobile_number: "805-555-1000",
        emergency_contact_name: "Parent",
        emergency_contact_mobile_number: "805-555-1001",
        major: "computer-engineering",
        year: "junior",
        age: "20",
        country: "united-states",
        school: "ucsb",
        food_allergies: "Peanuts",
        prior_hackathon_experience: true,
        resume_path: "alice/resume.pdf",
      },
    );
  });

  it("does not accept an applicant without a reviewed acceptance", async () => {
    signInAs(alice);
    db.tables.decisions.push({
      application_id: aliceApplication.id,
      user_id: alice.id,
      reviewed: true,
      accepted: false,
    });

    const response = await acceptRoute.POST(
      jsonRequest("/api/decision/accept", { body: {} }),
    );

    assert.equal(response.status, 403);
    assert.deepEqual(db.tables.participants, []);
  });

  it("denies unsigned acceptance requests before looking up applications", async () => {
    const response = await acceptRoute.POST(
      jsonRequest("/api/decision/accept", { body: {} }),
    );

    assert.equal(response.status, 401);
    assert.deepEqual(db.queries, []);
    assert.deepEqual(db.tables.participants, []);
  });

  it("treats repeated participant acceptance as an idempotent success", async () => {
    signInAs(alice);
    db.tables.participants.push({
      id: aliceApplication.id,
      user_id: alice.id,
    });

    const response = await acceptRoute.POST(
      jsonRequest("/api/decision/accept", { body: {} }),
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { participant: true });
    assert.equal(db.tables.participants.length, 1);
  });
});
