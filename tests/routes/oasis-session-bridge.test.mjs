import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { getRequest, redirectPath } from "../support/helpers.mjs";
import {
  addUser,
  db,
  resetDb,
  signInAs,
} from "../support/fakes/db.mjs";

const sessionRoute = await import("../../app/api/oasis/session/route.js");

describe("OASIS existing-session bridge", () => {
  let participantUser;

  beforeEach(() => {
    resetDb();
    participantUser = addUser({ email: "participant@ucsb.edu" });
  });

  it("returns an unauthenticated browser to OASIS login", async () => {
    const response = await sessionRoute.GET(
      getRequest("/api/oasis/session"),
    );

    assert.equal(response.status, 307);
    assert.equal(
      redirectPath(response),
      "/login?notice=session_unavailable",
    );
    assert.deepEqual(db.queries, []);
  });

  it("does not refresh or bridge a nonparticipant session", async () => {
    signInAs(participantUser);

    const response = await sessionRoute.GET(
      getRequest("/api/oasis/session"),
    );

    assert.equal(response.status, 307);
    assert.equal(redirectPath(response), "/login?notice=not_participant");
    assert.deepEqual(db.calls, []);
  });

  it("refreshes and bridges an authenticated participant session", async () => {
    signInAs(participantUser);
    db.tables.participants.push({
      id: "participant-id",
      user_id: participantUser.id,
      preferred_first_name: "Gaucho",
      last_name: "Student",
      email: participantUser.email,
      team_id: null,
    });

    const response = await sessionRoute.GET(
      getRequest("/api/oasis/session"),
    );

    assert.equal(response.status, 307);
    assert.equal(redirectPath(response), "/");
    assert.equal(
      response.headers.get("location"),
      "https://oasis.makesb.org/",
    );
    assert.deepEqual(db.calls, [
      { type: "auth.refreshSession", id: participantUser.id },
    ]);
  });
});
