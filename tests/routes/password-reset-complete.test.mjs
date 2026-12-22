import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { jsonRequest, STRONG_PASSWORD } from "../support/helpers.mjs";
import { addUser, db, failNext, resetDb } from "../support/fakes/db.mjs";

const { POST } = await import("../../app/api/auth/password-reset/complete/route.js");

const TOKEN_HASH = "one-time-recovery-token-hash";

describe("password reset completion", () => {
  let alice;

  beforeEach(() => {
    resetDb();
    alice = addUser({ email: "alice@ucsb.edu" });
    db.recoveryTokens.set(TOKEN_HASH, { userId: alice.id });
  });

  const request = (body, options = {}) =>
    POST(jsonRequest("/api/auth/password-reset/complete", { body, ...options }));

  it("rejects JSON that is not an object", async () => {
    const response = await POST(
      jsonRequest("/api/auth/password-reset/complete", { raw: "null" }),
    );
    assert.equal(response.status, 400);
    assert.equal(db.recoveryTokens.get(TOKEN_HASH).used, undefined);
  });

  it("verifies a recovery token and updates the password without persisting a session", async () => {
    const response = await request({
      tokenHash: TOKEN_HASH,
      password: STRONG_PASSWORD,
      confirmPassword: STRONG_PASSWORD,
    });

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(alice.password, STRONG_PASSWORD);
    assert.equal(db.recoveryTokens.get(TOKEN_HASH).used, true);
    assert.equal(db.currentUserId, null);
  });

  it("rejects an invalid or already-used token without changing the password", async () => {
    const response = await request({
      tokenHash: "invalid-token",
      password: STRONG_PASSWORD,
      confirmPassword: STRONG_PASSWORD,
    });

    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, "reset_link_invalid");
    assert.equal(alice.password, "Correct-Horse-9!");
  });

  it("validates the password before consuming the recovery token", async () => {
    const response = await request({
      tokenHash: TOKEN_HASH,
      password: "weak",
      confirmPassword: "weak",
    });

    assert.equal(response.status, 400);
    assert.equal(db.recoveryTokens.get(TOKEN_HASH).used, undefined);
  });

  it("does not verify a token when the password confirmation differs", async () => {
    const response = await request({
      tokenHash: TOKEN_HASH,
      password: STRONG_PASSWORD,
      confirmPassword: "Different-Password-1!",
    });

    assert.equal(response.status, 400);
    assert.equal(db.recoveryTokens.get(TOKEN_HASH).used, undefined);
  });

  it("uses the shared IP rate limit", async () => {
    db.rateLimited.add("passwordResetIp");
    const response = await request({
      tokenHash: TOKEN_HASH,
      password: STRONG_PASSWORD,
      confirmPassword: STRONG_PASSWORD,
    });

    assert.equal(response.status, 429);
    assert.ok(Number(response.headers.get("retry-after")) >= 1);
    assert.equal(db.recoveryTokens.get(TOKEN_HASH).used, undefined);
  });

  it("requires a fresh link if the token was consumed but the password update fails", async () => {
    failNext("auth.updateUser", { message: "upstream unavailable", status: 503 });
    const response = await request({
      tokenHash: TOKEN_HASH,
      password: STRONG_PASSWORD,
      confirmPassword: STRONG_PASSWORD,
    });

    assert.equal(response.status, 502);
    assert.equal((await response.json()).code, "reset_update_failed");
    assert.equal(db.recoveryTokens.get(TOKEN_HASH).used, true);
    assert.equal(alice.password, "Correct-Horse-9!");
  });

  it("does not leak upstream verification errors", async () => {
    failNext("auth.verifyOtp", { message: "internal auth service failure", status: 503 });
    const response = await request({
      tokenHash: TOKEN_HASH,
      password: STRONG_PASSWORD,
      confirmPassword: STRONG_PASSWORD,
    });

    assert.equal(response.status, 502);
    const body = JSON.stringify(await response.json());
    assert.ok(!body.includes("internal auth service"));
  });
});
