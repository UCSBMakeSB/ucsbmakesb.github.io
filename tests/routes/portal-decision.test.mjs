import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { getRequest } from "../support/helpers.mjs";
import {
  addApplication,
  addUser,
  db,
  resetDb,
  signInAs,
} from "../support/fakes/db.mjs";

const decisionRoute = await import("../../app/api/decision/route.js");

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
    });
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(
      db.queries.map(({ table, op }) => ({ table, op })),
      [
        { table: "applications", op: "select" },
        { table: "decisions", op: "select" },
      ],
    );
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
});
