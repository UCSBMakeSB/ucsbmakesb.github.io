const REQUIRED_QUESTION_FIELDS = [
  "application_question_1",
  "application_question_2",
  "application_question_3",
  "application_question_4",
];

const REVIEW_APPLICATION_FIELDS = [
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
  "application_question_1",
  "application_question_2",
  "application_question_3",
  "application_question_4",
  "application_question_5",
  "application_question_6",
  "application_question_7",
  "application_question_8",
];

function compareNames(left, right) {
  return String(left ?? "").localeCompare(String(right ?? ""), "en", {
    sensitivity: "base",
  });
}

export function isReviewableApplication(application) {
  return Boolean(
    application &&
      REQUIRED_QUESTION_FIELDS.every(
        (field) =>
          typeof application[field] === "string" &&
          application[field].trim().length > 0,
      ),
  );
}

export function applicantDisplayName(applicant) {
  return `${applicant.preferred_first_name} ${applicant.last_name}`.trim();
}

export function sortApplicantsByDisplayName(applicants) {
  return [...applicants].sort((left, right) =>
    compareNames(applicantDisplayName(left), applicantDisplayName(right)),
  );
}

export function getReviewableApplicants(applications) {
  return (applications ?? [])
    .filter(isReviewableApplication)
    .sort(
      (left, right) =>
        compareNames(left.last_name, right.last_name) ||
        compareNames(left.preferred_first_name, right.preferred_first_name) ||
        String(left.id ?? "").localeCompare(String(right.id ?? "")),
    )
    .map((application) => ({
      ...Object.fromEntries(
        REVIEW_APPLICATION_FIELDS.map((field) => [
          field,
          application[field] ?? null,
        ]),
      ),
      has_resume: Boolean(application.resume_path),
    }));
}
