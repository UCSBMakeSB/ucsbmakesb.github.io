"use client";

import Link from "next/link";
import { useState } from "react";
import FieldRenderer from "../field-renderer";
import {
  ApplicationMissingNotice,
  APPLICATION_MISSING_MESSAGE,
  isMissingPortalApplication,
  usePortalAccount,
} from "./account";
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

const requiredQuestionNames = APPLICATION_COMPLETION_QUESTION_FIELDS.map(
  (field) => field.replace(/^application_question_/, "applicationQuestion"),
);

export default function Application() {
  const { account, setAccount, setApplicationMissing } = usePortalAccount();
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const [completionSaving, setCompletionSaving] = useState(false);
  const [completionFeedback, setCompletionFeedback] = useState("");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  // Counts what is typed, saved or not.
  const [answeredCount, setAnsweredCount] = useState(
    () =>
      requiredQuestionNames.filter((name) => hasApplicationText(account[name]))
        .length,
  );
  const requiredAnswersComplete =
    answeredCount === requiredQuestionNames.length;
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

  function handleChange(event) {
    const formData = new FormData(event.currentTarget);
    setAnsweredCount(
      requiredQuestionNames.filter((name) =>
        hasApplicationText(formData.get(name)),
      ).length,
    );
    setHasUnsavedChanges(true);
    setFeedback(null);
  }

  function submit(event) {
    event.preventDefault();
    if (account.complete) return;
    save(event.currentTarget);
  }

  async function markComplete(form) {
    if (hasUnsavedChanges) {
      if (!form.reportValidity() || !(await save(form))) return;
    }
    await toggleCompletion(true);
  }

  async function save(form) {
    const formData = new FormData(form);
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

    setSaving(true);
    setHasUnsavedChanges(false);
    setFeedback(null);
    const previousAccount = account;
    const nextAccount = { ...account };
    for (const question of applicationQuestions) {
      nextAccount[question.name] = formData.get(question.name) ?? "";
    }
    if (waiver !== null) nextAccount.waiver = waiver === "on";
    setAccount(nextAccount);
    try {
      const response = await fetch("/api/application", {
        method: "PATCH",
        body: submission,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (isMissingPortalApplication(response, data)) {
          setApplicationMissing(true);
          throw new Error(APPLICATION_MISSING_MESSAGE);
        }
        const fields = Object.entries(data.fields ?? {}).map(
          ([field, message]) => `${field.replaceAll("_", " ")}: ${message}`,
        );
        throw new Error(
          fields.join(" ") || data.error || "Couldn't save your application.",
        );
      }
      setApplicationMissing(false);
      setAccount((current) => ({
        ...data.account,
        applicationReviewed: current.applicationReviewed,
      }));
      setFeedback("Application changes saved.");
      return true;
    } catch (error) {
      setAccount(previousAccount);
      setHasUnsavedChanges(true);
      setFeedback(error.message);
      return false;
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
        if (isMissingPortalApplication(response, data)) {
          setApplicationMissing(true);
          throw new Error(APPLICATION_MISSING_MESSAGE);
        }
        throw new Error(
          data.error || "Couldn't update your application status.",
        );
      }
      setApplicationMissing(false);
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
        until {APPLICATION_DEADLINE}. For your application to be considered, all
        required fields must be completed. We recommend that you also save these
        responses in another place for safe keeping.
        <br />
        <br />
        Upload or replace your resume from your{" "}
        <Link href="/portal/profile">Profile</Link>.
        <br />
        <br />
        You don&apos;t have to finish in one sitting. Save what you have, even
        with questions unanswered, and come back later. Changes are not saved
        automatically.
      </p>
      <form
        className="portal-application-form"
        onChange={handleChange}
        onSubmit={submit}
      >
        <fieldset
          className="portal-application-fields"
          disabled={saving || completionSaving || account.complete}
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
            {feedback === APPLICATION_MISSING_MESSAGE ? (
              <ApplicationMissingNotice />
            ) : (
              feedback
            )}
          </p>
        )}
        <div className="portal-application-actions">
          <button
            className="portal-button"
            type="submit"
            disabled={saving || completionSaving || account.complete}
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
          <h2 id="completion-heading">Completion (Submission)</h2>
          <p>
            {account.complete
              ? "Your application is marked complete and ready for review. Mark it incomplete if you need to make changes."
              : "Marking your application as complete lets reviewers begin reviewing it. You can mark it incomplete later to make changes."}
          </p>
          {!account.complete && (
            <p role="status">
              <strong>
                {answeredCount} of {requiredQuestionNames.length} required
                questions answered.
              </strong>{" "}
              {requiredAnswersComplete
                ? "Last step: mark your application as complete."
                : "Answer the rest to finish, or save now and come back later."}
            </p>
          )}
          {!account.complete && missingProfileFields.length > 0 && (
            <p className="portal-completion-warning" role="alert">
              Complete these required profile fields before continuing:{" "}
              {missingProfileFields.map((field) => field.label).join(", ")}.{" "}
              <Link href="/portal/profile">Update your profile</Link>.
            </p>
          )}
          {completionFeedback && (
            <p className="portal-error" role="alert">
              {completionFeedback === APPLICATION_MISSING_MESSAGE ? (
                <ApplicationMissingNotice />
              ) : (
                completionFeedback
              )}
            </p>
          )}
          <button
            className="portal-button portal-completion-button"
            type="button"
            onClick={(event) =>
              account.complete
                ? toggleCompletion(false)
                : markComplete(event.currentTarget.form)
            }
            disabled={
              completionSaving ||
              saving ||
              (!account.complete &&
                (!requiredAnswersComplete ||
                  missingProfileFields.length > 0))
            }
          >
            {completionSaving
              ? "Updating..."
              : account.complete
                ? "Mark as incomplete"
                : hasUnsavedChanges
                  ? "Save and mark as complete"
                  : "Mark as complete"}
          </button>
        </section>
      </form>
    </main>
  );
}
