import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  OASIS_PROFILE_COLUMNS,
  participantToOasisProfile,
} from "./oasis-profile.js";
import { getSupabaseAdmin, getSupabaseServer } from "./supabase-server";
import { getOasisPath } from "./oasis-host";

export { getOasisPath } from "./oasis-host";

const OASIS_PARTICIPANT_FIELDS =
  "id, user_id, preferred_first_name, last_name, email, team_id";

export async function getOasisParticipant(
  userId,
  { includeProfile = false } = {},
) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("participants")
    .select(
      includeProfile
        ? `${OASIS_PROFILE_COLUMNS}, email, team_id`
        : OASIS_PARTICIPANT_FIELDS,
    )
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    console.error("OASIS participant lookup failed:", error);
    throw new Error("Couldn't verify participant access.");
  }
  if (!data) return null;

  let teamName = null;
  if (data.team_id) {
    const { data: team, error: teamError } = await supabase
      .from("teams")
      .select("name")
      .eq("id", data.team_id)
      .maybeSingle();

    if (teamError) {
      console.error("OASIS team lookup failed:", teamError);
      throw new Error("Couldn't load participant team details.");
    }
    if (!team) {
      console.error("OASIS participant references a missing team:", data.id);
      throw new Error("Couldn't load participant team details.");
    }
    teamName = typeof team.name === "string" ? team.name.trim() || null : null;
  }

  const participant = {
    id: data.id,
    userId: data.user_id,
    teamId: data.team_id,
    teamName,
    firstName: data.preferred_first_name,
    lastName: data.last_name,
    email: data.email,
  };
  if (includeProfile) participant.profile = participantToOasisProfile(data);
  return participant;
}

export async function getCurrentOasisParticipant() {
  const supabase = await getSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const requestHeaders = await headers();
  const loginPath = getOasisPath("/login", requestHeaders.get("host"));

  if (!user) redirect(loginPath);

  const participant = await getOasisParticipant(user.id, {
    includeProfile: true,
  });
  if (!participant) redirect(`${loginPath}?notice=not_participant`);

  return participant;
}
