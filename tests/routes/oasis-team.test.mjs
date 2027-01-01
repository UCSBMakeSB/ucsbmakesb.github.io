import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { getRequest, jsonRequest } from "../support/helpers.mjs";
import { addUser, db, resetDb, signInAs } from "../support/fakes/db.mjs";

const teamRoute = await import("../../app/api/oasis/team/route.js");

function participantRow(user, overrides = {}) {
  return {
    id: `${user.id}-participant`,
    user_id: user.id,
    preferred_first_name: "Gaucho",
    last_name: "Student",
    email: user.email,
    team_id: null,
    ...overrides,
  };
}

function seedTeam(creator) {
  const team = {
    id: "team-1",
    name: "Gaucho Builders",
    creator_id: creator.id,
    created_at: new Date().toISOString(),
  };
  db.tables.teams.push(team);
  db.tables.participants.find(
    (participant) => participant.id === creator.id,
  ).team_id = team.id;
  db.tables.team_codes.push({
    team_id: team.id,
    team_code: "ABC234",
    created_at: new Date(Date.now() - 60_000).toISOString(),
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  });
  return team;
}

describe("OASIS team API", () => {
  let creator;
  let joiner;

  beforeEach(() => {
    resetDb();
    creator = addUser({ email: "creator@ucsb.edu" });
    joiner = addUser({ email: "joiner@ucsb.edu" });
    db.tables.participants.push(
      participantRow(creator, {
        preferred_first_name: "Team",
        last_name: "Creator",
      }),
      participantRow(joiner, {
        preferred_first_name: "New",
        last_name: "Member",
      }),
    );
  });

  it("denies unsigned requests", async () => {
    const response = await teamRoute.GET(getRequest("/api/oasis/team"));

    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: "You must be signed in.",
    });
    assert.deepEqual(db.queries, []);
  });

  it("creates and assigns a team with a six-character code expiring in three days", async () => {
    signInAs(creator);

    const response = await teamRoute.POST(
      jsonRequest("/api/oasis/team", {
        method: "POST",
        body: { action: "create", name: "  Gaucho Builders  " },
      }),
    );
    const data = await response.json();
    const createdTeam = db.tables.teams[0];
    const createdCode = db.tables.team_codes[0];

    assert.equal(response.status, 201);
    assert.match(createdTeam.id, /^[0-9a-f-]{36}$/i);
    assert.equal(createdTeam.name, "Gaucho Builders");
    assert.equal(createdTeam.creator_id, db.tables.participants[0].id);
    assert.ok(Date.parse(createdTeam.created_at));
    assert.equal(db.tables.participants[0].team_id, createdTeam.id);
    assert.equal(createdCode.team_id, createdTeam.id);
    assert.match(createdCode.team_code, /^[A-Z0-9]{6}$/);
    assert.equal(createdCode.created_at, createdTeam.created_at);
    assert.equal(
      Date.parse(createdCode.expires_at) - Date.parse(createdCode.created_at),
      3 * 24 * 60 * 60 * 1000,
    );
    assert.equal(data.teamCode, createdCode.team_code);
    assert.equal(data.team.isCreator, true);
  });

  it("previews members for a valid code and joins the selected team", async () => {
    const team = seedTeam(db.tables.participants[0]);
    signInAs(joiner);

    const lookupResponse = await teamRoute.POST(
      jsonRequest("/api/oasis/team", {
        method: "POST",
        body: { action: "lookup", teamCode: "abc234" },
      }),
    );
    const lookup = await lookupResponse.json();

    assert.equal(lookupResponse.status, 200);
    assert.equal(lookup.team.id, team.id);
    assert.deepEqual(lookup.team.members, [
      {
        firstName: "Team",
        lastName: "Creator",
        email: creator.email,
      },
    ]);

    const joinResponse = await teamRoute.POST(
      jsonRequest("/api/oasis/team", {
        method: "POST",
        body: { action: "join", teamCode: "ABC234" },
      }),
    );
    const joined = await joinResponse.json();

    assert.equal(joinResponse.status, 200);
    assert.equal(db.tables.participants[1].team_id, team.id);
    assert.deepEqual(
      joined.team.members.map((member) => member.email),
      [creator.email, joiner.email],
    );
  });

  it("reports expired codes with the creator's name", async () => {
    seedTeam(db.tables.participants[0]);
    db.tables.team_codes[0].created_at = new Date(
      Date.now() - 5 * 24 * 60 * 60 * 1000,
    ).toISOString();
    db.tables.team_codes[0].expires_at = new Date(
      Date.now() - 2 * 24 * 60 * 60 * 1000,
    ).toISOString();
    signInAs(joiner);

    const response = await teamRoute.POST(
      jsonRequest("/api/oasis/team", {
        method: "POST",
        body: { action: "lookup", teamCode: "ABC234" },
      }),
    );

    assert.equal(response.status, 410);
    assert.deepEqual(await response.json(), {
      code: "team_code_expired",
      error:
        "This team code has expired! Ask the team creator, Team Creator, to generate a new code.",
    });
  });

  it("cleans up a team and leaves the participant unassigned if code creation fails", async () => {
    signInAs(creator);
    db.failures.set("team_codes.insert", { message: "injected failure" });

    const response = await teamRoute.POST(
      jsonRequest("/api/oasis/team", {
        method: "POST",
        body: { action: "create", name: "Temporary Team" },
      }),
    );

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
      error: "Couldn't generate a team code. Please try again.",
    });
    assert.deepEqual(db.tables.teams, []);
    assert.deepEqual(db.tables.team_codes, []);
    assert.equal(db.tables.participants[0].team_id, null);
  });

  it("returns an active code only to its team creator", async () => {
    const team = seedTeam(db.tables.participants[0]);
    signInAs(creator);
    const creatorResponse = await teamRoute.GET(getRequest("/api/oasis/team"));
    const creatorData = await creatorResponse.json();

    assert.equal(creatorData.team.teamCode, "ABC234");
    assert.equal(creatorData.team.isCreator, true);

    db.tables.participants[1].team_id = team.id;
    signInAs(joiner);
    const memberResponse = await teamRoute.GET(getRequest("/api/oasis/team"));
    const memberData = await memberResponse.json();

    assert.equal(memberData.team.teamCode, null);
    assert.equal(memberData.team.isCreator, false);
    assert.equal(memberData.team.members.length, 2);
  });

  it("lets only the creator regenerate the team's code", async () => {
    const team = seedTeam(db.tables.participants[0]);
    signInAs(creator);

    const regenerateResponse = await teamRoute.POST(
      jsonRequest("/api/oasis/team", {
        method: "POST",
        body: { action: "regenerate" },
      }),
    );
    const regenerated = await regenerateResponse.json();

    assert.equal(regenerateResponse.status, 200);
    assert.match(regenerated.teamCode, /^[A-Z0-9]{6}$/);
    assert.equal(db.tables.team_codes.length, 1);
    assert.equal(db.tables.team_codes[0].team_id, team.id);
    assert.equal(
      Date.parse(db.tables.team_codes[0].expires_at) -
        Date.parse(db.tables.team_codes[0].created_at),
      3 * 24 * 60 * 60 * 1000,
    );

    db.tables.participants[1].team_id = team.id;
    signInAs(joiner);
    const deniedResponse = await teamRoute.POST(
      jsonRequest("/api/oasis/team", {
        method: "POST",
        body: { action: "regenerate" },
      }),
    );

    assert.equal(deniedResponse.status, 403);
    assert.deepEqual(await deniedResponse.json(), {
      error: "Only the team creator can generate a new code.",
    });
  });

  it("requires the exact team name and disbands a one-person team", async () => {
    const team = seedTeam(db.tables.participants[0]);
    signInAs(creator);

    const mismatchResponse = await teamRoute.POST(
      jsonRequest("/api/oasis/team", {
        method: "POST",
        body: { action: "leave", teamName: "gaucho Builders" },
      }),
    );

    assert.equal(mismatchResponse.status, 400);
    assert.equal(db.tables.participants[0].team_id, team.id);
    assert.equal(db.tables.teams.length, 1);

    const leaveResponse = await teamRoute.POST(
      jsonRequest("/api/oasis/team", {
        method: "POST",
        body: { action: "leave", teamName: team.name },
      }),
    );
    const leaveData = await leaveResponse.json();

    assert.equal(leaveResponse.status, 200);
    assert.deepEqual(leaveData, {
      status: "disbanded",
      teamName: team.name,
    });
    assert.equal(db.tables.participants[0].team_id, null);
    assert.deepEqual(db.tables.teams, []);
    assert.deepEqual(db.tables.team_codes, []);
  });

  it("lets a non-creator leave without changing team ownership", async () => {
    const team = seedTeam(db.tables.participants[0]);
    db.tables.participants[1].team_id = team.id;
    signInAs(joiner);

    const response = await teamRoute.POST(
      jsonRequest("/api/oasis/team", {
        method: "POST",
        body: { action: "leave", teamName: team.name },
      }),
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "left",
      teamName: team.name,
    });
    assert.equal(db.tables.participants[1].team_id, null);
    assert.equal(team.creator_id, db.tables.participants[0].id);
    assert.equal(db.tables.teams.length, 1);
    assert.equal(db.tables.team_codes.length, 1);
  });

  it("chooses a remaining member as creator when the creator leaves", async () => {
    const team = seedTeam(db.tables.participants[0]);
    const thirdUser = addUser({ email: "third@ucsb.edu" });
    const thirdMember = participantRow(thirdUser, {
      preferred_first_name: "Third",
      last_name: "Member",
      team_id: team.id,
    });
    db.tables.participants[1].team_id = team.id;
    db.tables.participants.push(thirdMember);
    signInAs(creator);

    const response = await teamRoute.POST(
      jsonRequest("/api/oasis/team", {
        method: "POST",
        body: { action: "leave", teamName: team.name },
      }),
    );
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.status, "left");
    assert.equal(db.tables.participants[0].team_id, null);
    assert.ok(
      [db.tables.participants[1].id, thirdMember.id].includes(
        team.creator_id,
      ),
    );
    assert.notEqual(team.creator_id, db.tables.participants[0].id);
    assert.equal(db.tables.teams.length, 1);
    assert.equal(db.tables.team_codes.length, 1);
  });
});
