"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePortalAccount } from "./account";
import { PortalTimeline } from "./timeline";
import { APPLICATION_DEADLINE } from "../../lib/deadline";

const competitionStart = new Date("2027-01-16T03:00:00Z");
const units = ["months", "weeks", "days", "hours", "minutes", "seconds"];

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

export function Dashboard() {
  const { account } = usePortalAccount();
  const [countdown, setCountdown] = useState(null);

  useEffect(() => {
    const updateCountdown = () => setCountdown(getCountdown(new Date()));
    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <main id="account-main" className="portal-main portal-dashboard">
      <section
        className="portal-countdown"
        aria-labelledby="countdown-heading"
      >
        <div className="portal-countdown-overlay">
          <h1 id="countdown-heading">Until we make together</h1>
          <p className="portal-countdown-date">
            January 15, 2027 · 7:00 PM Pacific
          </p>
          <div className="portal-countdown-grid" aria-live="polite">
            {units.map((unit) => (
              <div className="portal-countdown-unit" key={unit}>
                <strong>
                  {countdown ? String(countdown[unit]).padStart(2, "0") : "--"}
                </strong>
                <span>{unit}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
      <aside className="portal-closed-banner" aria-label="Application deadline">
        {account.complete || account.applicationReviewed ? (
          <>Applications are accepted until {APPLICATION_DEADLINE}.</>
        ) : (
          <>
            <strong>Your application isn't finished yet.</strong> Answer the
            short questions and press "Mark as complete" by{" "}
            {APPLICATION_DEADLINE}.{" "}
            <Link href="/portal/application">Finish my application</Link>
          </>
        )}
      </aside>
      <PortalTimeline />
    </main>
  );
}
