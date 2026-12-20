export const APPLICATION_COMPLETION_QUESTION_FIELDS = [
  "application_question_1",
  "application_question_2",
  "application_question_3",
  "application_question_4",
];

export const APPLICATION_COMPLETION_PROFILE_FIELDS = [
  {
    column: "preferred_first_name",
    accountField: "firstName",
    label: "preferred first name",
  },
  { column: "last_name", accountField: "lastName", label: "last name" },
  { column: "major", accountField: "major", label: "college major" },
  { column: "year", accountField: "year", label: "college year" },
  {
    column: "country",
    accountField: "country",
    label: "country of residence",
  },
  { column: "school", accountField: "school", label: "institution" },
];

export function hasApplicationText(value) {
  return typeof value === "string" && value.trim().length > 0;
}
