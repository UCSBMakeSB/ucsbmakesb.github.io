"use client";


import { useState } from "react";
import FieldRenderer, { formFields } from "../field-renderer";
import {
  ApplicationMissingNotice,
  APPLICATION_MISSING_MESSAGE,
  isMissingPortalApplication,
  usePortalAccount,
} from "./account";

const profileGroups = [
  {
    title: "Personal Details",
    description: "How we will contact you about MakeSB.",
    names: ["preferredFirstName", "lastName", "mobileNumber"],
  },
  {
    title: "Emergency Info",
    description: "Someone we can contact in an emergency.",
    names: ["emergencyContactName", "emergencyContactMobileNumber"],
  },
  {
    title: "Demographics",
    description: "Information about your background and education.",
    names: ["major", "year", "age", "country", "school"],
  },
  {
    title: "Food Details",
    description: "Tell us about any food allergies or restrictions.",
    names: ["food-allergies"],
  },
];

export default function Profile() {
  const { account, setAccount, setApplicationMissing } = usePortalAccount();
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const [resumeFeedback, setResumeFeedback] = useState(null);
  const [resumeSaving, setResumeSaving] = useState(false);
  const [hasResumeFile, setHasResumeFile] = useState(false);
  const resumeField = formFields.find((field) => field.name === "resume");

  function getDefaultValue(field) {
    if (field.name === "preferredFirstName") return account.firstName;
    if (field.name === "lastName") return account.lastName;
    return account[field.name];
  }

  async function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));

    setSaving(true);
    setFeedback(null);
    const previousAccount = account;
    const nextAccount = {
      ...account,
      firstName: values.preferredFirstName,
      lastName: values.lastName,
      mobileNumber: values.mobileNumber,
      emergencyContactName: values.emergencyContactName,
      emergencyContactMobileNumber: values.emergencyContactMobileNumber,
      major: values.major,
      year: values.year,
      age: values.age,
      country: values.country,
      school: values.school,
      "food-allergies": values["food-allergies"],
    };
    setAccount(nextAccount);
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (isMissingPortalApplication(response, data)) {
          setApplicationMissing(true);
          throw new Error(APPLICATION_MISSING_MESSAGE);
        }
        const fields = Object.entries(data.fields ?? {}).map(
          ([field, message]) => `${field}: ${message}`,
        );
        throw new Error(fields.join(" ") || data.error || "Couldn't save your changes.");
      }
      setApplicationMissing(false);
      setAccount((previous) => ({ ...previous, ...data.account }));
      setFeedback("Profile changes saved.");
    } catch (error) {
      setAccount(previousAccount);
      setFeedback(error.message);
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
      const response = await fetch("/api/profile", {
        method: "PATCH",
        body: new FormData(form),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (isMissingPortalApplication(response, data)) {
          setApplicationMissing(true);
          throw new Error(APPLICATION_MISSING_MESSAGE);
        }
        const fields = Object.entries(data.fields ?? {}).map(
          ([field, message]) => `${field}: ${message}`,
        );
        throw new Error(
          fields.join(" ") || data.error || "Couldn't upload your resume.",
        );
      }

      setApplicationMissing(false);
      setAccount((current) => ({ ...current, ...data.account }));
      setHasResumeFile(false);
      form.reset();
      setResumeFeedback("Resume uploaded.");
    } catch (error) {
      setResumeFeedback(error.message);
    } finally {
      setResumeSaving(false);
    }
  }

  return (
    <main id="account-main" className="portal-main portal-profile">
      <h1>Profile</h1>
      <p className="portal-intro">
        View and update the information on your applicant profile.
      </p>
      <form className="portal-profile-form" onSubmit={submit}>
        {profileGroups.map((group) => (
            <section className="portal-form-section" key={group.title}>
              <div className="portal-card-heading">
                <h2>{group.title}</h2>
                <p>{group.description}</p>
              </div>
              <div className="portal-form-section-fields">
                {group.names.map((name) => {
                  const field = formFields.find(
                    (candidate) => candidate.name === name,
                  );
                  return (
                    <FieldRenderer
                      key={field.id}
                      portal
                      field={{
                        ...field,
                        defaultValue: getDefaultValue(field),
                      }}
                    />
                  );
                })}
              </div>
            </section>
        ))}
        {feedback && (
          <p
            className={
              feedback === "Profile changes saved."
                ? "portal-success"
                : "portal-error"
            }
            role={feedback === "Profile changes saved." ? "status" : "alert"}
          >
            {feedback === APPLICATION_MISSING_MESSAGE ? (
              <ApplicationMissingNotice />
            ) : (
              feedback
            )}
          </p>
        )}
        <button className="portal-button" type="submit" disabled={saving}>
          {saving ? "Saving..." : "Save changes"}
        </button>
      </form>
      <section className="portal-form-section">
        <div className="portal-card-heading">
          <h2>Resume</h2>
          <p>Upload or replace your resume. PDF, DOC, or DOCX, up to 4 MB.</p>
        </div>
        <form
          className="portal-profile-form portal-resume-form"
          onChange={(event) =>
            setHasResumeFile(Boolean(event.target.files?.length))
          }
          onSubmit={uploadResume}
        >
          <FieldRenderer
            portal
            field={{
              ...resumeField,
              label: "Upload or replace your resume",
              requirement: "optional",
              existingFileName: account.resume?.name,
            }}
          />
          {resumeFeedback && (
            <p
              className={
                resumeFeedback === "Resume uploaded."
                  ? "portal-success"
                  : "portal-error"
              }
              role={
                resumeFeedback === "Resume uploaded." ? "status" : "alert"
              }
            >
              {resumeFeedback === APPLICATION_MISSING_MESSAGE ? (
                <ApplicationMissingNotice />
              ) : (
                resumeFeedback
              )}
            </p>
          )}
          <button
            className="portal-button"
            type="submit"
            disabled={resumeSaving || !hasResumeFile}
          >
            {resumeSaving ? "Uploading..." : "Upload resume"}
          </button>
        </form>
      </section>
    </main>
  );
}
