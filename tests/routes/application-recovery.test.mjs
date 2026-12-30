import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { DRAFT_COOKIE, getRequest, jsonRequest } from "../support/helpers.mjs";
import {
  addApplication,
  addDraft,
  addUser,
  db,
  resetDb,
  signInAs,
} from "../support/fakes/db.mjs";

const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;
const { GET, POST } = await import("../../app/api/auth/recover/route.js");

const recover = (email, options = {}) =>
  POST(jsonRequest("/api/auth/recover", { body: { email }, ...options }));
const recoverSignedIn = () => GET(getRequest("/api/auth/recover"));

describe("application recovery", () => {
  beforeEach(resetDb);

  it("validates the email and does not perform lookups for invalid input", async () => {
    for (const email of [undefined, null, "", " ", "not-an-email", 42]) {
      const response = await recover(email);
      assert.equal(response.status, 400);
    }
    assert.equal(db.calls.filter((call) => call.type === "rateLimit").length, 0);
  });

  it("routes a signed-in user with an application to the portal", async () => {
    const user = addUser({ email: "gaucho@ucsb.edu" });
    addApplication({ user });
    signInAs(user);
    const response = await recover("gaucho@ucsb.edu");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      code: "logged_in",
      redirectTo: "/portal",
    });
  });

  it("routes a signed-in user without an application to the apply notice", async () => {
    const user = addUser({ email: "gaucho@ucsb.edu" });
    signInAs(user);
    const response = await recover("gaucho@ucsb.edu");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      code: "no_application",
      redirectTo: "/apply?notice=no_application",
    });
  });

  it("the signed-in status GET sends users with an application to the portal", async () => {
    const user = addUser({ email: "gaucho@ucsb.edu" });
    addApplication({ user });
    signInAs(user);
    const response = await recoverSignedIn();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      code: "logged_in",
      redirectTo: "/portal",
    });
    assert.equal(response.headers.get("cache-control"), "no-store");
  });

  it("the signed-in status GET sends users without an application to the apply notice", async () => {
    signInAs(addUser({ email: "gaucho@ucsb.edu" }));
    const response = await recoverSignedIn();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      code: "no_application",
      redirectTo: "/apply?notice=no_application",
    });
    assert.equal(response.headers.get("cache-control"), "no-store");
  });

  it("the signed-in status GET requires a session", async () => {
    const response = await recoverSignedIn();
    assert.equal(response.status, 401);
  });

  it("routes a signed-in confirmed user with an active draft through draft claiming", async () => {
    const user = addUser({ email: "gaucho@ucsb.edu" });
    const draft = addDraft({ email: user.email, expiresInMs: 60 * 60 * 1000 });
    signInAs(user);

    const response = await recoverSignedIn();

    assert.deepEqual(await response.json(), {
      code: "draft_ready",
      redirectTo: "/api/apply/claim-draft?next=/portal/profile",
    });
    assert.equal(response.cookies.get(DRAFT_COOKIE)?.value, draft.id);
    assert.equal(db.confirmationRequests.length, 0);
  });

  it("shows an active draft status for a signed-in unconfirmed user without resending", async () => {
    const user = addUser({ email: "gaucho@ucsb.edu", confirmed: false });
    const draft = addDraft({ email: user.email, expiresInMs: 60 * 60 * 1000 });
    signInAs(user);

    const response = await recoverSignedIn();

    const body = await response.json();
    assert.equal(body.code, "draft_active");
    assert.equal(db.tables.application_drafts[0].expires_at, draft.expires_at);
    assert.equal(db.confirmationRequests.length, 0);

    const resendResponse = await POST(
      jsonRequest("/api/auth/recover", {
        body: { email: user.email, resendConfirmation: true },
      }),
    );
    const resendBody = await resendResponse.json();
    assert.equal(resendBody.code, "draft_active");
    assert.equal(db.confirmationRequests.length, 1);
    assert.equal(db.confirmationRequests[0].email, user.email);
  });

  it("requires a signed-in expired draft to be renewed before continuing", async () => {
    const user = addUser({ email: "gaucho@ucsb.edu" });
    const draft = addDraft({ email: user.email, expiresInMs: -60_000 });
    signInAs(user);

    const statusResponse = await recoverSignedIn();
    assert.deepEqual(await statusResponse.json(), { code: "draft_expired" });
    assert.equal(db.tables.application_drafts[0].expires_at, draft.expires_at);

    const before = Date.now();
    const response = await recover("gaucho@ucsb.edu");
    const body = await response.json();
    assert.deepEqual(body, {
      code: "draft_ready",
      redirectTo: "/api/apply/claim-draft?next=/portal/profile",
    });
    assert.ok(
      new Date(db.tables.application_drafts[0].expires_at).getTime() >=
        before + FIVE_DAYS_MS - 1000,
    );
    assert.equal(db.confirmationRequests.length, 0);
  });

  it("renews and emails an expired draft for a signed-in unconfirmed user", async () => {
    const user = addUser({ email: "gaucho@ucsb.edu", confirmed: false });
    const draft = addDraft({ email: user.email, expiresInMs: -60_000 });
    signInAs(user);

    const statusResponse = await recoverSignedIn();
    assert.equal((await statusResponse.json()).code, "draft_expired");
    assert.equal(db.tables.application_drafts[0].expires_at, draft.expires_at);

    const before = Date.now();
    const response = await recover("another@example.com");
    const body = await response.json();
    assert.equal(body.code, "draft_expired");
    assert.ok(
      new Date(body.expiresAt).getTime() >= before + FIVE_DAYS_MS - 1000,
    );
    assert.equal(db.tables.application_drafts[0].expires_at, body.expiresAt);
    assert.equal(db.confirmationRequests[0].email, user.email);
  });

  it("returns not_found for an email with no account or draft", async () => {
    const response = await recover("nobody@ucsb.edu");
    assert.deepEqual(await response.json(), {
      code: "not_found",
      redirectTo: "/apply",
    });
  });

  it("sends an account with no application or draft to a new application", async () => {
    addUser({ email: "gaucho@ucsb.edu" });
    const response = await recover("gaucho@ucsb.edu");
    assert.deepEqual(await response.json(), {
      code: "no_application",
      redirectTo: "/apply?notice=no_application",
    });
    const cookie = response.cookies.get("makesb_recovery_email");
    assert.equal(cookie.value, "gaucho@ucsb.edu");
    assert.equal(cookie.httpOnly, true);
    assert.equal(cookie.sameSite, "lax");
    assert.equal(cookie.path, "/");
  });

  it("returns account_found for an email with a normal application", async () => {
    addApplication({ user: addUser({ email: "gaucho@ucsb.edu" }) });
    const response = await recover("gaucho@ucsb.edu");
    assert.deepEqual(await response.json(), {
      code: "account_found",
      redirectTo: "/login",
    });
  });

  it("shows the existing confirmation status for an active draft without resending", async () => {
    addUser({ email: "gaucho@ucsb.edu", confirmed: false });
    const draft = addDraft({
      email: "gaucho@ucsb.edu",
      expiresInMs: 60 * 60 * 1000,
    });

    const response = await recover("  Gaucho@UCSB.edu ");
    const body = await response.json();
    assert.equal(body.code, "draft_active");
    assert.ok(body.expiresAt);
    assert.equal(db.tables.application_drafts[0].expires_at, draft.expires_at);
    assert.equal(db.confirmationRequests.length, 0);
    assert.ok(response.cookies.get(DRAFT_COOKIE)?.httpOnly);
  });

  it("resends an active-draft confirmation only when explicitly requested", async () => {
    addUser({ email: "gaucho@ucsb.edu", confirmed: false });
    addDraft({ email: "gaucho@ucsb.edu", expiresInMs: 60 * 60 * 1000 });

    const response = await POST(jsonRequest("/api/auth/recover", {
      body: { email: "gaucho@ucsb.edu", resendConfirmation: true },
    }));
    const body = await response.json();

    assert.equal(body.code, "draft_active");
    assert.equal(db.confirmationRequests.length, 1);
    assert.equal(db.confirmationRequests[0].email, "gaucho@ucsb.edu");
    assert.equal(db.confirmationRequests[0].type, "signup");
    assert.equal(
      db.confirmationRequests[0].redirectTo,
      "http://localhost:3000/auth/callback",
    );
  });

  it("continues signed-out recovery when Supabase rejects a stale session token", async () => {
    addUser({ email: "gaucho@ucsb.edu", confirmed: false });
    addDraft({ email: "gaucho@ucsb.edu", expiresInMs: 60 * 60 * 1000 });
    db.authUserError = {
      name: "AuthApiError",
      status: 401,
      message: "Invalid JWT",
    };

    const response = await recover("gaucho@ucsb.edu");
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.code, "draft_active");
    assert.equal(db.confirmationRequests.length, 0);
  });

  it("resends for an expired draft and extends it for five days", async () => {
    addUser({ email: "gaucho@ucsb.edu", confirmed: false });
    addDraft({ email: "gaucho@ucsb.edu", expiresInMs: -60_000 });

    const before = Date.now();
    const response = await recover("gaucho@ucsb.edu");
    const body = await response.json();

    assert.equal(body.code, "draft_expired");
    const expiresAt = new Date(body.expiresAt).getTime();
    assert.ok(expiresAt >= before + FIVE_DAYS_MS - 1000);
    assert.ok(expiresAt <= Date.now() + FIVE_DAYS_MS + 1000);
    assert.equal(db.tables.application_drafts[0].expires_at, body.expiresAt);
    assert.equal(db.confirmationRequests.length, 1);
    assert.equal(db.confirmationRequests[0].email, "gaucho@ucsb.edu");
    assert.ok(response.cookies.get(DRAFT_COOKIE)?.maxAge >= 5 * 24 * 60 * 60 - 1);
  });

  it("renews and routes an expired draft for a signed-in confirmed account to claim", async () => {
    const user = addUser({ email: "gaucho@ucsb.edu" });
    addDraft({ email: user.email, expiresInMs: -60_000 });
    signInAs(user);

    const before = Date.now();
    const response = await recover("gaucho@ucsb.edu");
    const body = await response.json();

    assert.equal(body.code, "draft_ready");
    assert.equal(body.redirectTo, "/api/apply/claim-draft?next=/portal/profile");
    assert.ok(new Date(db.tables.application_drafts[0].expires_at).getTime() >=
      before + FIVE_DAYS_MS - 1000);
    assert.equal(db.confirmationRequests.length, 0);
  });

  it("redirects a draft-only user without an auth account to create an account", async () => {
    addDraft({ email: "gaucho@ucsb.edu", expiresInMs: -60_000 });

    const before = Date.now();
    const response = await recover("gaucho@ucsb.edu");
    const body = await response.json();

    assert.equal(body.code, "create_account");
    assert.equal(body.redirectTo, "/auth?email=gaucho%40ucsb.edu&recovery=1");
    const expiresAt = new Date(body.expiresAt).getTime();
    assert.ok(expiresAt >= before + FIVE_DAYS_MS - 1000);
    assert.ok(expiresAt <= Date.now() + FIVE_DAYS_MS + 1000);
    assert.equal(db.tables.application_drafts[0].expires_at, body.expiresAt);
    assert.equal(db.confirmationRequests.length, 0);
    assert.equal(db.otpRequests.length, 0);
    assert.equal(response.cookies.get(DRAFT_COOKIE)?.maxAge, 5 * 24 * 60 * 60);
  });

  it("refreshes an active draft before redirecting a draft-only user to create an account", async () => {
    addDraft({ email: "gaucho@ucsb.edu", expiresInMs: 24 * 60 * 60 * 1000 });

    const before = Date.now();
    const response = await recover("gaucho@ucsb.edu");
    const body = await response.json();

    assert.equal(body.code, "create_account");
    const expiresAt = new Date(body.expiresAt).getTime();
    assert.ok(expiresAt >= before + FIVE_DAYS_MS - 1000);
    assert.ok(expiresAt <= Date.now() + FIVE_DAYS_MS + 1000);
    assert.equal(db.confirmationRequests.length, 0);
    assert.equal(db.otpRequests.length, 0);
  });

  it("rate limits recovery per IP and email", async () => {
    for (const name of ["recoveryIp", "recoveryEmail"]) {
      db.rateLimited.clear();
      db.rateLimited.add(name);
      const response = await recover("gaucho@ucsb.edu");
      assert.equal(response.status, 429);
      assert.ok(Number(response.headers.get("retry-after")) >= 1);
    }
  });

  it("returns a specific retry message for Supabase confirmation rate limits", async () => {
    addUser({ email: "gaucho@ucsb.edu", confirmed: false });
    addDraft({ email: "gaucho@ucsb.edu", expiresInMs: 60 * 60 * 1000 });
    db.failures.set("auth.resend", {
      status: 429,
      code: "over_email_send_rate_limit",
      message: "For security purposes, you can only request this after 38 seconds.",
    });

    const response = await POST(jsonRequest("/api/auth/recover", {
      body: { email: "gaucho@ucsb.edu", resendConfirmation: true },
    }));
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "38");
    assert.deepEqual(await response.json(), {
      code: "auth_rate_limited",
      error: "Too many requests. Try again in 38 seconds.",
      retryAfterSeconds: 38,
    });
  });
});
