import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  getResumeExtension,
  RESUME_CONTENT_TYPES,
  validateResume,
} from "../../../../lib/application-validation";
import {
  getOasisProfileMissingFields,
  OASIS_PROFILE_COLUMNS,
  OASIS_PROFILE_TEXT_FIELDS,
  participantToOasisProfile,
} from "../../../../lib/oasis-profile";
import { getSupabaseAdmin, getSupabaseServer } from "../../../../lib/supabase-server";

export const runtime = "nodejs";

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store, max-age=0" };

async function getAuthenticatedUser() {
  const supabase = await getSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

async function getParticipant(supabase, userId, columns = OASIS_PROFILE_COLUMNS) {
  const { data, error } = await supabase
    .from("participants")
    .select(columns)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    console.error("OASIS profile participant lookup failed:", error);
    return { error };
  }
  return { participant: data };
}

function profileResponse(participant, status = 200) {
  const profile = participantToOasisProfile(participant);
  return NextResponse.json(
    { profile, missingFields: getOasisProfileMissingFields(profile) },
    { status, headers: PRIVATE_HEADERS },
  );
}

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json(
      { error: "You must be signed in." },
      { status: 401, headers: PRIVATE_HEADERS },
    );
  }

  const { participant, error } = await getParticipant(
    getSupabaseAdmin(),
    user.id,
  );
  if (error) {
    return NextResponse.json(
      { error: "Couldn't load your OASIS profile." },
      { status: 500, headers: PRIVATE_HEADERS },
    );
  }
  if (!participant) {
    return NextResponse.json(
      { error: "Participant access required." },
      { status: 403, headers: PRIVATE_HEADERS },
    );
  }

  return profileResponse(participant);
}

async function updateProfile(user, body) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    return NextResponse.json(
      { error: "Invalid profile data." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const allowedFields = new Set([
    ...Object.keys(OASIS_PROFILE_TEXT_FIELDS),
    "experience",
  ]);
  const unsupportedFields = Object.keys(body).filter(
    (field) => !allowedFields.has(field),
  );
  if (unsupportedFields.length > 0) {
    return NextResponse.json(
      { error: "Some submitted fields can't be edited here." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const updates = {};
  const errors = {};
  for (const [field, [column, maxLength]] of Object.entries(
    OASIS_PROFILE_TEXT_FIELDS,
  )) {
    if (!(field in body)) continue;
    if (typeof body[field] !== "string") {
      errors[field] = "Must be text.";
      continue;
    }

    const value = body[field].trim();
    if (value.length > maxLength) {
      errors[field] = `Must be ${maxLength} characters or fewer.`;
      continue;
    }
    updates[column] = column === "food_allergies" && !value ? null : value;
  }

  if ("experience" in body) {
    if (body.experience === "") {
      // An untouched select placeholder does not erase the participant's answer.
    } else if (body.experience === "yes" || body.experience === "no") {
      updates.prior_hackathon_experience = body.experience === "yes";
    } else {
      errors.experience = "Choose yes or no.";
    }
  }

  if (Object.keys(errors).length > 0) {
    return NextResponse.json(
      { error: "Please fix the highlighted fields.", fields: errors },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }
  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: "No profile changes submitted." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const supabase = getSupabaseAdmin();
  const { participant, error: lookupError } = await getParticipant(
    supabase,
    user.id,
    "id",
  );
  if (lookupError) {
    return NextResponse.json(
      { error: "Couldn't load your OASIS profile." },
      { status: 500, headers: PRIVATE_HEADERS },
    );
  }
  if (!participant) {
    return NextResponse.json(
      { error: "Participant access required." },
      { status: 403, headers: PRIVATE_HEADERS },
    );
  }

  const { data: updatedParticipant, error: updateError } = await supabase
    .from("participants")
    .update(updates)
    .eq("user_id", user.id)
    .eq("id", participant.id)
    .select(OASIS_PROFILE_COLUMNS)
    .maybeSingle();

  if (updateError) {
    console.error("OASIS profile update failed:", updateError);
    return NextResponse.json(
      { error: "Couldn't save your OASIS profile." },
      { status: 500, headers: PRIVATE_HEADERS },
    );
  }
  if (!updatedParticipant) {
    return NextResponse.json(
      { error: "Your profile changed. Refresh the page and try again." },
      { status: 409, headers: PRIVATE_HEADERS },
    );
  }

  return profileResponse(updatedParticipant);
}

async function uploadResume(user, formData) {
  const entries = Array.from(formData.entries());
  if (entries.length !== 1 || entries[0][0] !== "resume") {
    return NextResponse.json(
      { error: "Submit only a resume file when uploading your resume." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const resumeResult = validateResume(formData.get("resume"), {
    required: true,
  });
  if (!resumeResult.ok) {
    return NextResponse.json(
      {
        error: "Please choose a valid resume file.",
        fields: resumeResult.errors,
      },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }

  const supabase = getSupabaseAdmin();
  const { participant, error: lookupError } = await getParticipant(
    supabase,
    user.id,
    "id, resume_path",
  );
  if (lookupError) {
    return NextResponse.json(
      { error: "Couldn't load your OASIS profile." },
      { status: 500, headers: PRIVATE_HEADERS },
    );
  }
  if (!participant) {
    return NextResponse.json(
      { error: "Participant access required." },
      { status: 403, headers: PRIVATE_HEADERS },
    );
  }

  const extension = getResumeExtension(resumeResult.file);
  const newResumePath = `participants/${participant.id}-${randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage
    .from("resumes")
    .upload(newResumePath, await resumeResult.file.arrayBuffer(), {
      contentType: RESUME_CONTENT_TYPES[extension],
      upsert: false,
    });

  if (uploadError) {
    console.error("OASIS resume upload failed:", uploadError);
    return NextResponse.json(
      { error: "We couldn't upload your resume. Please try again." },
      { status: 500, headers: PRIVATE_HEADERS },
    );
  }

  let update = supabase
    .from("participants")
    .update({ resume_path: newResumePath })
    .eq("user_id", user.id)
    .eq("id", participant.id);
  update =
    participant.resume_path == null
      ? update.is("resume_path", null)
      : update.eq("resume_path", participant.resume_path);
  const { data: updatedParticipant, error: updateError } = await update
    .select(OASIS_PROFILE_COLUMNS)
    .maybeSingle();

  if (updateError || !updatedParticipant) {
    const { error: cleanupError } = await supabase.storage
      .from("resumes")
      .remove([newResumePath]);
    if (cleanupError) {
      console.error("OASIS orphaned resume cleanup failed:", cleanupError);
    }

    if (updateError) {
      console.error("OASIS resume update failed:", updateError);
      return NextResponse.json(
        { error: "Couldn't save your resume." },
        { status: 500, headers: PRIVATE_HEADERS },
      );
    }
    return NextResponse.json(
      {
        error: "Your resume changed while this upload was processing. Please try again.",
      },
      { status: 409, headers: PRIVATE_HEADERS },
    );
  }

  // The previous object may still be referenced by the application record.
  return profileResponse(updatedParticipant);
}

export async function PATCH(request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json(
      { error: "You must be signed in." },
      { status: 401, headers: PRIVATE_HEADERS },
    );
  }

  if (request.headers.get("content-type")?.includes("multipart/form-data")) {
    let formData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: "Invalid multipart form data." },
        { status: 400, headers: PRIVATE_HEADERS },
      );
    }
    return uploadResume(user, formData);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request body." },
      { status: 400, headers: PRIVATE_HEADERS },
    );
  }
  return updateProfile(user, body);
}
