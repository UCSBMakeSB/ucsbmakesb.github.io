import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import {
  getClientIp,
  getEmailIdentifier,
  getRateLimiters,
  rateLimitResponse,
} from "../../../../../lib/rate-limit";
import { getPasswordError } from "../../../../../lib/password-policy.js";

export const runtime = "nodejs";

function getAuthClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY environment variable.",
    );
  }

  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      flowType: "implicit",
    },
  });
}

function rateLimitedResponse(result) {
  const body = rateLimitResponse(result);
  return NextResponse.json(body, {
    status: 429,
    headers: { "Retry-After": String(body.retryAfterSeconds) },
  });
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const tokenHash =
    typeof body.tokenHash === "string" ? body.tokenHash.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const confirmPassword =
    typeof body.confirmPassword === "string" ? body.confirmPassword : "";

  if (!tokenHash || tokenHash.length > 512) {
    return NextResponse.json(
      {
        error: "This password reset link is invalid or has expired.",
        code: "reset_link_invalid",
      },
      { status: 400 },
    );
  }
  if (password !== confirmPassword) {
    return NextResponse.json(
      { error: "Your new passwords don't match." },
      { status: 400 },
    );
  }
  const passwordError = getPasswordError(password);
  if (passwordError) {
    return NextResponse.json({ error: passwordError }, { status: 400 });
  }

  const limiters = getRateLimiters();
  const ipResult = await limiters.passwordResetIp.limit(
    `ip:${getClientIp(request)}`,
  );
  if (!ipResult.success) return rateLimitedResponse(ipResult);

  const tokenResult = await limiters.passwordResetEmail.limit(
    `token:${getEmailIdentifier(tokenHash)}`,
  );
  if (!tokenResult.success) return rateLimitedResponse(tokenResult);

  let recoveryTokenVerified = false;
  try {
    const auth = getAuthClient().auth;
    const { error: verificationError } = await auth.verifyOtp({
      token_hash: tokenHash,
      type: "recovery",
    });
    if (verificationError) {
      if (verificationError.status === 429) {
        return NextResponse.json(
          { error: "Too many attempts. Please try again later." },
          { status: 429, headers: { "Retry-After": "60" } },
        );
      }
      if (verificationError.status >= 500) {
        console.error("Password reset token verification failed:", verificationError);
        return NextResponse.json(
          {
            error: "We couldn't verify your reset link. Reopen the email link or request a new one.",
            code: "reset_verification_failed",
          },
          { status: 502 },
        );
      }
      return NextResponse.json(
        {
          error: "This password reset link is invalid or has expired.",
          code: "reset_link_invalid",
        },
        { status: 400 },
      );
    }

    recoveryTokenVerified = true;
    const { error: passwordError } = await auth.updateUser({ password });
    if (passwordError) {
      console.error("Password reset failed:", passwordError);
      return NextResponse.json(
        {
          error: "The reset link was accepted, but the password couldn't be updated. Request a new link.",
          code: "reset_update_failed",
        },
        { status: 502 },
      );
    }
  } catch (error) {
    console.error("Password reset failed:", error);
    if (recoveryTokenVerified) {
      return NextResponse.json(
        {
          error: "The reset link was accepted, but the password couldn't be updated. Request a new link.",
          code: "reset_update_failed",
        },
        { status: 502 },
      );
    }
    return NextResponse.json(
      {
        error: "We couldn't verify your reset link. Reopen the email link or request a new one.",
        code: "reset_verification_failed",
      },
      { status: 502 },
    );
  }

  return NextResponse.json({ ok: true });
}
