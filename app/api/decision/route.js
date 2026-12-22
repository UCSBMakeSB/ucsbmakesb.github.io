import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { deadlineHasPassed, getDeadlineWave } from "../../../lib/deadlines";
import { getSupabaseAdmin, getSupabaseServer } from "../../../lib/supabase-server";

export const runtime = "nodejs";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

async function getApplicantContext() {
  const supabaseServer = await getSupabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabaseServer.auth.getUser();

  if (authError || !user) {
    return {
      response: NextResponse.json(
        { error: "You must be signed in." },
        { status: 401, headers: NO_STORE_HEADERS },
      ),
    };
  }

  const supabase = getSupabaseAdmin();
  const { data: application, error: applicationError } = await supabase
    .from("applications")
    .select("id,preferred_first_name")
    .eq("user_id", user.id)
    .maybeSingle();

  if (applicationError) {
    console.error("Decision application lookup failed:", applicationError);
    return {
      response: NextResponse.json(
        { error: "Couldn't load your decision." },
        { status: 500, headers: NO_STORE_HEADERS },
      ),
    };
  }
  if (!application) {
    return {
      response: NextResponse.json(
        { error: "Application not found." },
        { status: 404, headers: NO_STORE_HEADERS },
      ),
    };
  }

  return { supabase, user, application };
}

async function getMembership(supabase, applicationId) {
  const [waitlistResult, participantResult] = await Promise.all([
    supabase
      .from("waitlist")
      .select("application_id")
      .eq("application_id", applicationId)
      .maybeSingle(),
    supabase
      .from("participants")
      .select("id")
      .eq("id", applicationId)
      .maybeSingle(),
  ]);

  if (waitlistResult.error || participantResult.error) {
    const error = waitlistResult.error || participantResult.error;
    console.error("Decision membership lookup failed:", error);
    return { error };
  }

  return {
    waitlisted: Boolean(waitlistResult.data),
    participant: Boolean(participantResult.data),
  };
}

export async function GET() {
  const context = await getApplicantContext();
  if (context.response) return context.response;
  const { supabase, application } = context;

  const { data: decision, error: decisionError } = await supabase
    .from("decisions")
    .select("reviewed,accepted,wave,accepted_from_waitlist")
    .eq("application_id", application.id)
    .maybeSingle();

  if (decisionError) {
    console.error("Decision lookup failed:", decisionError);
    return NextResponse.json(
      { error: "Couldn't load your decision." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  let deadlines = {
    waitlist: null,
    admissionAcceptance: null,
  };
  if (decision) {
    const { data: deadlineWave, error: deadlineError } =
      await getDeadlineWave(supabase, decision.wave ?? 1);
    if (deadlineError || !deadlineWave) {
      console.error("Decision deadline lookup failed:", deadlineError);
      return NextResponse.json(
        { error: "Couldn't load your decision." },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }
    deadlines = {
      waitlist: deadlineWave.waitlist_deadline,
      admissionAcceptance: deadlineWave.admission_acceptance_deadline,
    };
  }

  const membership = await getMembership(supabase, application.id);
  if (membership.error) {
    return NextResponse.json(
      { error: "Couldn't load your decision." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      decision,
      firstName: application.preferred_first_name,
      waitlisted: membership.waitlisted,
      participant: membership.participant,
      deadlines,
      deadlineExpired: {
        waitlist: deadlineHasPassed(deadlines.waitlist),
        admissionAcceptance: deadlineHasPassed(
          deadlines.admissionAcceptance,
        ),
      },
    },
    { headers: NO_STORE_HEADERS },
  );
}

export async function POST() {
  const context = await getApplicantContext();
  if (context.response) return context.response;
  const { supabase, application } = context;

  const { data: decision, error: decisionError } = await supabase
    .from("decisions")
    .select("reviewed,accepted,wave")
    .eq("application_id", application.id)
    .maybeSingle();

  if (decisionError) {
    console.error("Waitlist eligibility lookup failed:", decisionError);
    return NextResponse.json(
      { error: "Couldn't join the waitlist." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
  if (decision?.reviewed !== true || decision.accepted !== false) {
    return NextResponse.json(
      { error: "You aren't currently eligible to join the waitlist." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const membership = await getMembership(supabase, application.id);
  if (membership.error) {
    return NextResponse.json(
      { error: "Couldn't join the waitlist." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
  if (membership.participant) {
    return NextResponse.json(
      { waitlisted: false, participant: true },
      { headers: NO_STORE_HEADERS },
    );
  }
  if (membership.waitlisted) {
    return NextResponse.json(
      { waitlisted: true, participant: false },
      { headers: NO_STORE_HEADERS },
    );
  }

  const { data: deadlineWave, error: deadlineError } = await getDeadlineWave(
    supabase,
    decision.wave ?? 1,
  );
  if (deadlineError || !deadlineWave) {
    console.error("Waitlist deadline lookup failed:", deadlineError);
    return NextResponse.json(
      { error: "Couldn't join the waitlist." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
  if (deadlineHasPassed(deadlineWave.waitlist_deadline)) {
    return NextResponse.json(
      {
        code: "waitlist_deadline_passed",
        error: "The waitlist offer deadline has passed.",
      },
      { status: 410, headers: NO_STORE_HEADERS },
    );
  }

  const joinedAt = new Date().toISOString();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { error: insertError } = await supabase.from("waitlist").insert({
      application_id: application.id,
      joined_at: joinedAt,
      rank: randomInt(1, 2_147_483_648),
    });

    if (!insertError) {
      return NextResponse.json(
        { waitlisted: true, participant: false },
        { status: 201, headers: NO_STORE_HEADERS },
      );
    }

    if (insertError.code === "23505") {
      const { data: existingEntry, error: lookupError } = await supabase
        .from("waitlist")
        .select("application_id")
        .eq("application_id", application.id)
        .maybeSingle();

      if (lookupError) {
        console.error("Waitlist entry lookup failed:", lookupError);
        return NextResponse.json(
          { error: "Couldn't join the waitlist." },
          { status: 500, headers: NO_STORE_HEADERS },
        );
      }
      if (existingEntry) {
        return NextResponse.json(
          { waitlisted: true, participant: false },
          { headers: NO_STORE_HEADERS },
        );
      }
      continue;
    }

    if (insertError.code === "P0001") {
      if (insertError.message === "WAITLIST_DECISION_NOT_ELIGIBLE") {
        return NextResponse.json(
          {
            code: "waitlist_decision_no_longer_eligible",
            error: "Your decision changed before you could join the waitlist.",
          },
          { status: 409, headers: NO_STORE_HEADERS },
        );
      }
      return NextResponse.json(
        {
          code: "waitlist_deadline_passed",
          error: "The waitlist offer deadline has passed.",
        },
        { status: 410, headers: NO_STORE_HEADERS },
      );
    }

    console.error("Waitlist insert failed:", insertError);
    return NextResponse.json(
      { error: "Couldn't join the waitlist." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  console.error("Waitlist insert failed after repeated rank conflicts.");
  return NextResponse.json(
    { error: "Couldn't join the waitlist. Please try again." },
    { status: 500, headers: NO_STORE_HEADERS },
  );
}
