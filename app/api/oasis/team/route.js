import { randomInt, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getSupabaseAdmin, getSupabaseServer } from "../../../../lib/supabase-server";

export const runtime = "nodejs";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };
const TEAM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const TEAM_CODE_LENGTH = 6;
const TEAM_CODE_LIFETIME_MS = 3 * 24 * 60 * 60 * 1000;
const TEAM_CODE_ATTEMPTS = 5;
const MAX_TEAM_NAME_LENGTH = 100;

function response(body, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

async function getContext() {
  const supabaseServer = await getSupabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabaseServer.auth.getUser();

  if (authError || !user) {
    return { response: response({ error: "You must be signed in." }, 401) };
  }

  const supabase = getSupabaseAdmin();
  const { data: participant, error } = await supabase
    .from("participants")
    .select(
      "id, user_id, team_id, preferred_first_name, last_name, email",
    )
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("OASIS team participant lookup failed:", error);
    return { response: response({ error: "Couldn't load your team." }, 500) };
  }
  if (!participant) {
    return {
      response: response({ error: "Participant access required." }, 403),
    };
  }

  return { supabase, user, participant };
}

function participantName(participant) {
  return [participant.preferred_first_name, participant.last_name]
    .filter((part) => typeof part === "string" && part.trim())
    .map((part) => part.trim())
    .join(" ");
}

function generateTeamCode() {
  return Array.from({ length: TEAM_CODE_LENGTH }, () =>
    TEAM_CODE_ALPHABET[randomInt(TEAM_CODE_ALPHABET.length)],
  ).join("");
}

function validCodeWindow(codeRow, now) {
  const createdAt = Date.parse(codeRow.created_at);
  const expiresAt = Date.parse(codeRow.expires_at);
  if (!Number.isFinite(createdAt) || !Number.isFinite(expiresAt)) return null;
  return {
    createdAt,
    expiresAt,
    valid: createdAt <= now && now <= expiresAt,
  };
}

async function loadTeamMembers(supabase, teamId) {
  const { data, error } = await supabase
    .from("participants")
    .select("id, preferred_first_name, last_name, email")
    .eq("team_id", teamId)
    .order("preferred_first_name", { ascending: true })
    .order("last_name", { ascending: true });

  if (error) {
    console.error("OASIS team member lookup failed:", error);
    return { error };
  }

  return {
    members: data.map((member) => ({
      firstName: member.preferred_first_name,
      lastName: member.last_name,
      email: member.email,
    })),
  };
}

async function teamDetails(supabase, team, participantId) {
  const { members, error } = await loadTeamMembers(supabase, team.id);
  if (error) {
    return {
      response: response({ error: "Couldn't load team members." }, 500),
    };
  }

  return {
    team: {
      id: team.id,
      name: team.name,
      isCreator: team.creator_id === participantId,
      members,
    },
  };
}

async function expiredCodeResponse(supabase, team) {
  let creatorName = "";
  if (team.creator_id) {
    const { data: creator, error } = await supabase
      .from("participants")
      .select("preferred_first_name, last_name")
      .eq("id", team.creator_id)
      .maybeSingle();

    if (error) {
      console.error("OASIS team creator lookup failed:", error);
      return response({ error: "Couldn't verify the team creator." }, 500);
    }
    if (creator) creatorName = participantName(creator);
  }

  const error = creatorName
    ? `This team code has expired! Ask the team creator, ${creatorName}, to generate a new code.`
    : "This team code has expired! Ask the team creator to generate a new code.";
  return response({ code: "team_code_expired", error }, 410);
}

async function teamForCode(supabase, participantId, inputCode) {
  if (typeof inputCode !== "string") {
    return {
      response: response({ error: "Enter a 6-character team code." }, 400),
    };
  }
  const code = inputCode.trim().toUpperCase();
  if (!new RegExp(`^[A-Z0-9]{${TEAM_CODE_LENGTH}}$`).test(code)) {
    return {
      response: response({ error: "Enter a 6-character team code." }, 400),
    };
  }

  const { data: codeRow, error: codeError } = await supabase
    .from("team_codes")
    .select("team_id, team_code, created_at, expires_at")
    .eq("team_code", code)
    .maybeSingle();

  if (codeError) {
    console.error("OASIS team code lookup failed:", codeError);
    return { response: response({ error: "Couldn't look up that team code." }, 500) };
  }
  if (!codeRow) {
    return { response: response({ error: "No team was found for that code." }, 404) };
  }

  const { data: team, error: teamError } = await supabase
    .from("teams")
    .select("id, name, creator_id")
    .eq("id", codeRow.team_id)
    .maybeSingle();

  if (teamError) {
    console.error("OASIS team code team lookup failed:", teamError);
    return { response: response({ error: "Couldn't load that team." }, 500) };
  }
  if (!team) {
    return { response: response({ error: "That team is no longer available." }, 404) };
  }

  const window = validCodeWindow(codeRow, Date.now());
  if (!window) {
    console.error("OASIS team code has invalid timestamps:", codeRow.team_id);
    return { response: response({ error: "Couldn't verify that team code." }, 500) };
  }
  if (!window.valid) {
    return { response: await expiredCodeResponse(supabase, team) };
  }

  const details = await teamDetails(supabase, team, participantId);
  if (details.response) return details;
  return { team: details.team, code };
}

async function loadTeamById(supabase, teamId, participantId) {
  const { data: team, error } = await supabase
    .from("teams")
    .select("id, name, creator_id")
    .eq("id", teamId)
    .maybeSingle();

  if (error) {
    console.error("OASIS team lookup failed:", error);
    return { response: response({ error: "Couldn't load your team." }, 500) };
  }
  if (!team) {
    return { response: response({ error: "Your team could not be found." }, 404) };
  }

  return teamDetails(supabase, team, participantId);
}

async function issueTeamCode(supabase, teamId, now) {
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + TEAM_CODE_LIFETIME_MS).toISOString();
  let { data: existingCode, error: lookupError } = await supabase
    .from("team_codes")
    .select("team_id")
    .eq("team_id", teamId)
    .maybeSingle();

  if (lookupError) {
    console.error("OASIS team code state lookup failed:", lookupError);
    return null;
  }

  for (let attempt = 0; attempt < TEAM_CODE_ATTEMPTS; attempt += 1) {
    const teamCode = generateTeamCode();
    const values = { team_code: teamCode, created_at: createdAt, expires_at: expiresAt };
    const query = existingCode
      ? supabase
          .from("team_codes")
          .update(values)
          .eq("team_id", teamId)
      : supabase.from("team_codes").insert({ team_id: teamId, ...values });
    const { data, error } = await query
      .select("team_id, team_code, created_at, expires_at")
      .maybeSingle();

    if (!error && data) return data;
    if (error?.code === "23505") {
      const { data: refreshedCode, error: refreshError } = await supabase
        .from("team_codes")
        .select("team_id")
        .eq("team_id", teamId)
        .maybeSingle();
      if (refreshError) {
        console.error("OASIS team code retry lookup failed:", refreshError);
        return null;
      }
      existingCode = refreshedCode;
      continue;
    }

    if (error) console.error("OASIS team code write failed:", error);
    else console.error("OASIS team code write returned no row.");
    return null;
  }

  console.error("OASIS team code generation failed after repeated conflicts.");
  return null;
}

async function deleteCreatedTeam(supabase, teamId) {
  const { error: codeError } = await supabase
    .from("team_codes")
    .delete()
    .eq("team_id", teamId);
  if (codeError) console.error("OASIS team code cleanup failed:", codeError);

  const { error: teamError } = await supabase
    .from("teams")
    .delete()
    .eq("id", teamId);
  if (teamError) console.error("OASIS team cleanup failed:", teamError);
}

async function createTeam(supabase, participant, body) {
  if (participant.team_id) {
    return response({ error: "You are already on a team." }, 409);
  }
  if (typeof body.name !== "string") {
    return response({ error: "Enter a team name." }, 400);
  }
  const name = body.name.trim();
  if (!name) return response({ error: "Enter a team name." }, 400);
  if (name.length > MAX_TEAM_NAME_LENGTH) {
    return response(
      { error: `Team names must be ${MAX_TEAM_NAME_LENGTH} characters or fewer.` },
      400,
    );
  }

  const now = new Date();
  const teamId = randomUUID();
  const { data: team, error: teamError } = await supabase
    .from("teams")
    .insert({
      id: teamId,
      name,
      created_at: now.toISOString(),
      creator_id: participant.id,
    })
    .select("id, name, creator_id")
    .single();

  if (teamError || !team) {
    console.error("OASIS team creation failed:", teamError);
    return response({ error: "Couldn't create your team." }, 500);
  }

  const codeRow = await issueTeamCode(supabase, teamId, now);
  if (!codeRow) {
    await deleteCreatedTeam(supabase, teamId);
    return response({ error: "Couldn't generate a team code. Please try again." }, 500);
  }

  const { data: updatedParticipant, error: updateError } = await supabase
    .from("participants")
    .update({ team_id: teamId })
    .eq("id", participant.id)
    .eq("user_id", participant.user_id)
    .is("team_id", null)
    .select("id")
    .maybeSingle();

  if (updateError || !updatedParticipant) {
    await deleteCreatedTeam(supabase, teamId);
    if (updateError) {
      console.error("OASIS team creator assignment failed:", updateError);
      return response({ error: "Couldn't add you to your new team." }, 500);
    }
    return response({ error: "You are already on a team." }, 409);
  }

  return response(
    {
      team: {
        id: team.id,
        name: team.name,
        isCreator: true,
        members: [
          {
            firstName: participant.preferred_first_name,
            lastName: participant.last_name,
            email: participant.email,
          },
        ],
      },
      teamCode: codeRow.team_code,
      expiresAt: codeRow.expires_at,
    },
    201,
  );
}

async function joinTeam(supabase, participant, body) {
  const result = await teamForCode(supabase, participant.id, body.teamCode);
  if (result.response) return result.response;

  if (participant.team_id && participant.team_id !== result.team.id) {
    return response({ error: "You are already on another team." }, 409);
  }
  if (participant.team_id === result.team.id) {
    return response({ team: result.team });
  }

  const { data, error } = await supabase
    .from("participants")
    .update({ team_id: result.team.id })
    .eq("id", participant.id)
    .eq("user_id", participant.user_id)
    .is("team_id", null)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("OASIS team join failed:", error);
    return response({ error: "Couldn't join that team." }, 500);
  }
  if (!data) {
    return response({ error: "You are already on a team." }, 409);
  }

  const details = await loadTeamById(supabase, result.team.id, participant.id);
  if (details.response) return details.response;
  return response({ team: details.team });
}

async function regenerateTeamCode(supabase, participant) {
  if (!participant.team_id) {
    return response({ error: "Create or join a team first." }, 409);
  }

  const { data: team, error } = await supabase
    .from("teams")
    .select("id, creator_id")
    .eq("id", participant.team_id)
    .maybeSingle();
  if (error) {
    console.error("OASIS team code owner lookup failed:", error);
    return response({ error: "Couldn't verify team ownership." }, 500);
  }
  if (!team) return response({ error: "Your team could not be found." }, 404);
  if (team.creator_id !== participant.id) {
    return response({ error: "Only the team creator can generate a new code." }, 403);
  }

  const codeRow = await issueTeamCode(supabase, team.id, new Date());
  if (!codeRow) {
    return response({ error: "Couldn't generate a team code. Please try again." }, 500);
  }
  return response({
    teamCode: codeRow.team_code,
    expiresAt: codeRow.expires_at,
  });
}

async function leaveTeam(supabase, participant, body) {
  if (typeof body.teamName !== "string") {
    return response({ error: "Type your exact team name to confirm." }, 400);
  }

  const { data, error } = await supabase.rpc("leave_oasis_team", {
    p_participant_id: participant.id,
    p_team_name: body.teamName,
  });

  if (error) {
    console.error("OASIS leave team operation failed:", error);
    return response({ error: "Couldn't update your team membership." }, 500);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    console.error("OASIS leave team operation returned an invalid result.");
    return response({ error: "Couldn't update your team membership." }, 500);
  }

  const expectedErrors = {
    not_on_team: {
      status: 409,
      message: "You are not currently on a team.",
    },
    team_not_found: {
      status: 404,
      message: "Your team could not be found.",
    },
    team_name_mismatch: {
      status: 400,
      message: "The team name does not match.",
    },
    membership_changed: {
      status: 409,
      message: "Your team membership changed. Reload and try again.",
    },
  };
  if (data.error) {
    const expected = expectedErrors[data.error];
    if (expected) return response({ error: expected.message }, expected.status);
    console.error("OASIS leave team operation returned an error:", data.error);
    return response({ error: "Couldn't update your team membership." }, 500);
  }
  if (
    !["left", "disbanded"].includes(data.status) ||
    typeof data.teamName !== "string"
  ) {
    console.error("OASIS leave team operation returned an invalid result.");
    return response({ error: "Couldn't update your team membership." }, 500);
  }

  return response({ status: data.status, teamName: data.teamName });
}

export async function GET() {
  const context = await getContext();
  if (context.response) return context.response;
  const { supabase, participant } = context;

  if (!participant.team_id) return response({ team: null });

  const details = await loadTeamById(
    supabase,
    participant.team_id,
    participant.id,
  );
  if (details.response) return details.response;

  let teamCode = null;
  let expiresAt = null;
  let codeExpired = false;
  if (details.team.isCreator) {
    const { data: codeRow, error } = await supabase
      .from("team_codes")
      .select("team_code, created_at, expires_at")
      .eq("team_id", participant.team_id)
      .maybeSingle();

    if (error) {
      console.error("OASIS current team code lookup failed:", error);
      return response({ error: "Couldn't load your team code." }, 500);
    }
    if (codeRow) {
      const window = validCodeWindow(codeRow, Date.now());
      if (!window) {
        console.error("OASIS team code has invalid timestamps:", participant.team_id);
        return response({ error: "Couldn't verify your team code." }, 500);
      }
      expiresAt = codeRow.expires_at;
      if (window.valid) teamCode = codeRow.team_code;
      else codeExpired = true;
    }
  }

  return response({
    team: { ...details.team, teamCode, expiresAt, codeExpired },
  });
}

export async function POST(request) {
  const context = await getContext();
  if (context.response) return context.response;

  let body;
  try {
    body = await request.json();
  } catch {
    return response({ error: "Invalid request body." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return response({ error: "Invalid request body." }, 400);
  }

  const { supabase, participant } = context;
  if (body.action === "create") {
    return createTeam(supabase, participant, body);
  }
  if (body.action === "lookup") {
    const result = await teamForCode(
      supabase,
      participant.id,
      body.teamCode,
    );
    if (result.response) return result.response;
    return response({ team: result.team });
  }
  if (body.action === "join") {
    return joinTeam(supabase, participant, body);
  }
  if (body.action === "regenerate") {
    return regenerateTeamCode(supabase, participant);
  }
  if (body.action === "leave") {
    return leaveTeam(supabase, participant, body);
  }
  return response({ error: "Choose a valid team action." }, 400);
}
