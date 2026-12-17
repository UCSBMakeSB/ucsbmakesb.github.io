"use client";

import Image from "next/image";
import { useCallback, useEffect, useId, useRef, useState } from "react";

function DecisionMark({
  accepted,
  firstName,
  waitlistEligible,
  waitlisted,
  participant,
  waitlistStatus,
  waitlistError,
  onJoinWaitlist,
  acceptStatus,
  acceptError,
  onAcceptDecision,
  onOpenNextSteps,
}) {
  const label = accepted ? "You've been accepted!" : "You've been waitlisted.";
  const message = accepted
    ? `Congratulations ${firstName}!!! you've been accepted to the first ever MakeSB competition! We hope you choose to join us by clicking the Accept button below.`
    : "Unfortunately, your application has not yet been accepted into MakeSB. However, you have the option to join the waitlist below, which we implore you to do! We plan to accept another round of applicants off the waitlist in the near future, so be sure to check your portal every day for an update!";

  return (
    <div className="decision-outcome">
      <div
        className={`decision-result ${accepted ? "decision-result-accepted" : "decision-result-waitlisted"}`}
        role="img"
        aria-label={label}
      >
        {accepted ? (
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <path d="M20 52 41 73 82 28" />
          </svg>
        ) : (
          <svg viewBox="0 0 160 60" aria-hidden="true">
            <line x1="24" y1="30" x2="136" y2="30" />
          </svg>
        )}
      </div>
      <p className="decision-outcome-message">{message}</p>
      {accepted ? (
        participant ? (
          <div className="decision-acceptance-hero" role="status">
            <p>
              Welcome to MakeSB -- We&apos;re so excited to have you! Follow
              the button below for your next steps.
            </p>
            <button
              className="portal-button decision-next-steps-button"
              type="button"
              onClick={onOpenNextSteps}
            >
              Next Steps
            </button>
          </div>
        ) : (
          <AcceptancePrompt
            acceptStatus={acceptStatus}
            acceptError={acceptError}
            onAcceptDecision={onAcceptDecision}
          />
        )
      ) : participant ? (
        <p className="decision-outcome-message" role="status">
          You&apos;re enrolled as a confirmed MakeSB participant.
        </p>
      ) : waitlisted ? (
        <p className="decision-outcome-message" role="status">
          You&apos;ve joined the waitlist! Check this page everyday for
          potential updates to your decision.
        </p>
      ) : waitlistEligible ? (
        <>
          <button
            className="portal-button decision-waitlist-button"
            type="button"
            onClick={onJoinWaitlist}
            disabled={waitlistStatus === "joining"}
          >
            {waitlistStatus === "joining" ? "JOINING..." : "JOIN WAITLIST"}
          </button>
          {waitlistError && (
            <p className="portal-error" role="alert">
              {waitlistError}
            </p>
          )}
        </>
      ) : null}
    </div>
  );
}

function AcceptancePrompt({ acceptStatus, acceptError, onAcceptDecision }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const descriptionId = useId();

  async function handleAccept() {
    const accepted = await onAcceptDecision();
    if (accepted) dialogRef.current?.close();
  }

  return (
    <>
      <button
        className="portal-button decision-accept-button"
        type="button"
        onClick={() => dialogRef.current?.showModal()}
      >
        Accept
      </button>
      <dialog
        className="decision-accept-dialog"
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <h2 id={titleId}>Are you ready to commit to MakeSB?</h2>
        <p id={descriptionId}>
          MakeSB will take place at UCSB from Jan 15-17. Before accepting,
          please ensure your profile is up to date with all necessary details
          on <a href="/portal/profile">your profile page</a>.
        </p>
        {acceptError && (
          <p className="decision-accept-error" role="alert">
            {acceptError}
          </p>
        )}
        <div className="decision-accept-actions">
          <button
            className="portal-button decision-accept-confirm"
            type="button"
            onClick={handleAccept}
            disabled={acceptStatus === "accepting"}
          >
            {acceptStatus === "accepting" ? "Accepting..." : "Accept"}
          </button>
          <form method="dialog">
            <button
              className="portal-button decision-accept-wait"
              type="submit"
              autoFocus
              disabled={acceptStatus === "accepting"}
            >
              Wait
            </button>
          </form>
        </div>
      </dialog>
    </>
  );
}

function NextStepsDialog({ dialogRef, state, onClose }) {
  const titleId = useId();
  const descriptionId = useId();

  return (
    <dialog
      className="decision-next-steps-dialog"
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={onClose}
    >
      <button
        className="decision-next-steps-close"
        type="button"
        aria-label="Close next steps"
        onClick={() => dialogRef.current?.close()}
      >
        ×
      </button>
      <h2 id={titleId}>{state.content?.heading ?? "Loading..."}</h2>
      <div id={descriptionId}>
        {state.status === "loading" && <p role="status">Loading...</p>}
        {state.status === "error" && (
          <p className="portal-error" role="alert">
            {state.error}
          </p>
        )}
        {state.status === "loaded" && state.content && (
          <p>
            {state.content.description}{" "}
            <a
              href={state.content.discordUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {state.content.discordLabel}
            </a>
          </p>
        )}
      </div>
    </dialog>
  );
}

function DecisionWaveLayer({ className, backPath, frontPath, onAnimationEnd }) {
  return (
    <div
      className={`decision-wave-layer ${className}`}
      onAnimationEnd={onAnimationEnd}
    >
      <svg
        className="decision-wave-edge-back"
        viewBox="0 0 1440 120"
        preserveAspectRatio="none"
      >
        <path d={backPath} />
      </svg>
      <svg
        className="decision-wave-edge-front"
        viewBox="0 0 1440 120"
        preserveAspectRatio="none"
      >
        <path d={frontPath} />
      </svg>
    </div>
  );
}

export default function Decision({
  decisionState,
  onJoinWaitlist,
  onAcceptDecision,
}) {
  const [wavesFinished, setWavesFinished] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [nextStepsState, setNextStepsState] = useState({
    status: "idle",
    content: null,
    error: "",
  });
  const nextStepsDialogRef = useRef(null);
  const nextStepsPrefetchStarted = useRef(false);
  const nextStepsRequestId = useRef(0);
  const {
    status,
    decision,
    error,
    firstName,
    waitlisted,
    participant,
    waitlistStatus,
    waitlistError,
    acceptStatus,
    acceptError,
  } = decisionState;
  const accepted = decision?.reviewed === true && decision?.accepted === true;
  const waitlistEligible =
    decision?.reviewed === true && decision?.accepted === false;
  const isMember = status === "loaded" && (waitlisted || participant);
  const hasWavesFinished = wavesFinished || isMember;
  const hasRevealed = revealed || isMember;
  const hasDecision = hasRevealed && status === "loaded";
  const shouldShowWave =
    (status === "loaded" || status === "error") && !hasWavesFinished;

  const loadNextSteps = useCallback(async () => {
    const requestId = nextStepsRequestId.current + 1;
    nextStepsRequestId.current = requestId;
    setNextStepsState({ status: "loading", content: null, error: "" });

    try {
      const response = await fetch("/api/portal/next-steps", {
        cache: "no-store",
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error("Couldn't load next steps.");
      }
      if (
        !data ||
        typeof data !== "object" ||
        typeof data.heading !== "string" ||
        typeof data.description !== "string" ||
        typeof data.discordLabel !== "string" ||
        typeof data.discordUrl !== "string" ||
        new URL(data.discordUrl).hostname !== "discord.gg" ||
        !data.discordUrl.startsWith("https://")
      ) {
        throw new Error("The next steps response was invalid.");
      }

      if (requestId !== nextStepsRequestId.current) return;
      setNextStepsState({ status: "loaded", content: data, error: "" });
    } catch (loadError) {
      if (requestId !== nextStepsRequestId.current) return;
      console.error("Next steps lookup failed:", loadError);
      setNextStepsState({
        status: "error",
        content: null,
        error: "Couldn't load next steps. Please try again.",
      });
    }
  }, []);

  useEffect(() => {
    if (
      status !== "loaded" ||
      !participant ||
      nextStepsPrefetchStarted.current
    ) {
      return;
    }

    nextStepsPrefetchStarted.current = true;
    void loadNextSteps();
  }, [status, participant, loadNextSteps]);

  function openNextSteps() {
    const dialog = nextStepsDialogRef.current;
    if (!dialog) return;

    if (!dialog.open) dialog.showModal();
    if (nextStepsState.status === "idle" || nextStepsState.status === "error") {
      nextStepsPrefetchStarted.current = true;
      void loadNextSteps();
    }
  }

  function closeNextSteps() {
    nextStepsRequestId.current += 1;
    setNextStepsState({ status: "idle", content: null, error: "" });
  }

  return (
    <main id="account-main" className="portal-main portal-decision">
      {shouldShowWave && (
        <div className="decision-wave-reveal" aria-hidden="true">
          <DecisionWaveLayer
            className="decision-wave-back"
            backPath="M0 82C180 35 310 105 510 63S830 25 1030 64s280 10 410-40v96H0Z"
            frontPath="M0 0h1440v70c-180 30-250-48-430-10s-270 28-430-5S260 20 0 85V0Z"
          />
          <DecisionWaveLayer
            className="decision-wave-middle"
            backPath="M0 64c200 36 350-39 560-4s340 40 540-4 230-18 340 22v42H0Z"
            frontPath="M0 0h1440v58c-220 38-330-35-510 2s-290 27-450-1S210 35 0 76V0Z"
          />
          <DecisionWaveLayer
            className="decision-wave-front"
            backPath="M0 92c160-47 360-57 520-16s320 39 500-15 260-41 420-6v65H0Z"
            frontPath="M0 0h1440v78c-190 24-300-45-500-5s-290 15-470-6S200 38 0 90V0Z"
          />
          <DecisionWaveLayer
            className="decision-wave-trail"
            backPath="M0 48c200 32 350 67 560 16s290-42 510 2 210 29 370-26v80H0Z"
            frontPath="M0 0h1440v64c-200 28-310-25-510 8s-280 12-450-10S210 46 0 82V0Z"
            onAnimationEnd={() => setWavesFinished(true)}
          />
        </div>
      )}
      <section
        className={`decision-card${hasWavesFinished ? " decision-card-ready" : ""}${hasDecision ? " decision-card-result-ready" : ""}`}
        aria-label="Your decision"
      >
        <Image
          className="decision-logo"
          src="/assets/makesb-logo-v2.png"
          width={1688}
          height={1040}
          alt="MakeSB"
        />
        {(status === "idle" || status === "loading") && (
          <p className="portal-intro decision-card-message decision-loading" role="status">
            <span className="decision-loading-spinner" aria-hidden="true" />
            Checking your decision...
          </p>
        )}
        {hasWavesFinished &&
          (!hasRevealed ? (
            <button
              className="portal-button decision-reveal-button"
              type="button"
              onClick={() => setRevealed(true)}
            >
              SEE YOUR DECISION
            </button>
          ) : status === "error" ? (
            <p className="portal-error decision-card-message" role="alert">
              {error}
            </p>
          ) : status !== "loaded" ? (
            <p className="portal-intro decision-card-message" role="status">
              Loading your decision...
            </p>
          ) : (
            <DecisionMark
              accepted={accepted}
              firstName={firstName}
              waitlistEligible={waitlistEligible}
              waitlisted={waitlisted}
              participant={participant}
              waitlistStatus={waitlistStatus}
              waitlistError={waitlistError}
              onJoinWaitlist={onJoinWaitlist}
              acceptStatus={acceptStatus}
              acceptError={acceptError}
              onAcceptDecision={onAcceptDecision}
              onOpenNextSteps={openNextSteps}
            />
          ))}
      </section>
      <NextStepsDialog
        dialogRef={nextStepsDialogRef}
        state={nextStepsState}
        onClose={closeNextSteps}
      />
    </main>
  );
}
