import { NextResponse } from "next/server";
import { getSupabaseAdmin, getSupabaseServer } from "../../../lib/supabase-server";

export const runtime = "nodejs";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET() {
  const supabaseServer = await getSupabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabaseServer.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: "You must be signed in." },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: application, error: applicationError } = await supabase
    .from("applications")
    .select("id,preferred_first_name")
    .eq("user_id", user.id)
    .maybeSingle();

  if (applicationError) {
    console.error("Decision application lookup failed:", applicationError);
    return NextResponse.json(
      { error: "Couldn't load your decision." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
  if (!application) {
    return NextResponse.json(
      { error: "Application not found." },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  const { data: decision, error: decisionError } = await supabase
    .from("decisions")
    .select("reviewed,accepted")
    .eq("application_id", application.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (decisionError) {
    console.error("Decision lookup failed:", decisionError);
    return NextResponse.json(
      { error: "Couldn't load your decision." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { decision, firstName: application.preferred_first_name },
    { headers: NO_STORE_HEADERS },
  );
}
