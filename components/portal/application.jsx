"use client";

import Link from "next/link";
import { useState } from "react";
import FieldRenderer from "../field-renderer";
import { usePortalAccount } from "./account";
import { APPLICATION_DEADLINE } from "../../lib/deadline";
import {
  APPLICATION_COMPLETION_PROFILE_FIELDS,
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
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [completionSaving, setCompletionSaving] = useState(false);
  const missingProfileFields = APPLICATION_COMPLETION_PROFILE_FIELDS.filter(
    (field) => !hasApplicationText(account[field.accountField]),
  );
  const busy = saving || completionSaving;

  function clearMessages() {
    setFeedback(null);
    setError(null);
  }

  // Saves first, so nothing typed is lost if a required field turns out to be
  // missing. The server decides whether the application can be submitted.
  async function submit(event) {
    event.preventDefault();
    if (busy || account.complete) return;
    const form = event.currentTarget;
    const waiverAccepted = form.elements.waiver.checked;
    if (!(await save(form))) return;
    if (!waiverAccepted) {
      setError("Your answers are saved. Accept the waiver to submit.");
      return;
    }
    await setCompletion(true);
  }

  async function saveDraft(event) {
    if (await save(event.currentTarget.form)) setFeedback("Draft saved.");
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
    clearMessages();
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
      return true;
    } catch (error) {
      setAccount(previousAccount);
      setError(error.message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function setCompletion(complete) {
    setCompletionSaving(true);
    clearMessages();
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
      setError(
        complete
          ? `Your answers are saved, but not submitted yet. ${error.message}`
          : error.message,
      );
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
        Changes are not saved automatically. Submit your application or save a
        draft before leaving this page.
      </p>
      <form
        className="portal-application-form"
        noValidate
        onChange={clearMessages}
        onSubmit={submit}
      >
        <fieldset
          className="portal-application-fields"
          disabled={busy || account.complete}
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
        <section
          className="portal-completion-card"
          aria-labelledby="completion-heading"
        >
          <h2 id="completion-heading">
            {account.complete ? "Application submitted" : "Submit"}
          </h2>
          <p role="status">
            {account.complete
              ? "Your application is submitted and ready for review. You can still edit it, but you'll need to submit it again when you're done."
              : "Submitting saves your answers and sends your application to reviewers. You can still edit it afterward."}
          </p>
          {!account.complete && missingProfileFields.length > 0 && (
            <p className="portal-completion-warning">
              Complete these required profile fields before submitting:{" "}
              {missingProfileFields.map((field) => field.label).join(", ")}.
              Save a draft here first, then{" "}
              <Link href="/portal/profile">update your profile</Link>.
            </p>
          )}
          {error && (
            <p className="portal-error" role="alert">
              {error}
            </p>
          )}
          {feedback && (
            <p className="portal-success" role="status">
              {feedback}
            </p>
          )}
          <div className="portal-application-actions">
            {account.complete ? (
              <button
                key="edit"
                className="portal-button"
                type="button"
                onClick={() => setCompletion(false)}
                disabled={busy}
              >
                {completionSaving ? "Opening..." : "Edit application"}
              </button>
            ) : (
              <>
                <button
                  key="submit"
                  className="portal-button"
                  type="submit"
                  disabled={busy}
                >
                  {completionSaving
                    ? "Submitting..."
                    : saving
                      ? "Saving..."
                      : "Submit application"}
                </button>
                <button
                  className="portal-button portal-button-quiet"
                  type="button"
                  onClick={saveDraft}
                  disabled={busy}
                >
                  Save draft
                </button>
              </>
            )}
          </div>
        </section>
      </form>
    </main>
  );
}
