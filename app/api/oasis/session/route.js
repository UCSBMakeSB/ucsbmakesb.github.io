import { NextResponse } from "next/server";
import { getOasisParticipant } from "../../../../lib/oasis-data";
import { getSupabaseServer } from "../../../../lib/supabase-server";

export const runtime = "nodejs";

function redirectToOasis(notice) {
  const url = new URL("https://oasis.makesb.org/");
  if (notice) {
    url.pathname = "/login";
    url.searchParams.set("notice", notice);
  }
  const response = NextResponse.redirect(url);
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}

export async function GET() {
  const supabase = await getSupabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return redirectToOasis("session_unavailable");
  }

  try {
    const participant = await getOasisParticipant(user.id);
    if (!participant) return redirectToOasis("not_participant");
  } catch (error) {
    console.error("OASIS session verification failed:", error);
    return NextResponse.json(
      { error: "Couldn't verify participant access." },
      {
        status: 500,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      },
    );
  }

  const {
    data: { session },
    error: refreshError,
  } = await supabase.auth.refreshSession();

  if (refreshError || !session || session.user.id !== user.id) {
    if (refreshError) {
      console.error("OASIS session refresh failed:", refreshError);
    }
    return redirectToOasis("session_unavailable");
  }

  return redirectToOasis();
}
