"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { PortalTimeline } from "./timeline";
import { usePortalAccount } from "./account";
import { APPLICATION_DEADLINE } from "../../lib/deadline";

const competitionStart = new Date("2027-01-16T03:00:00Z");
const units = ["months", "weeks", "days", "hours", "minutes", "seconds"];
const severityIcons = {
  notice: "!",
  urgent: "!!!",
  completed: "✓",
};

function addMonths(date, months) {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

function getCountdown(now) {
  if (now >= competitionStart) {
    return Object.fromEntries(units.map((unit) => [unit, 0]));
  }

  const countdown = {};
  let cursor = new Date(now);
  countdown.months = 0;

  while (addMonths(cursor, 1) <= competitionStart) {
    cursor = addMonths(cursor, 1);
    countdown.months += 1;
  }

  let remaining = competitionStart - cursor;
  countdown.weeks = Math.floor(remaining / (7 * 24 * 60 * 60 * 1000));
  remaining %= 7 * 24 * 60 * 60 * 1000;
  countdown.days = Math.floor(remaining / (24 * 60 * 60 * 1000));
  remaining %= 24 * 60 * 60 * 1000;
  countdown.hours = Math.floor(remaining / (60 * 60 * 1000));
  remaining %= 60 * 60 * 1000;
  countdown.minutes = Math.floor(remaining / (60 * 1000));
  countdown.seconds = Math.floor((remaining % (60 * 1000)) / 1000);

  return countdown;
}

function DashboardMessageLines({ lines }) {
  return lines.map(({ content, severity }, index) => (
    <p key={index}>
      <span
        className={`portal-dashboard-message-icon portal-dashboard-message-icon-${severity}`}
        aria-hidden="true"
      >
        {severityIcons[severity]}
      </span>
      <span className="portal-dashboard-message-text">{content}</span>
    </p>
  ));
}

export function Dashboard() {
  const { account } = usePortalAccount();
  const [countdown, setCountdown] = useState(null);
  const [welcomeNotice, setWelcomeNotice] = useState(null);

  useEffect(() => {
    const updateCountdown = () => setCountdown(getCountdown(new Date()));
    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const noticeCode = searchParams.get("notice");
    if (noticeCode === "from_auth" || noticeCode === "link") {
      setWelcomeNotice({
        existingAccount: noticeCode === "from_auth",
        linkedApplication:
          noticeCode === "link" ||
          (noticeCode === "from_auth" && searchParams.get("linked") === "1"),
      });
    }
  }, []);

  const firstName = account.firstName?.trim();
  const dashboardLines = [
    {
      content:
        account.complete || account.applicationReviewed ? (
          <>Applications are accepted until {APPLICATION_DEADLINE}.</>
        ) : (
          <>
            <strong>Your application isn&apos;t finished yet.</strong> Answer
            the short questions and press &quot;Mark as complete&quot; by{" "}
            {APPLICATION_DEADLINE}.{" "}
            <Link href="/portal/application">Finish my application</Link>
          </>
        ),
      severity: account.complete ? "completed" : "urgent",
    },
    {
      content:
        "We're excited to announce that we've finalized the event timeline below. Scroll to see it!",
      severity: "notice",
    },
    {
      content: (
        <>
          Decisions have been released if you applied before December 21st. If
          you completed an application after, keep checking the{" "}
          <Link href="/portal/decision">decision page</Link> for rolling
          releases!
        </>
      ),
      severity: "notice",
    },
  ];

  return (
    <main id="account-main" className="portal-main portal-dashboard">
      <section className="portal-countdown" aria-labelledby="countdown-heading">
        <Image
          src="/assets/homepage.png"
          alt=""
          fill
          preload
          sizes="(max-width: 600px) 100vw, (max-width: 850px) calc(100vw - 200px + clamp(48px, 10vw, 136px)), (max-width: 1320px) calc(100vw - 240px + clamp(48px, 10vw, 136px)), 1216px"
          className="portal-countdown-image"
        />
        <div className="portal-countdown-layout">
          <div
            className="portal-countdown-welcome"
            role="status"
            aria-live="polite"
          >
            <h1>
              Welcome Back{firstName ? `, ${firstName}` : ""}!
              {welcomeNotice?.linkedApplication && (
                <span>
                  {welcomeNotice.existingAccount
                    ? " Your application was linked to your existing account."
                    : " Your application was linked to your account."}
                </span>
              )}
              {!welcomeNotice?.linkedApplication &&
                welcomeNotice?.existingAccount && (
                  <span> You already had an account, so we signed you in.</span>
                )}
            </h1>
            <DashboardMessageLines lines={dashboardLines} />
          </div>
          <div className="portal-countdown-row">
            <div className="portal-countdown-overlay">
              <div className="portal-countdown-heading-row">
                <h1 id="countdown-heading">Until we make together</h1>
                <p className="portal-countdown-date">
                  January 15, 2027 · 7:00 PM Pacific
                </p>
              </div>
              <div className="portal-countdown-grid" aria-live="polite">
                {units.map((unit) => (
                  <div className="portal-countdown-unit" key={unit}>
                    <strong>
                      {countdown
                        ? String(countdown[unit]).padStart(2, "0")
                        : "--"}
                    </strong>
                    <span>{unit}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
      <PortalTimeline />
    </main>
  );
}
