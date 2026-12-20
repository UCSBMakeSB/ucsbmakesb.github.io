import { NextResponse } from "next/server";
import {
  findReviewerByEmail,
  normalizeReviewerEmail,
} from "../../../../../lib/reviewer-auth";
import {
  getSupabaseAdmin,
  getSupabaseReviewerAuthClient,
} from "../../../../../lib/supabase-server";

export const runtime = "nodejs";

function jsonError(message, status) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError("The request body must be valid JSON.", 400);
  }

  const email = normalizeReviewerEmail(body?.email);
  if (!email) {
    return jsonError("Enter a valid email address.", 400);
  }

  const supabase = getSupabaseAdmin();
  const lookup = await findReviewerByEmail(supabase, email);
  if (lookup.error) {
    console.error("Reviewer email lookup failed:", lookup.error);
    return jsonError("Couldn't verify this reviewer email.", 500);
  }
  if (!lookup.reviewer) {
    return jsonError(
      "this email is not associated with any verified reviewer!",
      404,
    );
  }

  let result;
  try {
    result = await getSupabaseReviewerAuthClient().auth.signInWithOtp({
      email: lookup.reviewer.email,
      options: { shouldCreateUser: true },
    });
  } catch (error) {
    console.error("Reviewer verification email request failed:", error);
    return jsonError("Couldn't send the verification email. Please try again.", 502);
  }

  if (result.error) {
    console.error("Reviewer verification email request failed:", result.error);
    return jsonError("Couldn't send the verification email. Please try again.", 502);
  }

  return NextResponse.json(
    { message: "A six-digit verification code was sent." },
    { headers: { "Cache-Control": "no-store" } },
  );
}
