import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  addAccessToken,
  addApplication,
  addReviewer,
  addUser,
  db,
  resetDb,
} from "../support/fakes/db.mjs";
import { getRequest, jsonRequest } from "../support/helpers.mjs";

const sendCodeRoute = await import("../../archive/api/review/auth/send-code/route.js");
const verifyCodeRoute = await import("../../archive/api/review/auth/verify-code/route.js");
const applicationsRoute = await import("../../archive/api/review/applications/route.js");
const resumeRoute = await import(
  "../../archive/api/review/applications/[applicationId]/resume/route.js"
);

describe("reviewer OTP verification", () => {
  let reviewer;
  let reviewerRecord;
  let application;

  beforeEach(() => {
    resetDb();
    reviewer = addUser({ email: "judge@ucsb.edu", confirmed: false });
    reviewerRecord = addReviewer({
      id: reviewer.id,
      name: "Judge One",
      email: reviewer.email,
    });
    application = addApplication({
      application_question_1: "One",
      application_question_2: "Two",
      application_question_3: "Three",
      application_question_4: "Four",
    });
  });

  it("only sends a code after an exact allowlist match", async () => {
    const unknownResponse = await sendCodeRoute.POST(
      jsonRequest("/api/review/auth/send-code", {
        body: { email: "unlisted@ucsb.edu" },
      }),
    );
    assert.equal(unknownResponse.status, 404);
    assert.equal(
      (await unknownResponse.json()).error,
      "this email is not associated with any verified reviewer!",
    );
    assert.equal(db.otpRequests.length, 0);

    const allowedResponse = await sendCodeRoute.POST(
      jsonRequest("/api/review/auth/send-code", {
        body: { email: "  JUDGE@UCSB.EDU " },
      }),
    );
    assert.equal(allowedResponse.status, 200);
    assert.deepEqual(db.otpRequests, [
      { email: "judge@ucsb.edu", redirectTo: undefined },
    ]);
    assert.ok(
      db.queries.every(
        ({ table, op }) => table === "reviewers" && op === "select",
      ),
    );
  });

  it("allows retry after a wrong code and returns only the in-memory access token", async () => {
    await sendCodeRoute.POST(
      jsonRequest("/api/review/auth/send-code", {
        body: { email: reviewer.email },
      }),
    );

    const incorrect = await verifyCodeRoute.POST(
      jsonRequest("/api/review/auth/verify-code", {
        body: { email: reviewer.email, code: "111111" },
      }),
    );
    assert.equal(incorrect.status, 400);
    assert.match((await incorrect.json()).error, /request a new verification email/i);

    const resent = await sendCodeRoute.POST(
      jsonRequest("/api/review/auth/send-code", {
        body: { email: reviewer.email },
      }),
    );
    assert.equal(resent.status, 200);
    assert.equal(db.otpRequests.length, 2);

    const verified = await verifyCodeRoute.POST(
      jsonRequest("/api/review/auth/verify-code", {
        body: { email: reviewer.email, code: "123456" },
      }),
    );
    const result = await verified.json();
    assert.equal(verified.status, 200);
    assert.deepEqual(result.reviewer, {
      id: reviewerRecord.id,
      name: "Judge One",
      email: "judge@ucsb.edu",
    });
    assert.ok(result.accessToken);
    assert.equal("refreshToken" in result, false);
    assert.equal(verified.headers.get("set-cookie"), null);
    assert.equal(verified.headers.get("cache-control"), "no-store");

    const applicationsResponse = await applicationsRoute.GET(
      getRequest("/api/review/applications", {
        headers: { authorization: `Bearer ${result.accessToken}` },
      }),
    );
    assert.equal(applicationsResponse.status, 200);
    assert.deepEqual(
      (await applicationsResponse.json()).applications.map((row) => row.id),
      [application.id],
    );
    assert.ok(
      db.queries.every(({ table, op }) =>
        table === "reviewers"
          ? op === "select"
          : table === "applications" && op === "select",
      ),
    );
  });

  it("blocks application and resume reads without a verified bearer token", async () => {
    const applicationsResponse = await applicationsRoute.GET(
      getRequest("/api/review/applications"),
    );
    const resumeResponse = await resumeRoute.GET(
      getRequest(`/api/review/applications/${application.id}/resume`),
      { params: Promise.resolve({ applicationId: application.id }) },
    );

    assert.equal(applicationsResponse.status, 401);
    assert.equal(resumeResponse.status, 401);
    assert.deepEqual(db.queries, []);

    const unlistedUser = addUser({ email: "not-a-reviewer@ucsb.edu" });
    const unlistedToken = addAccessToken(unlistedUser);
    const forbiddenResponse = await applicationsRoute.GET(
      getRequest("/api/review/applications", {
        headers: { authorization: `Bearer ${unlistedToken}` },
      }),
    );
    assert.equal(forbiddenResponse.status, 403);
    assert.deepEqual(db.queries, [{ table: "reviewers", op: "select" }]);
  });
});
