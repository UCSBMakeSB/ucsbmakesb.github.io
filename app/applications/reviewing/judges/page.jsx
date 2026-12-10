"use client";

import { useEffect, useRef, useState } from "react";
import ApplicantViewer from "../../../../components/reviewing/applicant-viewer";
import ApplicantPicker from "../../../../components/reviewing/applicant-picker";
import ReviewerLogin from "../../../../components/reviewing/reviewer-login";

function decisionDraftFor(application, savedDecision = null) {
  return {
    application_id: application.id,
    user_id: application.user_id ?? null,
    first_name: application.preferred_first_name,
    last_name: application.last_name,
    email: application.email,
    complete: savedDecision?.complete ?? true,
    reviewed: savedDecision?.reviewed ?? false,
    reviewer_id: savedDecision?.reviewer_id ?? null,
    reviewer_name: savedDecision?.reviewer_name ?? null,
    reviewed_at: savedDecision?.reviewed_at ?? null,
    accepted: savedDecision?.accepted ?? null,
    reviewer_comments: savedDecision?.reviewer_comments ?? "",
  };
}

function formatReviewedAt(value) {
  if (!value) return "an unknown time";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "an unknown time";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function JudgesReviewPage() {
  const [verifiedSession, setVerifiedSession] = useState(null);

  if (!verifiedSession) {
    return <ReviewerLogin onVerified={setVerifiedSession} />;
  }

  return (
    <ReviewDesk
      accessToken={verifiedSession.accessToken}
      reviewer={verifiedSession.reviewer}
      onSignOut={() => setVerifiedSession(null)}
    />
  );
}

function ReviewDesk({ accessToken, reviewer, onSignOut }) {
  const [applications, setApplications] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [loadingApplications, setLoadingApplications] = useState(true);
  const [applicationsError, setApplicationsError] = useState("");
  const [decisionStates, setDecisionStates] = useState({});
  const [resumeState, setResumeState] = useState({
    applicationId: "",
    url: null,
    loading: false,
    error: "",
  });
  const requestedDecisionIds = useRef(new Set());

  const selectedIndex = applications.findIndex(
    (application) => application.id === selectedId,
  );
  const selectedApplication = applications[selectedIndex] ?? null;
  const selectedApplicationId = selectedApplication?.id ?? "";
  const selectedHasResume = Boolean(selectedApplication?.has_resume);
  const decisionState = decisionStates[selectedApplicationId] ?? null;
  const decisionDraft = decisionState?.draft ?? null;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadApplications() {
      try {
        const response = await fetch("/api/review/applications", {
          cache: "no-store",
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: controller.signal,
        });
        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.error || "Couldn't load applications.");
        }

        if (active) {
          const nextApplications = result.applications ?? [];
          setApplications(nextApplications);
          setSelectedId(nextApplications[0]?.id ?? "");
        }
      } catch (error) {
        if (error.name === "AbortError") return;
        console.error("Review applications request failed:", error);
        if (active) {
          setApplicationsError(
            error instanceof Error
              ? error.message
              : "Couldn't load applications.",
          );
        }
      } finally {
        if (active) setLoadingApplications(false);
      }
    }

    void loadApplications();
    return () => {
      active = false;
      controller.abort();
    };
  }, [accessToken]);

  useEffect(() => {
    if (
      !selectedApplicationId ||
      !selectedApplication ||
      requestedDecisionIds.current.has(selectedApplicationId)
    ) {
      return;
    }

    const applicationId = selectedApplicationId;
    const application = selectedApplication;
    requestedDecisionIds.current.add(applicationId);
    setDecisionStates((current) => ({
      ...current,
      [applicationId]: {
        ...current[applicationId],
        loading: true,
        loaded: false,
        error: "",
      },
    }));

    async function loadDecision() {
      try {
        const query = new URLSearchParams({ applicationId });
        const response = await fetch(`/api/review/decisions?${query}`, {
          cache: "no-store",
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.error || "Couldn't load the previous decision.");
        }

        const savedDecision = result.decision ?? null;
        setDecisionStates((current) => ({
          ...current,
          [applicationId]: {
            loading: false,
            loaded: true,
            error: "",
            persistedDecision: savedDecision,
            draft: decisionDraftFor(application, savedDecision),
            saving: false,
            saveMessage: "",
          },
        }));
      } catch (error) {
        console.error("Review decision request failed:", error);
        requestedDecisionIds.current.delete(applicationId);
        setDecisionStates((current) => ({
          ...current,
          [applicationId]: {
            loading: false,
            loaded: false,
            error:
              error instanceof Error
                ? error.message
                : "Couldn't load the previous decision.",
            persistedDecision: null,
            draft: decisionDraftFor(application),
            saving: false,
            saveMessage: "",
          },
        }));
      }
    }

    void loadDecision();
  }, [accessToken, selectedApplication, selectedApplicationId]);

  useEffect(() => {
    if (!selectedApplicationId) {
      setResumeState({
        applicationId: "",
        url: null,
        loading: false,
        error: "",
      });
      return;
    }

    if (!selectedHasResume) {
      setResumeState({
        applicationId: selectedApplicationId,
        url: null,
        loading: false,
        error: "",
      });
      return;
    }

    const controller = new AbortController();
    let active = true;
    setResumeState({
      applicationId: selectedApplicationId,
      url: null,
      loading: true,
      error: "",
    });

    async function loadResumeLink() {
      try {
        const response = await fetch(
          `/api/review/applications/${selectedApplicationId}/resume`,
          {
            cache: "no-store",
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: controller.signal,
          },
        );
        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.error || "Couldn't load the resume link.");
        }

        if (active) {
          setResumeState({
            applicationId: selectedApplicationId,
            url: result.resumeUrl ?? null,
            loading: false,
            error: result.resumeUrl ? "" : "Resume link unavailable.",
          });
        }
      } catch (error) {
        if (error.name === "AbortError") return;
        console.error("Review resume request failed:", error);
        if (active) {
          setResumeState({
            applicationId: selectedApplicationId,
            url: null,
            loading: false,
            error: "Couldn't load the resume link.",
          });
        }
      }
    }

    void loadResumeLink();
    return () => {
      active = false;
      controller.abort();
    };
  }, [accessToken, selectedApplicationId, selectedHasResume]);

  function moveSelection(direction) {
    const nextIndex = selectedIndex + direction;
    if (nextIndex >= 0 && nextIndex < applications.length) {
      setSelectedId(applications[nextIndex].id);
    }
  }

  function updateDecisionDraft(field, value) {
    if (!selectedApplicationId) return;
    setDecisionStates((current) => {
      const state = current[selectedApplicationId];
      if (!state?.loaded || !state.draft) return current;
      return {
        ...current,
        [selectedApplicationId]: {
          ...state,
          draft: { ...state.draft, [field]: value },
          saveMessage: "",
        },
      };
    });
  }

  async function handleSave() {
    if (
      !selectedApplication ||
      !decisionState?.loaded ||
      decisionState.saving ||
      typeof decisionDraft?.accepted !== "boolean"
    ) {
      return;
    }

    const applicationId = selectedApplication.id;
    const body = {
      application_id: applicationId,
      user_id: selectedApplication.user_id ?? null,
      first_name: selectedApplication.preferred_first_name,
      last_name: selectedApplication.last_name,
      email: selectedApplication.email,
      accepted: decisionDraft.accepted,
      reviewer_comments: decisionDraft.reviewer_comments ?? "",
    };

    setDecisionStates((current) => ({
      ...current,
      [applicationId]: {
        ...current[applicationId],
        saving: true,
        saveMessage: "",
      },
    }));

    try {
      const response = await fetch("/api/review/decisions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Couldn't save the decision.");
      }

      setDecisionStates((current) => ({
        ...current,
        [applicationId]: {
          ...current[applicationId],
          loading: false,
          loaded: true,
          error: "",
          persistedDecision: result.decision,
          draft: result.decision,
          saving: false,
          saveMessage: "Decision saved.",
        },
      }));
    } catch (error) {
      console.error("Review decision save request failed:", error);
      setDecisionStates((current) => ({
        ...current,
        [applicationId]: {
          ...current[applicationId],
          saving: false,
          saveMessage:
            error instanceof Error
              ? error.message
              : "Couldn't save the decision.",
        },
      }));
    }
  }

  const reviewedByMessage = !selectedApplication
    ? "Select an applicant to review."
    : decisionState?.loading
      ? "Loading previous decision…"
      : decisionState?.error
        ? decisionState.error
        : decisionState?.persistedDecision?.reviewed
          ? `This applicant was reviewed by ${
              decisionState.persistedDecision.reviewer_name || "a reviewer"
            } on ${formatReviewedAt(
              decisionState.persistedDecision.reviewed_at,
            )}`
          : "This applicant has not been reviewed yet";
  const noApplications = !loadingApplications && applications.length === 0;

  return (
    <main className="decisions-page">
      <aside className="decisions-sidebar" aria-label="Application review controls">
        <div className="decisions-sidebar-top">
          <p className="decisions-eyebrow">MakeSB 2027 / JUDGING</p>
          <h1 className="decisions-sidebar-title">Applications</h1>

          <section className="decisions-navigation-group" aria-label="Choose applicant">
            <div className="decisions-navigation-row">
              <button
                type="button"
                className="decisions-arrow-button"
                aria-label="Previous applicant"
                disabled={selectedIndex <= 0 || loadingApplications}
                onClick={() => moveSelection(-1)}
              >
                <span aria-hidden="true">←</span>
              </button>
              <ApplicantPicker
                applications={applications}
                selectedId={selectedId}
                onSelect={setSelectedId}
                disabled={loadingApplications || noApplications}
              />
              <button
                type="button"
                className="decisions-arrow-button"
                aria-label="Next applicant"
                disabled={
                  selectedIndex < 0 ||
                  selectedIndex >= applications.length - 1 ||
                  loadingApplications
                }
                onClick={() => moveSelection(1)}
              >
                <span aria-hidden="true">→</span>
              </button>
            </div>
            <p className="decisions-list-status" aria-live="polite">
              {loadingApplications
                ? "Loading applications…"
                : applicationsError
                  ? applicationsError
                  : noApplications
                    ? "No completed applications yet."
                    : `Applicant ${selectedIndex + 1} of ${applications.length}`}
            </p>
          </section>
        </div>

        <section className="decisions-decision-group" aria-label="Review decision">
          <p className="decisions-review-status" aria-live="polite">
            {reviewedByMessage}
          </p>
          <p className="decisions-section-label">Decision</p>
          <div className="decisions-decision-buttons">
            <button
              type="button"
              className="decisions-decision-button decisions-accept-button"
              aria-pressed={decisionDraft?.accepted === true}
              data-selected={decisionDraft?.accepted === true}
              disabled={!decisionState?.loaded || decisionState.saving}
              onClick={() => updateDecisionDraft("accepted", true)}
            >
              <span aria-hidden="true">✓</span>
              Accept
            </button>
            <button
              type="button"
              className="decisions-decision-button decisions-waitlist-button"
              aria-pressed={decisionDraft?.accepted === false}
              data-selected={decisionDraft?.accepted === false}
              disabled={!decisionState?.loaded || decisionState.saving}
              onClick={() => updateDecisionDraft("accepted", false)}
            >
              <span aria-hidden="true">—</span>
              Waitlist
            </button>
          </div>

          <label className="decisions-comments-label" htmlFor="reviewer-comments">
            Reviewer comments
          </label>
          <textarea
            id="reviewer-comments"
            className="decisions-comments-input"
            value={decisionDraft?.reviewer_comments ?? ""}
            disabled={!decisionState?.loaded || decisionState.saving}
            onChange={(event) =>
              updateDecisionDraft("reviewer_comments", event.target.value)
            }
            placeholder="Add notes for this application"
            rows={5}
            maxLength={10000}
          />
          <button
            type="button"
            className="decisions-save-button"
            disabled={
              !decisionState?.loaded ||
              decisionState.saving ||
              typeof decisionDraft?.accepted !== "boolean"
            }
            onClick={() => void handleSave()}
          >
            {decisionState?.saving ? "Saving…" : "Save"}
          </button>
          {decisionState?.saveMessage && (
            <p className="decisions-save-message" role="status">
              {decisionState.saveMessage}
            </p>
          )}
        </section>

        <footer className="decisions-reviewer-details">
          <p className="decisions-section-label">Reviewer</p>
          <p className="decisions-reviewer-name">{reviewer.name}</p>
          <p className="decisions-reviewer-email">{reviewer.email}</p>
          <button
            type="button"
            className="decisions-signout-button"
            onClick={onSignOut}
          >
            Sign out
          </button>
        </footer>
      </aside>

      <section className="decisions-workspace" aria-label="Applicant workspace">
        <div className="decisions-workspace-heading">
          <p className="decisions-eyebrow">REVIEW DESK</p>
          <span>
            {loadingApplications
              ? "Loading"
              : applicationsError
                ? "Applications unavailable"
                : `${applications.length} reviewable ${
                    applications.length === 1 ? "application" : "applications"
                  }`}
          </span>
        </div>
        {loadingApplications ? (
          <div className="decisions-view-state" role="status">
            Loading applicant details…
          </div>
        ) : applicationsError ? (
          <div className="decisions-view-state" role="alert">
            {applicationsError}
          </div>
        ) : noApplications ? (
          <div className="decisions-view-state" role="status">
            No completed applications are available to review.
          </div>
        ) : selectedApplication ? (
          <ApplicantViewer
            application={selectedApplication}
            applicantNumber={selectedIndex + 1}
            totalApplicants={applications.length}
            resume={
              resumeState.applicationId === selectedApplicationId
                ? resumeState
                : {
                    applicationId: selectedApplicationId,
                    url: null,
                    loading: selectedHasResume,
                    error: "",
                  }
            }
          />
        ) : (
          <div className="decisions-view-state" role="status">
            Select an applicant to view their application.
          </div>
        )}
      </section>
    </main>
  );
}
