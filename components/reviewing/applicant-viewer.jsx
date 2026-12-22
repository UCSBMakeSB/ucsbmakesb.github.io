import { applicationQuestions } from "../portal/application-data";
import { ages, countries, majors, years } from "../field-renderer";

function displayValue(value) {
  return value === null || value === undefined || value === ""
    ? "Not provided"
    : String(value);
}

function choiceLabel(options, value) {
  return options.find((option) => option.value === value)?.label ??
    displayValue(value);
}

function ReadOnlyField({ id, label, value, wide = false }) {
  return (
    <label
      className={`decisions-applicant-field${
        wide ? " decisions-applicant-field--wide" : ""
      }`}
      htmlFor={id}
    >
      <span>{label}</span>
      <input
        id={id}
        className="decisions-applicant-value"
        value={displayValue(value)}
        readOnly
      />
    </label>
  );
}

function priorExperienceLabel(value) {
  if (value === true || value === "yes") return "Yes";
  if (value === false || value === "no") return "No";
  return displayValue(value);
}

export default function ApplicantViewer({
  application,
  applicantNumber,
  totalApplicants,
  resume,
}) {
  return (
    <article className="decisions-application-view">
      <header className="decisions-applicant-heading">
        <span className="decisions-placeholder-rule" aria-hidden="true" />
        <p className="decisions-eyebrow">
          Applicant {applicantNumber} / {totalApplicants}
        </p>
        <h2>
          {application.preferred_first_name} {application.last_name}
        </h2>
      </header>

      <div className="decisions-applicant-fields">
        <ReadOnlyField
          id="review-preferred-first-name"
          label="Preferred first name"
          value={application.preferred_first_name}
        />
        <ReadOnlyField
          id="review-last-name"
          label="Last name"
          value={application.last_name}
        />
        <ReadOnlyField
          id="review-email"
          label="Email"
          value={application.email}
          wide
        />
        <ReadOnlyField
          id="review-major"
          label="College major"
          value={choiceLabel(majors, application.major)}
        />
        <ReadOnlyField
          id="review-year"
          label="College year"
          value={choiceLabel(years, application.year)}
        />
        <ReadOnlyField
          id="review-age"
          label="Age"
          value={choiceLabel(ages, application.age)}
        />
        <ReadOnlyField
          id="review-country"
          label="Country of Residence"
          value={choiceLabel(countries, application.country)}
        />
        <ReadOnlyField
          id="review-school"
          label="School"
          value={application.school}
          wide
        />
        <ReadOnlyField
          id="review-prior-hackathon-experience"
          label="Prior hackathon experience"
          value={priorExperienceLabel(
            application.prior_hackathon_experience,
          )}
          wide
        />
        <label
          className="decisions-applicant-field decisions-applicant-field--wide"
          htmlFor="review-resume"
        >
          <span>Resume</span>
          <div className="decisions-resume-entry">
            <input
              id="review-resume"
              className="decisions-applicant-value"
              value={
                resume.loading
                  ? "Preparing resume link…"
                  : application.has_resume
                    ? "Resume attached"
                    : "No resume submitted"
              }
              readOnly
            />
            {resume.url && (
              <a
                className="decisions-resume-link"
                href={resume.url}
                target="_blank"
                rel="noreferrer"
              >
                Open resume
              </a>
            )}
          </div>
          {resume.error && (
            <span className="decisions-resume-error" role="status">
              {resume.error}
            </span>
          )}
        </label>
      </div>

      <section
        className="decisions-applicant-questions"
        aria-labelledby="review-application-questions"
      >
        <h3 id="review-application-questions">Application questions</h3>
        <div className="decisions-application-question-list">
          {applicationQuestions.map((question, index) => {
            const field = `application_question_${index + 1}`;
            const id = `review-${field}`;

            return (
              <label className="decisions-applicant-field" htmlFor={id} key={id}>
                <span>{question.label}</span>
                <textarea
                  id={id}
                  className="decisions-applicant-value decisions-applicant-answer"
                  value={displayValue(application[field])}
                  readOnly
                  rows={question.rows}
                />
              </label>
            );
          })}
        </div>
      </section>
    </article>
  );
}
