import { NextResponse } from "next/server";
import { isReviewableApplication } from "../../../../../../lib/review-applications";
import { getVerifiedReviewer } from "../../../../../../lib/reviewer-auth";
import { getSupabaseAdmin } from "../../../../../../lib/supabase-server";

export const runtime = "nodejs";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request, { params }) {
  const { response } = await getVerifiedReviewer(request);
  if (response) return response;

  const { applicationId } = await params;
  if (!UUID_PATTERN.test(applicationId)) {
    return NextResponse.json(
      { error: "Invalid application ID." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: application, error: applicationError } = await supabase
    .from("applications")
    .select(
      "id,resume_path,application_question_1,application_question_2,application_question_3,application_question_4",
    )
    .eq("id", applicationId)
    .maybeSingle();

  if (applicationError) {
    console.error("Review resume application lookup failed:", applicationError);
    return NextResponse.json(
      { error: "Couldn't load the resume." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!isReviewableApplication(application)) {
    return NextResponse.json(
      { error: "Application not found." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!application.resume_path) {
    return NextResponse.json(
      { resumeUrl: null },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const { data, error } = await supabase.storage
    .from("resumes")
    .createSignedUrl(application.resume_path, 10 * 60);

  if (error) {
    console.error("Review resume signing failed:", error);
    return NextResponse.json(
      { error: "Couldn't prepare the resume link." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    { resumeUrl: data.signedUrl },
    { headers: { "Cache-Control": "no-store" } },
  );
}
