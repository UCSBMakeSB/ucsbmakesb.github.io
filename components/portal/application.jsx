"use client";

import Link from "next/link";
import { useState } from "react";
import FieldRenderer from "../field-renderer";
import { usePortalAccount } from "./account";
import { APPLICATION_DEADLINE } from "../../lib/deadline";
import {
  APPLICATION_COMPLETION_PROFILE_FIELDS,
  APPLICATION_COMPLETION_QUESTION_FIELDS,
  hasApplicationText,
} from "../../lib/application-completion";
import {
  applicationGroups,
  applicationQuestions,
  applicationSupplements,
} from "./application-data";

export default function Application() {
  const { account, setAccount } = usePortalAccount();
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const [completionSaving, setCompletionSaving] = useState(false);
  const [completionFeedback, setCompletionFeedback] = useState("");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const requiredAnswersComplete = APPLICATION_COMPLETION_QUESTION_FIELDS.map(
    (field) => field.replace(/^application_question_/, "applicationQuestion"),
  ).every((field) => hasApplicationText(account[field]));
  const missingProfileFields = APPLICATION_COMPLETION_PROFILE_FIELDS.filter(
    (field) => !hasApplicationText(account[field.accountField]),
  );
  const applicationReceived =
    !saving &&
    !hasUnsavedChanges &&
    (!feedback || feedback === "Application changes saved.") &&
    account.waiver &&
    account.resume?.name &&
    applicationQuestions.every(
      (question) =>
        question.requirement !== "required" || account[question.name]?.trim(),
    );

  async function submit(event) {
    event.preventDefault();
    if (account.complete) return;
    const formData = new FormData(event.currentTarget);
    const submission = new FormData();
    for (const question of applicationQuestions) {
      submission.set(
        question.name.replace(
          /^applicationQuestion(\d+)$/,
          "application_question_$1",
        ),
        formData.get(question.name) ?? "",
      );
    }
    const waiver = formData.get("waiver");
    if (waiver !== null) submission.set("waiver", waiver);
    const resume = formData.get("resume");
    if (resume) submission.set("resume", resume);

    setSaving(true);
    setHasUnsavedChanges(false);
    setFeedback(null);
    const previousAccount = account;
    const nextAccount = { ...account };
    for (const question of applicationQuestions) {
      nextAccount[question.name] = formData.get(question.name) ?? "";
    }
    if (waiver !== null) nextAccount.waiver = waiver === "on";
    if (resume instanceof File && resume.name) {
      nextAccount.resume = { name: resume.name };
    }
    setAccount(nextAccount);
    try {
      const response = await fetch("/api/application", {
        method: "PATCH",
        body: submission,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const fields = Object.entries(data.fields ?? {}).map(
          ([field, message]) => `${field.replaceAll("_", " ")}: ${message}`,
        );
        throw new Error(
          fields.join(" ") || data.error || "Couldn't save your application.",
        );
      }
      setAccount((current) => ({
        ...data.account,
        applicationReviewed: current.applicationReviewed,
      }));
      setFeedback("Application changes saved.");
    } catch (error) {
      setAccount(previousAccount);
      setFeedback(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleCompletion(complete) {
    setCompletionSaving(true);
    setCompletionFeedback("");
    const formData = new FormData();
    formData.set("complete", String(complete));

    try {
      const response = await fetch("/api/application", {
        method: "PATCH",
        body: formData,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          data.error || "Couldn't update your application status.",
        );
      }
      setAccount((current) => ({
        ...data.account,
        applicationReviewed: current.applicationReviewed,
      }));
    } catch (error) {
      setCompletionFeedback(error.message);
    } finally {
      setCompletionSaving(false);
    }
  }

  if (account.applicationReviewed) {
    return (
      <main id="account-main" className="portal-main portal-application">
        <h1>Application</h1>
        <p className="portal-intro" role="status">
          Your application has already been reviewed; check your{" "}
          <Link href="/portal/decision">decision</Link>.
        </p>
      </main>
    );
  }

  return (
    <main id="account-main" className="portal-main portal-application">
      <h1>Application</h1>
      <p className="portal-intro">
        Complete your application for MakeSB 2027. Applications are accepted
        until {APPLICATION_DEADLINE}. For your application to be considered,
        all required fields must be completed. We recommend that you also save
        these responses in another place for safe keeping.
        <br />
        <br />
        Changes are not saved automatically. Save your changes before leaving
        this page.
      </p>
      <form
        className="portal-application-form"
        onChange={() => setHasUnsavedChanges(true)}
        onSubmit={submit}
      >
        <fieldset
          className="portal-application-fields"
          disabled={saving || account.complete}
        >
          {applicationGroups.map((group) => (
            <section className="portal-form-section" key={group.title}>
              <div className="portal-card-heading">
                <h2>{group.title}</h2>
                <p>{group.description}</p>
              </div>
              <div className="portal-form-section-fields">
                {group.questions.map((field) => (
                  <FieldRenderer
                    key={field.id}
                    portal
                    field={{ ...field, defaultValue: account[field.name] }}
                  />
                ))}
              </div>
            </section>
          ))}
          <section className="portal-form-section">
            <div className="portal-card-heading">
              <h2>{applicationSupplements.title}</h2>
              <p>{applicationSupplements.description}</p>
            </div>
            <div className="portal-form-section-fields">
              {applicationSupplements.fields.map((field) => (
                <FieldRenderer
                  key={field.name}
                  portal
                  field={{
                    ...field,
                    defaultValue:
                      field.name === "waiver" ? account.waiver : undefined,
                    existingFileName:
                      field.name === "resume" ? account.resume?.name : undefined,
                  }}
                />
              ))}
            </div>
          </section>
        </fieldset>
        {feedback && !applicationReceived && (
          <p
            className={
              feedback === "Application changes saved."
                ? "portal-success"
                : "portal-error"
            }
            role={
              feedback === "Application changes saved." ? "status" : "alert"
            }
          >
            {feedback}
          </p>
        )}
        <div className="portal-application-actions">
          <button
            className="portal-button"
            type="submit"
            disabled={saving || account.complete}
          >
            {saving ? "Saving..." : "Save"}
          </button>
          <div className="portal-application-status" role="status">
            {applicationReceived && (
              <>
                <span aria-hidden="true">✓</span>{" "}
                {account.complete
                  ? "Application marked complete and ready for review."
                  : "Changes saved. Mark your application as complete to be reviewed."}
              </>
            )}
          </div>
        </div>
        <section
          className="portal-completion-card"
          aria-labelledby="completion-heading"
        >
          <h2 id="completion-heading">Mark as Complete</h2>
          <p>
            {account.complete
              ? "Your application is marked complete and ready for review. Mark it incomplete if you need to make changes."
              : "Marking your application complete lets reviewers begin reviewing it. You can mark it incomplete later to make changes."}
          </p>
          {!account.complete && !requiredAnswersComplete && (
            <p className="portal-completion-warning" role="alert">
              Answer and save application questions 1–4 before marking your
              application complete.
            </p>
          )}
          {!account.complete && missingProfileFields.length > 0 && (
            <p className="portal-completion-warning" role="alert">
              Complete these required profile fields before continuing:{" "}
              {missingProfileFields.map((field) => field.label).join(", ")}.{" "}
              <Link href="/portal/profile">Update your profile</Link>.
            </p>
          )}
          {!account.complete && hasUnsavedChanges && (
            <p className="portal-completion-warning" role="alert">
              Save your application changes before marking it complete.
            </p>
          )}
          {completionFeedback && (
            <p className="portal-error" role="alert">
              {completionFeedback}
            </p>
          )}
          <button
            className="portal-button portal-completion-button"
            type="button"
            onClick={() => toggleCompletion(!account.complete)}
            disabled={
              completionSaving ||
              saving ||
              (!account.complete &&
                (hasUnsavedChanges ||
                  !requiredAnswersComplete ||
                  missingProfileFields.length > 0))
            }
          >
            {completionSaving
              ? "Updating..."
              : account.complete
                ? "Mark as incomplete"
                : "Mark as complete"}
          </button>
        </section>
      </form>
    </main>
  );
}
