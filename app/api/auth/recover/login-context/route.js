import { NextResponse } from "next/server";

export const runtime = "nodejs";

const RECOVERY_EMAIL_COOKIE = "makesb_recovery_email";

export async function POST() {
  const response = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } },
  );
  response.cookies.delete(RECOVERY_EMAIL_COOKIE);
  return response;
}
