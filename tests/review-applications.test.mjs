import assert from "node:assert/strict";
import test from "node:test";
import {
  getReviewableApplicants,
  sortApplicantsByDisplayName,
} from "../lib/review-applications.js";

function application(id, firstName, lastName, answers = {}) {
  return {
    id,
    preferred_first_name: firstName,
    last_name: lastName,
    application_question_1: "Answer 1",
    application_question_2: "Answer 2",
    application_question_3: "Answer 3",
    application_question_4: "Answer 4",
    ...answers,
  };
}

test("review applicants require a non-whitespace answer to the first question", () => {
  const applications = [
    application("complete", "Alex", "Able", {
      resume_path: "private/alex-resume.pdf",
      application_question_3: null,
    }),
    application("missing", "Bea", "Baker", {
      application_question_1: null,
    }),
    application("blank", "Cam", "Carter", {
      application_question_1: " \t ",
    }),
  ];

  assert.deepEqual(getReviewableApplicants(applications), [
    {
      id: "complete",
      user_id: null,
      preferred_first_name: "Alex",
      last_name: "Able",
      email: null,
      major: null,
      year: null,
      age: null,
      country: null,
      school: null,
      prior_hackathon_experience: null,
      application_question_1: "Answer 1",
      application_question_2: "Answer 2",
      application_question_3: null,
      application_question_4: "Answer 4",
      application_question_5: null,
      application_question_6: null,
      application_question_7: null,
      application_question_8: null,
      has_resume: true,
    },
  ]);
});

test("review applicants are sorted by last name, then preferred first name", () => {
  const applications = [
    application("z", "Zoe", "smith"),
    application("b", "Bea", "Smith"),
    application("a", "Alex", "Adams"),
  ];

  assert.deepEqual(
    getReviewableApplicants(applications).map(({ id }) => id),
    ["a", "b", "z"],
  );
});

test("search options sort alphabetically by preferred first and last name", () => {
  const applications = [
    application("two", "Zoe", "Able"),
    application("three", "Alex", "Baker"),
    application("one", "Alex", "Able"),
  ];

  assert.deepEqual(
    sortApplicantsByDisplayName(applications).map(({ id }) => id),
    ["one", "three", "two"],
  );
});
