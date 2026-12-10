import { NextResponse } from "next/server";
import { getReviewableApplicants } from "../../../../lib/review-applications";
import { getVerifiedReviewer } from "../../../../lib/reviewer-auth";
import { getSupabaseAdmin } from "../../../../lib/supabase-server";

export const runtime = "nodejs";

const PAGE_SIZE = 1000;
const APPLICATION_COLUMNS = [
  "id",
  "user_id",
  "preferred_first_name",
  "last_name",
  "email",
  "major",
  "year",
  "age",
  "country",
  "school",
  "prior_hackathon_experience",
  "resume_path",
  "application_question_1",
  "application_question_2",
  "application_question_3",
  "application_question_4",
  "application_question_5",
  "application_question_6",
  "application_question_7",
  "application_question_8",
].join(",");

export async function GET(request) {
  const { response } = await getVerifiedReviewer(request);
  if (response) return response;

  const supabase = getSupabaseAdmin();
  const rows = [];

  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("applications")
      .select(APPLICATION_COLUMNS)
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      console.error("Review applications lookup failed:", error);
      return NextResponse.json(
        { error: "Couldn't load applications for review." },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }

    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE_SIZE) break;
  }

  return NextResponse.json(
    { applications: getReviewableApplicants(rows) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
