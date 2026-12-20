import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import { getRequest, jsonRequest } from "../support/helpers.mjs";
import {
  addApplication,
  addAccessToken,
  addReviewer,
  addUser,
  db,
  resetDb,
} from "../support/fakes/db.mjs";

const decisionsRoute = await import("../../archive/api/review/decisions/route.js");

describe("review decisions API", () => {
  let reviewer;
  let reviewerRecord;
  let accessToken;
  let applicant;
  let application;

  beforeEach(() => {
    resetDb();
    reviewer = addUser({
      email: "judge@ucsb.edu",
      user_metadata: { full_name: "Judge One" },
    });

    reviewerRecord = addReviewer({
      id: randomUUID(),
      name: "Judge One",
      email: reviewer.email,
    });
    accessToken = addAccessToken(reviewer);
    applicant = addUser({ email: "applicant@ucsb.edu" });
    application = addApplication({ user: applicant });
  });

  it("loads an existing decision after verifying the reviewer", async () => {
    const savedDecision = {
      application_id: application.id,
      user_id: applicant.id,
      first_name: "Applicant",
      last_name: "Student",
      email: "applicant@ucsb.edu",
      reviewed: true,
      reviewer_name: "Judge One",
      reviewed_at: new Date().toISOString(),
      accepted: false,
      reviewer_comments: "Strong project experience.",
      wave: 1,
    };
    db.tables.decisions.push(savedDecision);

    const response = await decisionsRoute.GET(
      getRequest(
        `/api/review/decisions?applicationId=${application.id}`,
        { headers: { authorization: `Bearer ${accessToken}` } },
      ),
    );

    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).decision, savedDecision);
    assert.deepEqual(db.queries, [
      { table: "reviewers", op: "select" },
      { table: "decisions", op: "select" },
    ]);
  });

  it("assigns newly saved decisions to the latest deadline wave", async () => {
    db.tables.deadlines.push({
      wave_id: 2,
      waitlist_deadline: null,
      admission_acceptance_deadline: null,
    });

    const response = await decisionsRoute.POST(
      jsonRequest("/api/review/decisions", {
        body: {
          application_id: application.id,
          user_id: applicant.id,
          first_name: application.preferred_first_name,
          last_name: application.last_name,
          email: application.email,
          accepted: true,
          reviewer_comments: "",
        },
        headers: { authorization: `Bearer ${accessToken}` },
      }),
    );

    assert.equal(response.status, 200);
    assert.equal((await response.json()).decision.wave, 2);
  });

  it("attributes inserts and updates to the verified reviewer without mutating other tables", async () => {
    const appSnapshot = structuredClone(db.tables.applications);
    const save = (accepted, reviewer_comments) =>
      decisionsRoute.POST(
        jsonRequest("/api/review/decisions", {
          body: {
            application_id: application.id,
            user_id: applicant.id,
            first_name: application.preferred_first_name,
            last_name: application.last_name,
            email: application.email,
            reviewer_name: "Spoofed reviewer",
            accepted,
            reviewer_comments,
          },
          headers: { authorization: `Bearer ${accessToken}` },
        }),
      );

    const inserted = await save(true, "First pass.");
    assert.equal(inserted.status, 200);
    const insertedDecision = (await inserted.json()).decision;
    assert.equal(insertedDecision.accepted, true);
    assert.equal(insertedDecision.reviewer_comments, "First pass.");
    assert.equal(insertedDecision.reviewer_name, "Judge One");
    assert.equal(insertedDecision.wave, 1);
    assert.equal(insertedDecision.reviewed, true);
    assert.equal(Number.isNaN(Date.parse(insertedDecision.reviewed_at)), false);

    const updated = await save(false, "Waitlist after discussion.");
    assert.equal(updated.status, 200);
    const updatedDecision = (await updated.json()).decision;
    assert.equal(updatedDecision.accepted, false);
    assert.equal(updatedDecision.reviewer_comments, "Waitlist after discussion.");
    assert.equal(updatedDecision.wave, 1);
    assert.equal(db.tables.decisions.length, 1);
    assert.deepEqual(db.tables.applications, appSnapshot);
    assert.ok(
      db.queries.every(({ table }) =>
        ["reviewers", "decisions", "deadlines"].includes(table),
      ),
    );
    assert.ok(db.queries.every(({ table, op }) => table !== "reviewers" || op === "select"));
    assert.ok(db.queries.every(({ op }) => op !== "delete"));
  });

  it("rejects a save without an accept or waitlist decision", async () => {
    const response = await decisionsRoute.POST(
      jsonRequest("/api/review/decisions", {
        body: {
          application_id: application.id,
          user_id: applicant.id,
          first_name: application.preferred_first_name,
          last_name: application.last_name,
          email: application.email,
          accepted: null,
          reviewer_comments: "",
        },
        headers: { authorization: `Bearer ${accessToken}` },
      }),
    );

    assert.equal(response.status, 400);
    assert.equal(db.tables.decisions.length, 0);
    assert.deepEqual(db.queries, [{ table: "reviewers", op: "select" }]);
  });

  it("denies unsigned review requests before querying application data", async () => {
    const readResponse = await decisionsRoute.GET(
      getRequest(`/api/review/decisions?applicationId=${application.id}`),
    );
    const saveResponse = await decisionsRoute.POST(
      jsonRequest("/api/review/decisions", {
        body: {
          application_id: application.id,
          user_id: applicant.id,
          first_name: application.preferred_first_name,
          last_name: application.last_name,
          email: application.email,
          reviewer_name: "Guest reviewer",
          accepted: true,
          reviewer_comments: "",
        },
      }),
    );

    assert.equal(readResponse.status, 401);
    assert.equal(saveResponse.status, 401);
    assert.equal(db.tables.decisions.length, 0);
    assert.deepEqual(db.queries, []);
  });
});
