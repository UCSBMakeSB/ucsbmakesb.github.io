import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { getRequest } from "../support/helpers.mjs";
import {
  addUser,
  db,
  resetDb,
  signInAs,
} from "../support/fakes/db.mjs";

const participantRoute = await import("../../app/api/oasis/participant/route.js");

describe("OASIS participant API", () => {
  let participantUser;

  beforeEach(() => {
    resetDb();
    participantUser = addUser({ email: "participant@ucsb.edu" });
  });

  it("denies unsigned requests without looking up participant data", async () => {
    const response = await participantRoute.GET(
      getRequest("/api/oasis/participant"),
    );

    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: "You must be signed in.",
    });
    assert.deepEqual(db.queries, []);
  });

  it("denies authenticated users who are not participants", async () => {
    signInAs(participantUser);

    const response = await participantRoute.GET(
      getRequest("/api/oasis/participant"),
    );

    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      error: "Participant access required.",
    });
    assert.equal(
      response.headers.get("cache-control"),
      "private, no-store, max-age=0",
    );
    assert.deepEqual(db.queries, [{ table: "participants", op: "select" }]);
  });

  it("returns only the signed-in participant's OASIS identity", async () => {
    signInAs(participantUser);
    db.tables.participants.push({
      id: "participant-id",
      user_id: participantUser.id,
      preferred_first_name: "Gaucho",
      last_name: "Student",
      email: participantUser.email,
      team_id: "team-id",
      mobile_number: "private-number",
    });
    db.tables.teams.push({ id: "team-id", name: "Team Gaucho" });

    const response = await participantRoute.GET(
      getRequest("/api/oasis/participant"),
    );

    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("cache-control"),
      "private, no-store, max-age=0",
    );
    assert.deepEqual(await response.json(), {
      participant: {
        id: "participant-id",
        userId: participantUser.id,
        teamId: "team-id",
        teamName: "Team Gaucho",
        firstName: "Gaucho",
        lastName: "Student",
        email: participantUser.email,
      },
    });
  });

  it("does not query a team for an unassigned participant", async () => {
    signInAs(participantUser);
    db.tables.participants.push({
      id: "participant-id",
      user_id: participantUser.id,
      preferred_first_name: "Gaucho",
      last_name: "Student",
      email: participantUser.email,
      team_id: null,
    });

    const response = await participantRoute.GET(
      getRequest("/api/oasis/participant"),
    );

    assert.equal(response.status, 200);
    assert.equal((await response.json()).participant.teamName, null);
    assert.deepEqual(db.queries, [{ table: "participants", op: "select" }]);
  });

  it("returns an explicit error when team details cannot be loaded", async () => {
    signInAs(participantUser);
    db.tables.participants.push({
      id: "participant-id",
      user_id: participantUser.id,
      preferred_first_name: "Gaucho",
      last_name: "Student",
      email: participantUser.email,
      team_id: "team-id",
    });
    db.failures.set("teams.select", { message: "injected failure" });

    const response = await participantRoute.GET(
      getRequest("/api/oasis/participant"),
    );

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
      error: "Couldn't verify participant access.",
    });
  });

  it("returns an explicit error when participant membership cannot be checked", async () => {
    signInAs(participantUser);
    db.failures.set("participants.select", { message: "injected failure" });

    const response = await participantRoute.GET(
      getRequest("/api/oasis/participant"),
    );

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
      error: "Couldn't verify participant access.",
    });
  });
});
