import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { jsonRequest } from "../support/helpers.mjs";
import { addUser, db, failNext, resetDb } from "../support/fakes/db.mjs";

const { POST } = await import("../../app/api/auth/password-reset/route.js");

const GENERIC_MESSAGE =
  "If an eligible account exists for that email, a password reset link will be sent shortly. Check your spam or junk folder if it doesn't arrive.";

describe("password reset request validation", () => {
  beforeEach(() => {
    resetDb();
    addUser({ email: "alice@ucsb.edu" });
  });

  const request = (body, options = {}) =>
    POST(jsonRequest("/api/auth/password-reset", { body, ...options }));

  it("rejects a body that is not JSON", async () => {
    const response = await POST(jsonRequest("/api/auth/password-reset", { raw: "{nope" }));
    assert.equal(response.status, 400);
    assert.equal(db.resetRequests.length, 0);
  });

  it("rejects JSON that is not an object", async () => {
    const response = await POST(jsonRequest("/api/auth/password-reset", { raw: "null" }));
    assert.equal(response.status, 400);
    assert.equal(db.resetRequests.length, 0);
  });

  it("rejects missing, blank, malformed, non-string, and oversize emails before doing any work", async () => {
    const tooLong = `${"a".repeat(250)}@ucsb.edu`;
    const bad = [undefined, null, "", "   ", "not-an-email", "a@b", "two words@ucsb.edu", 123, {}, ["a@b.co"], tooLong];
    for (const email of bad) {
      const response = await request({ email });
      assert.equal(response.status, 400, JSON.stringify(email));
      assert.equal((await response.json()).error, "Enter a valid email address.");
    }
    assert.equal(db.resetRequests.length, 0, "no reset email is requested for invalid input");
    assert.equal(db.calls.filter((c) => c.type === "rateLimit").length, 0, "invalid input must not burn rate-limit budget");
  });

  it("answers identically for an existing and an unknown account (no account enumeration)", async () => {
    const known = await request({ email: "alice@ucsb.edu" });
    const unknown = await request({ email: "nobody-here@ucsb.edu" });
    assert.equal(known.status, 200);
    assert.equal(unknown.status, 200);
    assert.deepEqual(await known.json(), { message: GENERIC_MESSAGE });
    assert.deepEqual(await unknown.json(), { message: GENERIC_MESSAGE });
  });

  it("normalizes the email and points the link at the reset page", async () => {
    const response = await request({ email: "  Alice@UCSB.edu " });
    assert.equal(response.status, 200);
    assert.equal(db.resetRequests.length, 1);
    assert.equal(db.resetRequests[0].email, "alice@ucsb.edu");
    assert.equal(db.resetRequests[0].redirectTo, "http://localhost:3000/auth/reset");
  });

  it("uses the origin of the request for localhost, production, and Vercel preview reset links", async () => {
    const origins = [
      "http://localhost:3000",
      "https://makesb.org",
      "https://makesb-preview-branch-team.vercel.app",
    ];

    for (const origin of origins) {
      const request = new NextRequest(`${origin}/api/auth/password-reset`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "alice@ucsb.edu" }),
      });
      const response = await POST(request);

      assert.equal(response.status, 200);
      assert.equal(
        db.resetRequests.at(-1).redirectTo,
        `${origin}/auth/reset`,
      );
    }
  });

  it("is rate limited per IP, with Retry-After, and sends nothing", async () => {
    db.rateLimited.add("passwordResetIp");
    const response = await request({ email: "alice@ucsb.edu" });
    assert.equal(response.status, 429);
    assert.ok(Number(response.headers.get("retry-after")) >= 1);
    assert.equal(db.resetRequests.length, 0);
  });

  it("is rate limited per email, with Retry-After, and sends nothing", async () => {
    db.rateLimited.add("passwordResetEmail");
    const response = await request({ email: "alice@ucsb.edu" });
    assert.equal(response.status, 429);
    assert.ok(Number(response.headers.get("retry-after")) >= 1);
    assert.equal(db.resetRequests.length, 0);
  });

  it("keys the limiters on the client IP and a HASH of the email, never the raw address", async () => {
    await request({ email: "alice@ucsb.edu" }, { headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" } });
    const keys = db.calls.filter((c) => c.type === "rateLimit").map((c) => c.key);
    assert.ok(keys.includes("ip:203.0.113.9"), "first forwarded address is the client");
    assert.ok(keys.every((key) => !key.includes("alice@ucsb.edu")), "raw email must not be stored in the limiter");
  });

  it("returns a generic 500 on upstream failure without leaking internals", async () => {
    failNext("auth.resetPasswordForEmail", { message: "SMTP relay smtp.internal.example:25 refused" });
    const response = await request({ email: "alice@ucsb.edu" });
    assert.equal(response.status, 500);
    const text = JSON.stringify(await response.json());
    assert.ok(!text.toLowerCase().includes("smtp"));
  });

  it("explains Supabase's per-email reset rate limit and tells the user to wait 10 seconds", async () => {
    failNext("auth.resetPasswordForEmail", {
      status: 429,
      code: "over_email_send_rate_limit",
      message: "For security purposes, you can only request this after 8 seconds.",
    });

    const response = await request({ email: "alice@ucsb.edu" });

    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "10");
    assert.deepEqual(await response.json(), {
      code: "password_reset_email_rate_limited",
      error: "Please wait 10 seconds before trying again.",
    });
  });
});
