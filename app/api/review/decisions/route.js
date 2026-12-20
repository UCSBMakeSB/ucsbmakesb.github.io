import { NextResponse } from "next/server";
import { getLatestDeadlineWave } from "../../../../lib/deadlines";
import { getVerifiedReviewer } from "../../../../lib/reviewer-auth";
import { getSupabaseAdmin } from "../../../../lib/supabase-server";

export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECISION_COLUMNS = [
  "application_id",
  "user_id",
  "first_name",
  "last_name",
  "email",
  "reviewed",
  "reviewer_name",
  "reviewed_at",
  "accepted",
  "reviewer_comments",
  "wave",
].join(",");

function invalidRequest(message) {
  return NextResponse.json(
    { error: message },
    { status: 400, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(request) {
  const { response } = await getVerifiedReviewer(request);
  if (response) return response;

  const applicationId = new URL(request.url).searchParams.get("applicationId");
  if (!applicationId || !UUID_PATTERN.test(applicationId)) {
    return invalidRequest("A valid application ID is required.");
  }

  const { data, error } = await getSupabaseAdmin()
    .from("decisions")
    .select(DECISION_COLUMNS)
    .eq("application_id", applicationId)
    .maybeSingle();

  if (error) {
    console.error("Review decision lookup failed:", error);
    return NextResponse.json(
      { error: "Couldn't load the previous decision." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    { decision: data },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request) {
  const { reviewer, response } = await getVerifiedReviewer(request);
  if (response) return response;

  let body;
  try {
    body = await request.json();
  } catch {
    return invalidRequest("The request body must be valid JSON.");
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    !UUID_PATTERN.test(body.application_id ?? "") ||
    !(body.user_id === null || UUID_PATTERN.test(body.user_id ?? "")) ||
    typeof body.first_name !== "string" ||
    !body.first_name.trim() ||
    body.first_name.length > 200 ||
    typeof body.last_name !== "string" ||
    !body.last_name.trim() ||
    body.last_name.length > 200 ||
    typeof body.email !== "string" ||
    !body.email.trim() ||
    body.email.length > 320 ||
    typeof body.accepted !== "boolean" ||
    typeof body.reviewer_comments !== "string" ||
    body.reviewer_comments.length > 10000
  ) {
    return invalidRequest("The decision details are invalid.");
  }

  const supabase = getSupabaseAdmin();
  const { data: latestWave, error: waveError } =
    await getLatestDeadlineWave(supabase);
  if (waveError || !latestWave) {
    console.error("Latest decision wave lookup failed:", waveError);
    return NextResponse.json(
      { error: "Couldn't load the current decision wave." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const decision = {
    application_id: body.application_id,
    user_id: body.user_id,
    first_name: body.first_name.trim(),
    last_name: body.last_name.trim(),
    email: body.email.trim(),
    reviewed: true,
    wave: latestWave.wave_id,
    reviewer_name: reviewer.name,
    reviewed_at: new Date().toISOString(),
    accepted: body.accepted,
    reviewer_comments: body.reviewer_comments,
  };

  const { data, error } = await supabase
    .from("decisions")
    .upsert(decision, { onConflict: "application_id" })
    .select(DECISION_COLUMNS)
    .single();

  if (error) {
    console.error("Review decision save failed:", error);
    return NextResponse.json(
      { error: "Couldn't save the decision." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    { decision: data },
    { headers: { "Cache-Control": "no-store" } },
  );
}
