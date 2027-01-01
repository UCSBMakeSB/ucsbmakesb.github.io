import { NextResponse } from "next/server";
import { getOasisParticipant } from "../../../../lib/oasis-data";
import { getSupabaseServer } from "../../../../lib/supabase-server";

export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
};

function response(body, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function GET() {
  const supabase = await getSupabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return response({ error: "You must be signed in." }, 401);
  }

  try {
    const participant = await getOasisParticipant(user.id);
    if (!participant) {
      return response({ error: "Participant access required." }, 403);
    }
    return response({ participant });
  } catch (error) {
    console.error("OASIS access verification failed:", error);
    return response({ error: "Couldn't verify participant access." }, 500);
  }
}
