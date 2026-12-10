import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "./supabase-server";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REVIEWER_COLUMNS = "id,name,email";

export function normalizeReviewerEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_PATTERN.test(email) ? email : null;
}

function escapeIlikePattern(value) {
  return value.replace(/[\\%_]/g, "\\$&");
}

export async function findReviewerByEmail(supabase, email) {
  const { data, error } = await supabase
    .from("reviewers")
    .select(REVIEWER_COLUMNS)
    .ilike("email", escapeIlikePattern(email))
    .limit(2);

  if (error) return { reviewer: null, error };

  const matches = (data ?? []).filter(
    (reviewer) => reviewer.email?.trim().toLowerCase() === email,
  );
  if (matches.length > 1) {
    return {
      reviewer: null,
      error: new Error("Multiple reviewer records use this email address."),
    };
  }

  return { reviewer: matches[0] ?? null, error: null };
}

function authorizationError(status, message) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function getVerifiedReviewer(request) {
  const authorization = request.headers.get("authorization") ?? "";
  const token = /^Bearer\s+(.+)$/i.exec(authorization)?.[1]?.trim();
  if (!token) {
    return {
      reviewer: null,
      response: authorizationError(401, "Reviewer verification is required."),
    };
  }

  const supabase = getSupabaseAdmin();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser(token);

  if (authError || !user?.email_confirmed_at) {
    return {
      reviewer: null,
      response: authorizationError(401, "Reviewer verification is required."),
    };
  }

  const email = normalizeReviewerEmail(user.email);
  if (!email) {
    return {
      reviewer: null,
      response: authorizationError(401, "Reviewer verification is required."),
    };
  }

  const { reviewer, error } = await findReviewerByEmail(supabase, email);
  if (error) {
    console.error("Reviewer authorization lookup failed:", error);
    return {
      reviewer: null,
      response: authorizationError(500, "Couldn't verify reviewer access."),
    };
  }

  if (!reviewer) {
    return {
      reviewer: null,
      response: authorizationError(403, "This account is not an authorized reviewer."),
    };
  }

  return { reviewer, response: null };
}
