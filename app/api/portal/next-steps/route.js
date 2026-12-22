import { NextResponse } from "next/server";
import {
  getSupabaseAdmin,
  getSupabaseServer,
} from "../../../../lib/supabase-server";

export const runtime = "nodejs";

const DESC = `Once again, congratulations on being accepted to MakeSB!
Now that you've accepted your admittance, you need to find and join a team through our discord. This discord will be the fastest way
for you to connect with other participants and our team until the event, so you must join it. You can also find event information, workshop details, and more
on it. However, keep checking back on this portal and your email for more details as they are released!`;

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
};

function response(body, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function GET() {
  const supabaseServer = await getSupabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabaseServer.auth.getUser();

  if (authError || !user) {
    return response({ error: "You must be signed in." }, 401);
  }

  const { data: participant, error } = await getSupabaseAdmin()
    .from("participants")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Next steps participant lookup failed:", error);
    return response({ error: "Couldn't verify participant access." }, 500);
  }
  if (!participant) {
    return response({ error: "Participant access required." }, 403);
  }

  return response({
    heading: "Next Steps",
    description: DESC,
    discordLabel: "Join the Discord!",
    discordUrl: "https://discord.gg/k6nN8jZDbD",
  });
}
