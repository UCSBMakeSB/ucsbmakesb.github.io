import { NextResponse } from "next/server";
import { deadlineHasPassed, getDeadlineWave } from "../../../../lib/deadlines";
import { getSupabaseAdmin, getSupabaseServer } from "../../../../lib/supabase-server";

export const runtime = "nodejs";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };
const APPLICATION_FIELDS = [
  "preferred_first_name",
  "last_name",
  "email",
  "mobile_number",
  "emergency_contact_name",
  "emergency_contact_mobile_number",
  "major",
  "year",
  "age",
  "country",
  "school",
  "food_allergies",
  "prior_hackathon_experience",
  "resume_path",
];

function response(body, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function POST() {
  const supabaseServer = await getSupabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabaseServer.auth.getUser();

  if (authError || !user) {
    return response({ error: "You must be signed in." }, 401);
  }

  const supabase = getSupabaseAdmin();
  const applicationSelect = ["id", ...APPLICATION_FIELDS].join(",");
  const { data: application, error: applicationError } = await supabase
    .from("applications")
    .select(applicationSelect)
    .eq("user_id", user.id)
    .maybeSingle();

  if (applicationError) {
    console.error("Participant application lookup failed:", applicationError);
    return response({ error: "Couldn't accept your decision." }, 500);
  }
  if (!application) {
    return response({ error: "Application not found." }, 404);
  }

  const { data: existingParticipant, error: participantLookupError } =
    await supabase
      .from("participants")
      .select("id")
      .eq("id", application.id)
      .eq("user_id", user.id)
      .maybeSingle();

  if (participantLookupError) {
    console.error("Participant lookup failed:", participantLookupError);
    return response({ error: "Couldn't accept your decision." }, 500);
  }
  if (existingParticipant) {
    return response({ participant: true });
  }

  const { data: decision, error: decisionError } = await supabase
    .from("decisions")
    .select("reviewed,accepted,wave")
    .eq("application_id", application.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (decisionError) {
    console.error("Acceptance eligibility lookup failed:", decisionError);
    return response({ error: "Couldn't accept your decision." }, 500);
  }
  if (decision?.reviewed !== true || decision.accepted !== true) {
    return response(
      { error: "You aren't currently eligible to accept this decision." },
      403,
    );
  }

  const { data: deadlineWave, error: deadlineError } = await getDeadlineWave(
    supabase,
    decision.wave ?? 1,
  );
  if (deadlineError || !deadlineWave) {
    console.error("Admission acceptance deadline lookup failed:", deadlineError);
    return response({ error: "Couldn't accept your decision." }, 500);
  }
  if (deadlineHasPassed(deadlineWave.admission_acceptance_deadline)) {
    return response(
      {
        code: "admission_acceptance_deadline_passed",
        error: "Your admission offer deadline has passed.",
      },
      410,
    );
  }

  const participant = {
    id: application.id,
    user_id: user.id,
  };
  for (const field of APPLICATION_FIELDS) {
    participant[field] = application[field];
  }

  const { error: insertError } = await supabase
    .from("participants")
    .insert(participant);

  if (insertError?.code === "23505") {
    const { data: participantAfterConflict, error: conflictLookupError } =
      await supabase
        .from("participants")
        .select("id")
        .eq("id", application.id)
        .eq("user_id", user.id)
        .maybeSingle();

    if (conflictLookupError) {
      console.error(
        "Participant conflict lookup failed:",
        conflictLookupError,
      );
      return response({ error: "Couldn't accept your decision." }, 500);
    }
    if (participantAfterConflict) {
      return response({ participant: true });
    }
  }

  if (insertError) {
    if (insertError.code === "P0001") {
      return response(
        {
          code: "admission_acceptance_deadline_passed",
          error: "Your admission offer deadline has passed.",
        },
        410,
      );
    }
    console.error("Participant insert failed:", insertError);
    return response({ error: "Couldn't accept your decision." }, 500);
  }

  return response({ participant: true }, 201);
}
