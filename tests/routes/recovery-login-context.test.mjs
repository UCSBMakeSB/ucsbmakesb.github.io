import "../support/helpers.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { isCookieCleared } from "../support/helpers.mjs";

const RECOVERY_EMAIL_COOKIE = "makesb_recovery_email";
const loginContextRoute = await import(
  "../../app/api/auth/recover/login-context/route.js"
);

test("login context consumes the recovery email cookie", async () => {
  const response = await loginContextRoute.POST();

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.ok(isCookieCleared(response, RECOVERY_EMAIL_COOKIE));
});

test("login context succeeds when the recovery email cookie is already absent", async () => {
  const response = await loginContextRoute.POST();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
});
