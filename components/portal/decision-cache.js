"use client";

const DECISION_CACHE_TTL = 10_000;

let cachedDecisionRequest;
let cachedDecisionAt = 0;

async function requestDecision() {
  const response = await fetch("/api/decision", { cache: "no-store" });
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Couldn't load your decision.");
  }

  return data;
}

export function getPortalDecision() {
  if (
    !cachedDecisionRequest ||
    Date.now() - cachedDecisionAt > DECISION_CACHE_TTL
  ) {
    cachedDecisionAt = Date.now();
    const request = requestDecision();
    cachedDecisionRequest = request;
    request.catch(() => {
      if (cachedDecisionRequest === request) {
        cachedDecisionRequest = undefined;
        cachedDecisionAt = 0;
      }
    });
  }

  return cachedDecisionRequest;
}

export function prefetchPortalDecision() {
  void getPortalDecision().catch((error) => {
    console.error("Decision prefetch failed:", error);
  });
}
