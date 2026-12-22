import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getSupabaseAdmin, getSupabaseServer } from "../../../lib/supabase-server";
import { revalidatePortalAccount } from "../../../lib/portal-data";
import {
  getResumeExtension,
  SCHOOL_BUCKET_MESSAGE,
  validateResume,
} from "../../../lib/application-validation";
import { isLegacyBucket, SCHOOL_MAX_LENGTH } from "../../../lib/schools";

export const runtime = "nodejs";

// NOT NULL columns that may be blank now: store "" rather than null.
const BLANK_OK_COLUMNS = new Set(["mobile_number", "emergency_contact_name", "emergency_contact_mobile_number", "age"]);
const RESUME_CONTENT_TYPES = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

const PROFILE_FIELDS = {
  preferredFirstName: ["preferred_first_name", 100, true],
  lastName: ["last_name", 100, true],
  mobileNumber: ["mobile_number", 40, false], // not asked on the application any more
  emergencyContactName: ["emergency_contact_name", 150, false], // not asked on the application any more
  emergencyContactMobileNumber: ["emergency_contact_mobile_number", 40, false], // not asked on the application any more
  major: ["major", 100, true],
  year: ["year", 100, true],
  age: ["age", 100, false], // not asked on the application any more
  country: ["country", 100, true],
  school: ["school", SCHOOL_MAX_LENGTH, true],
  "food-allergies": ["food_allergies", 500, false],
};

async function getAuthenticatedUser() {
  const supabase = await getSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

function applicationToAccount(application, email) {
  return {
    complete: application.complete === true,
    firstName: application.preferred_first_name,
    lastName: application.last_name,
    email: email ?? application.email,
    mobileNumber: application.mobile_number,
    emergencyContactName: application.emergency_contact_name,
    emergencyContactMobileNumber: application.emergency_contact_mobile_number,
    major: application.major,
    year: application.year,
    age: application.age,
    country: application.country,
    school: application.school,
    "food-allergies": application.food_allergies ?? "",
    resume: application.resume_path
      ? { name: application.resume_path.split("/").pop() }
      : null,
  };
}

async function uploadResume(user, formData) {
  const entries = Array.from(formData.entries());
  if (entries.length !== 1 || entries[0][0] !== "resume") {
    return NextResponse.json(
      { error: "Submit only a resume file when uploading your resume." },
      { status: 400 },
    );
  }

  const resumeResult = validateResume(formData.get("resume"), {
    required: true,
  });
  if (!resumeResult.ok) {
    return NextResponse.json(
      { error: "Please choose a valid resume file.", fields: resumeResult.errors },
      { status: 400 },
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: currentApplication, error: lookupError } = await supabase
    .from("applications")
    .select("resume_path")
    .eq("user_id", user.id)
    .maybeSingle();

  if (lookupError) {
    console.error("Current resume lookup failed:", lookupError);
    return NextResponse.json(
      { error: "Couldn't load your profile." },
      { status: 500 },
    );
  }
  if (!currentApplication) {
    return NextResponse.json({ error: "Application not found." }, { status: 404 });
  }

  const extension = getResumeExtension(resumeResult.file);
  const newResumePath = `applications/${user.id}-${randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage
    .from("resumes")
    .upload(newResumePath, await resumeResult.file.arrayBuffer(), {
      contentType: RESUME_CONTENT_TYPES[extension],
      upsert: false,
    });

  if (uploadError) {
    console.error("Profile resume upload failed:", uploadError);
    return NextResponse.json(
      { error: "We couldn't upload your resume. Please try again." },
      { status: 500 },
    );
  }

  let applicationUpdate = supabase
    .from("applications")
    .update({ resume_path: newResumePath })
    .eq("user_id", user.id);
  applicationUpdate =
    currentApplication.resume_path === null
      ? applicationUpdate.is("resume_path", null)
      : applicationUpdate.eq("resume_path", currentApplication.resume_path);
  const { data: application, error: updateError } = await applicationUpdate
    .select("*")
    .maybeSingle();

  if (updateError || !application) {
    const { error: cleanupError } = await supabase.storage
      .from("resumes")
      .remove([newResumePath]);
    if (cleanupError) {
      console.error("Failed to clean up an unlinked resume:", cleanupError);
    }

    if (updateError) {
      console.error("Profile resume update failed:", updateError);
      return NextResponse.json(
        { error: "Couldn't save your resume." },
        { status: 500 },
      );
    }
    return NextResponse.json(
      {
        code: "resume_changed",
        error: "Your resume changed while this upload was processing. Please try again.",
      },
      { status: 409 },
    );
  }

  if (currentApplication.resume_path) {
    const { error: removeError } = await supabase.storage
      .from("resumes")
      .remove([currentApplication.resume_path]);
    if (removeError) {
      console.error("Previous profile resume cleanup failed:", removeError);
    }
  }

  revalidatePortalAccount(user.id);
  return NextResponse.json({
    account: applicationToAccount(application, user.email),
  });
}

export async function PATCH(request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "You must be signed in." }, { status: 401 });
  }

  if (request.headers.get("content-type")?.includes("multipart/form-data")) {
    let formData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: "Invalid multipart form data." },
        { status: 400 },
      );
    }
    return uploadResume(user, formData);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const updates = {};
  const errors = {};
  for (const [field, [column, maxLength, required]] of Object.entries(PROFILE_FIELDS)) {
    if (!(field in body)) continue;
    if (typeof body[field] !== "string") {
      errors[field] = "Must be text.";
      continue;
    }

    const value = body[field].trim();
    if (required && !value) {
      errors[field] = "This field is required.";
    } else if (value.length > maxLength) {
      errors[field] = `Must be ${maxLength} characters or fewer.`;
    } else {
      updates[column] = value || (BLANK_OK_COLUMNS.has(column) ? "" : null);
    }
  }

  const legacySchool = isLegacyBucket(updates.school) ? updates.school : null;
  if (legacySchool) {
    // Allow old profiles to keep their existing catch-all when editing other fields.
    const { data: current, error } = await getSupabaseAdmin()
      .from("applications")
      .select("school")
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) {
      console.error("Profile school lookup failed:", error);
      return NextResponse.json({ error: "Couldn't save your profile." }, { status: 500 });
    }
    if (!current) {
      return NextResponse.json({ error: "Application not found." }, { status: 404 });
    }
    if (current.school !== legacySchool) errors.school = SCHOOL_BUCKET_MESSAGE;
    delete updates.school;
  }

  if (Object.keys(errors).length > 0) {
    return NextResponse.json(
      { error: "Please fix the highlighted fields.", fields: errors },
      { status: 400 },
    );
  }
  const hasUpdates = Object.keys(updates).length > 0;
  if (!hasUpdates && !legacySchool) {
    return NextResponse.json({ error: "No profile changes submitted." }, { status: 400 });
  }

  const applications = getSupabaseAdmin().from("applications");
  const { data: application, error } = await (hasUpdates ? applications.update(updates) : applications)
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Profile update failed:", error);
    return NextResponse.json(
      { error: "Couldn't save your profile." },
      { status: 500 },
    );
  }
  if (!application) {
    return NextResponse.json({ error: "Application not found." }, { status: 404 });
  }

  revalidatePortalAccount(user.id);
  return NextResponse.json({
    account: applicationToAccount(application, user.email),
  });
}
