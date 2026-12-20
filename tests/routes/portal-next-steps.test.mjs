import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { getRequest } from "../support/helpers.mjs";
import { addUser, db, resetDb, signInAs } from "../support/fakes/db.mjs";

const nextStepsRoute = await import("../../app/api/portal/next-steps/route.js");

describe("portal next steps API", () => {
  let participantUser;
  let otherUser;

  beforeEach(() => {
    resetDb();
    participantUser = addUser({ email: "participant@ucsb.edu" });
    otherUser = addUser({ email: "applicant@ucsb.edu" });
  });

  it("denies unsigned requests without querying participant data", async () => {
    const response = await nextStepsRoute.GET(getRequest("/api/portal/next-steps"));

    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: "You must be signed in.",
    });
    assert.deepEqual(db.queries, []);
  });

  it("does not return next-steps content to nonparticipants", async () => {
    signInAs(otherUser);

    const response = await nextStepsRoute.GET(getRequest("/api/portal/next-steps"));

    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      error: "Participant access required.",
    });
    assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
    assert.deepEqual(
      db.queries.map(({ table, op }) => ({ table, op })),
      [{ table: "participants", op: "select" }],
    );
  });

  it("returns next-steps content only to a participant", async () => {
    signInAs(participantUser);
    db.tables.participants.push({
      id: "application-id",
      user_id: participantUser.id,
    });

    const response = await nextStepsRoute.GET(getRequest("/api/portal/next-steps"));

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
    assert.deepEqual(await response.json(), {
      heading: "Next Steps",
      description:
        "Once again, congratulations on being accepted to MakeSB!\n" +
        "Now that you've accepted your admittance, you need to find and join a team through our discord. This discord will be the fastest way\n" +
        "for you to connect with other participants and our team until the event, so you must join it. You can also find event information, workshop details, and more\n" +
        "on it. However, keep checking back on this portal and your email for more details as they are released!",
      discordLabel: "Join the Discord!",
      discordUrl: "https://discord.gg/k6nN8jZDbD",
    });
  });

  it("returns an explicit error when participant membership cannot be checked", async () => {
    signInAs(participantUser);
    db.failures.set("participants.select", { message: "injected failure" });

    const response = await nextStepsRoute.GET(getRequest("/api/portal/next-steps"));

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
      error: "Couldn't verify participant access.",
    });
  });
});
