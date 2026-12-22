import assert from "node:assert/strict";
import { test } from "node:test";

test("the decision page reuses a decision request prefetched from navigation", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async (url, options) => {
    fetchCount += 1;
    assert.equal(url, "/api/decision");
    assert.deepEqual(options, { cache: "no-store" });
    return {
      ok: true,
      json: async () => ({ decision: null, waitlisted: true, participant: false }),
    };
  };

  try {
    const cache = await import(
      `../components/portal/decision-cache.js?test=${Date.now()}`
    );
    cache.prefetchPortalDecision();
    const decision = await cache.getPortalDecision();

    assert.equal(fetchCount, 1);
    assert.equal(decision.waitlisted, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
