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
  const token = typeof body?.code === "string" ? body.code.trim() : "";
  if (!email || !/^\d{6}$/.test(token)) {
    return jsonError("Enter a valid email address and six-digit code.", 400);
  }

  let result;
  try {
    result = await getSupabaseReviewerAuthClient().auth.verifyOtp({
      email,
      token,
      type: "email",
    });
  } catch (error) {
    console.error("Reviewer OTP verification request failed:", error);
    return jsonError("Couldn't verify the code. Request a new code and try again.", 502);
  }

  if (result.error || !result.data?.user || !result.data.session?.access_token) {
    return jsonError(
      "That code is incorrect or expired. You can request a new verification email.",
      400,
    );
  }

  const verifiedEmail = normalizeReviewerEmail(result.data.user.email);
  if (
    verifiedEmail !== email ||
    !result.data.user.email_confirmed_at
  ) {
    return jsonError("Email verification was unsuccessful.", 401);
  }

  const lookup = await findReviewerByEmail(getSupabaseAdmin(), verifiedEmail);
  if (lookup.error) {
    console.error("Verified reviewer lookup failed:", lookup.error);
    return jsonError("Couldn't verify reviewer access.", 500);
  }
  if (!lookup.reviewer) {
    return jsonError(
      "this email is not associated with any verified reviewer!",
      403,
    );
  }

  return NextResponse.json(
    {
      accessToken: result.data.session.access_token,
      reviewer: lookup.reviewer,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
