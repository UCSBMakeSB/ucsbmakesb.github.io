import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getSupabaseCookieOptions } from "../lib/supabase-cookie-options.js";

describe("Supabase auth cookie scope", () => {
  it("shares auth cookies across makesb.org subdomains", () => {
    assert.deepEqual(getSupabaseCookieOptions("makesb.org"), {
      domain: ".makesb.org",
    });
    assert.deepEqual(getSupabaseCookieOptions("oasis.makesb.org"), {
      domain: ".makesb.org",
    });
    assert.deepEqual(getSupabaseCookieOptions("www.makesb.org"), {
      domain: ".makesb.org",
    });
  });

  it("keeps local and preview cookies host-only", () => {
    assert.equal(getSupabaseCookieOptions("localhost:3000"), undefined);
    assert.equal(
      getSupabaseCookieOptions("makesb-branch.vercel.app"),
      undefined,
    );
  });
});
