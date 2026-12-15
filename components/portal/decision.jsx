"use client";

import Image from "next/image";
import { useState } from "react";

function DecisionMark({ accepted, firstName }) {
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
    </div>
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

export default function Decision({ decisionState }) {
  const [wavesFinished, setWavesFinished] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const { status, decision, error, firstName } = decisionState;
  const accepted = decision?.reviewed === true && decision?.accepted === true;
  const hasDecision = revealed && status === "loaded";

  return (
    <main id="account-main" className="portal-main portal-decision">
      {!wavesFinished && (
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
        className={`decision-card${wavesFinished ? " decision-card-ready" : ""}${hasDecision ? " decision-card-result-ready" : ""}`}
        aria-label="Your decision"
      >
        <Image
          className="decision-logo"
          src="/assets/makesb-logo-v2.png"
          width={1688}
          height={1040}
          alt="MakeSB"
        />
        {wavesFinished &&
          (!revealed ? (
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
            <DecisionMark accepted={accepted} firstName={firstName} />
          ))}
      </section>
    </main>
  );
}
