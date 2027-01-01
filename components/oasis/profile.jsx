"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import FieldRenderer, {
  ages,
  countries,
  formFields,
  majors,
  years,
} from "../field-renderer";
import { SchoolCombobox } from "../school-combobox";
import { getOasisProfileMissingFields } from "../../lib/oasis-profile";
import { useOasisParticipant } from "./participant";

const textFields = {
  preferredFirstName: {
    id: "oasis-first-name",
    label: "First name",
    autoComplete: "given-name",
    maxLength: 100,
  },
  lastName: {
    id: "oasis-last-name",
    label: "Last name",
    autoComplete: "family-name",
    maxLength: 100,
  },
  mobileNumber: {
    id: "oasis-mobile-number",
    label: "Mobile number",
    type: "tel",
    autoComplete: "tel",
    maxLength: 40,
  },
  emergencyContactName: {
    id: "oasis-emergency-contact-name",
    label: "Emergency contact name",
    maxLength: 150,
  },
  emergencyContactMobileNumber: {
    id: "oasis-emergency-contact-mobile-number",
    label: "Emergency contact mobile number",
    type: "tel",
    maxLength: 40,
  },
  foodAllergies: {
    id: "oasis-food-allergies",
    label: "Food allergies or restrictions (enter None if you have none)",
    maxLength: 500,
  },
};

const selectFields = {
  major: { id: "oasis-major", label: "College major", options: majors },
  year: { id: "oasis-year", label: "College year", options: years },
  age: { id: "oasis-age", label: "Age", options: ages },
  country: {
    id: "oasis-country",
    label: "Country of residence",
    options: countries,
  },
};

const profileGroups = [
  {
    title: "Personal details",
    fields: ["preferredFirstName", "lastName", "email", "mobileNumber"],
  },
  {
    title: "Emergency contact",
    fields: ["emergencyContactName", "emergencyContactMobileNumber"],
  },
  {
    title: "Education",
    fields: ["major", "year", "age", "country", "school"],
  },
  {
    title: "Additional information",
    fields: ["foodAllergies", "experience"],
  },
];

const resumeField = formFields.find((field) => field.name === "resume");

export default function OasisProfile() {
  const router = useRouter();
  const { participant, profile, setProfile, portalSettingsHref } =
    useOasisParticipant();
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const [resumeFeedback, setResumeFeedback] = useState(null);
  const [resumeSaving, setResumeSaving] = useState(false);
  const [hasResumeFile, setHasResumeFile] = useState(false);

  function updateField(event) {
    const { name, value } = event.currentTarget;
    setProfile((current) => ({ ...current, [name]: value }));
  }

  const updateSchool = useCallback((school) => {
    setProfile((current) =>
      current.school === school ? current : { ...current, school },
    );
  }, []);

  async function saveProfile(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setSaving(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/oasis/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const fields = Object.entries(data.fields ?? {}).map(
          ([field, message]) => `${field}: ${message}`,
        );
        throw new Error(
          fields.join(" ") || data.error || "Couldn't save your profile.",
        );
      }

      setProfile(data.profile);
      setFeedback("Profile changes saved.");
      router.refresh();
    } catch (error) {
      console.error("OASIS profile save failed:", error);
      setFeedback(
        error instanceof Error ? error.message : "Couldn't save your profile.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function uploadResume(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setResumeSaving(true);
    setResumeFeedback(null);

    try {
      const response = await fetch("/api/oasis/profile", {
        method: "PATCH",
        body: new FormData(form),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const fields = Object.entries(data.fields ?? {}).map(
          ([field, message]) => `${field}: ${message}`,
        );
        throw new Error(
          fields.join(" ") || data.error || "Couldn't upload your resume.",
        );
      }

      setProfile(data.profile);
      setHasResumeFile(false);
      form.reset();
      setResumeFeedback("Resume uploaded.");
      router.refresh();
    } catch (error) {
      console.error("OASIS resume upload failed:", error);
      setResumeFeedback(
        error instanceof Error ? error.message : "Couldn't upload your resume.",
      );
    } finally {
      setResumeSaving(false);
    }
  }

  const missingFields = profile ? getOasisProfileMissingFields(profile) : [];

  return (
    <section className="oasis-profile" aria-labelledby="oasis-profile-title">
      <h1 id="oasis-profile-title">Profile</h1>
      <p className="oasis-intro">
        Review and update the information associated with your participant
        profile.
      </p>

      {profile && (
        <aside
          className={`oasis-profile-warning ${
            missingFields.length === 0 ? "is-complete" : ""
          }`}
          aria-live="polite"
        >
          <strong>
            {missingFields.length === 0
              ? "Your profile is complete."
              : "Complete ALL profile information."}
          </strong>
          <p>
            You will not be allowed to compete until every profile field is
            completed, including your resume. If you have no food allergies or
            restrictions, enter "None".
          </p>
          {missingFields.length > 0 && (
            <>
              <p className="oasis-profile-missing-title">Still missing:</p>
              <ul>
                {missingFields.map((field) => (
                  <li key={field}>{field}</li>
                ))}
              </ul>
            </>
          )}
        </aside>
      )}

      {!profile ? (
        <p className="oasis-profile-feedback" role="status">
          Loading your profile...
        </p>
      ) : (
        <>
          <form className="oasis-profile-form" onSubmit={saveProfile}>
            {profileGroups.map((group) => (
              <section className="oasis-profile-section" key={group.title}>
                <div className="oasis-profile-section-heading">
                  <h2>{group.title}</h2>
                </div>
                <div className="oasis-profile-fields">
                  {group.fields.map((name) => {
                    if (name === "email") {
                      return (
                        <div className="oasis-profile-email" key={name}>
                          <div className="oasis-profile-field">
                            <span id="oasis-email-label">Email</span>
                            <input
                              id="oasis-email"
                              type="email"
                              autoComplete="email"
                              aria-labelledby="oasis-email-label"
                              value={participant.email ?? ""}
                              readOnly
                              tabIndex={-1}
                            />
                          </div>
                          <a
                            className="oasis-profile-email-link"
                            href={portalSettingsHref}
                          >
                            Change your email on the portal
                          </a>
                        </div>
                      );
                    }

                    if (textFields[name]) {
                      const field = textFields[name];
                      return (
                        <label
                          className="oasis-profile-field"
                          htmlFor={field.id}
                          key={name}
                        >
                          <span>{field.label}</span>
                          <input
                            id={field.id}
                            name={name}
                            type={field.type ?? "text"}
                            autoComplete={field.autoComplete}
                            maxLength={field.maxLength}
                            value={profile[name] ?? ""}
                            onChange={updateField}
                          />
                        </label>
                      );
                    }

                    if (selectFields[name]) {
                      const field = selectFields[name];
                      return (
                        <label
                          className="oasis-profile-field"
                          htmlFor={field.id}
                          key={name}
                        >
                          <span>{field.label}</span>
                          <select
                            id={field.id}
                            name={name}
                            value={profile[name] ?? ""}
                            onChange={updateField}
                          >
                            <option value="">Select an option</option>
                            {field.options.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                            {profile[name] &&
                              !field.options.some(
                                (option) => option.value === profile[name],
                              ) && (
                                <option value={profile[name]}>
                                  {profile[name]}
                                </option>
                              )}
                          </select>
                        </label>
                      );
                    }

                    if (name === "school") {
                      return (
                        <div className="oasis-profile-school" key={name}>
                          <SchoolCombobox
                            id="oasis-school"
                            name="school"
                            label="Institution"
                            required={false}
                            defaultValue={profile.school ?? ""}
                            onValueChange={updateSchool}
                            portal
                          />
                        </div>
                      );
                    }

                    return (
                      <label
                        className="oasis-profile-field"
                        htmlFor="oasis-experience"
                        key={name}
                      >
                        <span>Prior hackathon experience</span>
                        <select
                          id="oasis-experience"
                          name="experience"
                          value={profile.experience ?? ""}
                          onChange={updateField}
                        >
                          <option value="">Select an option</option>
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                        </select>
                      </label>
                    );
                  })}
                </div>
              </section>
            ))}

            {feedback && (
              <p
                className={`oasis-profile-feedback ${
                  feedback === "Profile changes saved."
                    ? "is-success"
                    : "is-error"
                }`}
                role={
                  feedback === "Profile changes saved." ? "status" : "alert"
                }
              >
                {feedback}
              </p>
            )}
            <button
              className="oasis-submit oasis-profile-submit"
              disabled={saving}
            >
              {saving ? "Saving..." : "Save profile"}
            </button>
          </form>

          <section className="oasis-profile-section oasis-profile-resume">
            <div className="oasis-profile-section-heading">
              <h2>Resume</h2>
              <p>
                Upload or replace your resume (PDF, DOC, or DOCX). To avoid
                upload issues, keep resumes at or below 3.25 MB.
              </p>
            </div>
            <form
              className="oasis-profile-resume-form"
              onChange={(event) =>
                setHasResumeFile(Boolean(event.target.files?.length))
              }
              onSubmit={uploadResume}
            >
              <FieldRenderer
                portal
                showLabel={false}
                showRequirement={false}
                showHelpText={false}
                field={{
                  ...resumeField,
                  id: "oasis-resume",
                  requirement: "optional",
                  existingFileName: profile.resume?.name,
                }}
              />
              {resumeFeedback && (
                <p
                  className={`oasis-profile-feedback ${
                    resumeFeedback === "Resume uploaded."
                      ? "is-success"
                      : "is-error"
                  }`}
                  role={
                    resumeFeedback === "Resume uploaded." ? "status" : "alert"
                  }
                >
                  {resumeFeedback}
                </p>
              )}
              <button
                className="oasis-submit oasis-profile-submit"
                disabled={resumeSaving || !hasResumeFile}
              >
                {resumeSaving ? "Uploading..." : "Upload resume"}
              </button>
            </form>
          </section>
        </>
      )}
    </section>
  );
}
