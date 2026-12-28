import { NextResponse } from "next/server";
import { getSupabaseAdmin, getSupabaseServer } from "../../../lib/supabase-server";
import { revalidatePortalAccount } from "../../../lib/portal-data";
import {
  APPLICATION_COMPLETION_PROFILE_FIELDS,
  APPLICATION_COMPLETION_QUESTION_FIELDS,
  hasApplicationText,
} from "../../../lib/application-completion";

export const runtime = "nodejs";

const QUESTION_FIELDS = [
  ...APPLICATION_COMPLETION_QUESTION_FIELDS,
  "application_question_5",
  "application_question_6",
  "application_question_7",
  "application_question_8",
];

const MAX_QUESTION_LENGTH = 10000;

function applicationLockedResponse() {
  return NextResponse.json(
    {
      code: "application_marked_complete",
      error:
        "Mark your application incomplete before making changes, then mark it complete again when it is ready for review.",
    },
    { status: 409 },
  );
}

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
    waiver: application.waiver_accepted,
    experience: application.prior_hackathon_experience ? "yes" : "no",
    resume: application.resume_path
      ? { name: application.resume_path.split("/").pop() }
      : null,
    ...Object.fromEntries(
      QUESTION_FIELDS.map((field, index) => [
        `applicationQuestion${index + 1}`,
        application[field] ?? "",
      ]),
    ),
  };
}

async function updateApplicationCompletion(user, complete) {
  const supabase = getSupabaseAdmin();
  const requiredFields = [
    "complete",
    ...APPLICATION_COMPLETION_QUESTION_FIELDS,
    ...APPLICATION_COMPLETION_PROFILE_FIELDS.map((field) => field.column),
  ].join(", ");
  const { data: currentApplication, error: lookupError } = await supabase
    .from("applications")
    .select(requiredFields)
    .eq("user_id", user.id)
    .maybeSingle();

  if (lookupError) {
    console.error("Application completion lookup failed:", lookupError);
    return NextResponse.json(
      { error: "Couldn't validate your application." },
      { status: 500 },
    );
  }
  if (!currentApplication) {
    return NextResponse.json(
      { error: "Application not found." },
      { status: 404 },
    );
  }

  if (complete) {
    const missingQuestions = APPLICATION_COMPLETION_QUESTION_FIELDS.filter(
      (field) => !hasApplicationText(currentApplication[field]),
    );
    if (missingQuestions.length > 0) {
      return NextResponse.json(
        {
          code: "application_incomplete",
          error:
            "Answer required application questions 1–4 before marking your application complete.",
        },
        { status: 400 },
      );
    }

    const missingProfileFields = APPLICATION_COMPLETION_PROFILE_FIELDS.filter(
      (field) => !hasApplicationText(currentApplication[field.column]),
    );
    if (missingProfileFields.length > 0) {
      return NextResponse.json(
        {
          code: "profile_incomplete",
          error:
            "Complete the required fields in your profile before marking your application complete.",
          missingFields: missingProfileFields.map((field) => field.label),
        },
        { status: 400 },
      );
    }
  }

  let update = supabase
    .from("applications")
    .update({ complete })
    .eq("user_id", user.id);
  if (complete) {
    // A save in another tab may have cleared an answer since the check above.
    for (const field of APPLICATION_COMPLETION_QUESTION_FIELDS) {
      update = update.not(field, "is", null);
    }
  }
  const { data: application, error } = await update.select("*").maybeSingle();

  if (error) {
    console.error("Application completion update failed:", error);
    return NextResponse.json(
      { error: "Couldn't update your application status." },
      { status: 500 },
    );
  }
  if (!application) {
    return NextResponse.json(
      { error: "Your application changed. Refresh the page and try again." },
      { status: 409 },
    );
  }

  revalidatePortalAccount(user.id);
  return NextResponse.json({
    account: applicationToAccount(application, user.email),
  });
}

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "You must be signed in." }, { status: 401 });
  }

  const { data: application, error } = await getSupabaseAdmin()
    .from("applications")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Application lookup failed:", error);
    return NextResponse.json(
      { error: "Couldn't load your application." },
      { status: 500 },
    );
  }
  if (!application) {
    return NextResponse.json({ error: "Application not found." }, { status: 404 });
  }

  revalidatePortalAccount(user.id);
  return NextResponse.json({ account: applicationToAccount(application, user.email) });
}

export async function PATCH(request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "You must be signed in." }, { status: 401 });
  }

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid multipart form data." }, { status: 400 });
  }

  if (formData.has("complete")) {
    const completionEntries = Array.from(formData.entries());
    if (
      completionEntries.length !== 1 ||
      completionEntries[0][0] !== "complete" ||
      !["true", "false"].includes(completionEntries[0][1])
    ) {
      return NextResponse.json(
        { error: "Invalid application completion request." },
        { status: 400 },
      );
    }
    return updateApplicationCompletion(user, completionEntries[0][1] === "true");
  }
  if (formData.has("resume")) {
    return NextResponse.json(
      { error: "Upload or replace your resume from your profile page." },
      { status: 400 },
    );
  }

  const updates = {};
  const errors = {};
  for (const field of QUESTION_FIELDS) {
    if (!formData.has(field)) continue;
    const value = formData.get(field);
    if (typeof value !== "string") {
      errors[field] = "Must be text.";
      continue;
    }

    // Blank answers are fine in a saved draft. The required questions are
    // enforced when the application is marked complete.
    const text = value.trim();
    if (text.length > MAX_QUESTION_LENGTH) {
      errors[field] = `Must be ${MAX_QUESTION_LENGTH} characters or fewer.`;
    } else {
      updates[field] = text || null;
    }
  }

  if (formData.has("waiver")) {
    if (formData.get("waiver") !== "on") {
      errors.waiver = "You must accept the waiver.";
    } else {
      updates.waiver_accepted = true;
    }
  }

  const supabase = getSupabaseAdmin();
  const { data: currentApplication, error: currentError } = await supabase
    .from("applications")
    .select("complete")
    .eq("user_id", user.id)
    .maybeSingle();

  if (currentError) {
    console.error("Current application lookup failed:", currentError);
    return NextResponse.json(
      { error: "Couldn't load your application." },
      { status: 500 },
    );
  }
  if (!currentApplication) {
    return NextResponse.json({ error: "Application not found." }, { status: 404 });
  }
  if (currentApplication.complete) {
    return applicationLockedResponse();
  }

  if (Object.keys(errors).length > 0) {
    return NextResponse.json(
      { error: "Please fix the highlighted fields.", fields: errors },
      { status: 400 },
    );
  }
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No application changes submitted." }, { status: 400 });
  }

  const { data: application, error } = await supabase
    .from("applications")
    .update(updates)
    .eq("user_id", user.id)
    .eq("complete", false)
    .select("*")
    .maybeSingle();

  if (error) {
    console.error("Application update failed:", error);
    return NextResponse.json(
      { error: "Couldn't save your application." },
      { status: 500 },
    );
  }
  // Marked complete in another tab since the check above.
  if (!application) return applicationLockedResponse();

  revalidatePortalAccount(user.id);
  return NextResponse.json({ account: applicationToAccount(application, user.email) });
}
