"use client";

import { useEffect, useRef } from "react";

const eventPieces = [
  "M0 0 Q30 5 55 0 C60 0 49 16 66 16 C83 16 72 0 77 0 Q102 5 132 0 L132 52 C132 58 146 48 146 66 C146 84 132 74 132 80 L132 132 Q102 127 77 132 C72 132 83 116 66 116 C49 116 60 132 55 132 Q30 127 0 132 L0 80 C0 74 -14 84 -14 66 C-14 48 0 58 0 52 Z",
  "M0 0 Q30 5 55 0 C60 0 49 -16 66 -16 C83 -16 72 0 77 0 Q102 5 132 0 L132 52 C132 58 118 48 118 66 C118 84 132 74 132 80 L132 132 Q102 127 77 132 C72 132 83 148 66 148 C49 148 60 132 55 132 Q30 127 0 132 L0 80 C0 74 14 84 14 66 C14 48 0 58 0 52 Z",
];

const schedule = [
  ["01", "Fri · 5:00 PM", "Doors Open: Check-In & Dinner", "kickoff"],
  ["02", "Fri · 6:00 PM", "Opening Ceremony", "kickoff"],
  ["03", "Fri · 6:45 PM", "Hacking Begins!", "build"],
  ["04", "Fri · 7:30 PM", "Team Formation Drop-In", "build"],
  ["05", "Fri · 10:00 PM", "Hardware Mentors on the Floor", "build"],
  ["06", "Sat · 12:00 AM", "Midnight Snack", "build"],
  ["07", "Sat · 8:00 AM", "Breakfast", "build"],
  ["08", "Sat · 10:00 AM", "Workshop: Soldering & Wiring Basics", "build"],
  ["09", "Sat · 12:30 PM", "Lunch", "build"],
  ["10", "Sat · 2:00 PM", "Afternoon Workshop", "build"],
  ["11", "Sat · 4:00 PM", "Mentor Check-In Round", "build"],
  ["12", "Sat · 6:30 PM", "Dinner", "build"],
  ["13", "Sat · 8:00 PM", "Mini-Event", "build"],
  ["14", "Sat · 10:00 PM", "Debugging Clinic with Mentors", "build"],
  ["15", "Sun · 12:00 AM", "Midnight Snack", "build"],
  ["16", "Sun · 8:30 AM", "Breakfast", "build"],
  ["17", "Sun · 11:00 AM", "Project Submissions Due", "build"],
  ["18", "Sun · 12:00 PM", "Hacking Ends · Lunch", "build"],
  ["19", "Sun · 1:00 PM", "Judging Expo", "judge"],
  ["20", "Sun · 3:00 PM", "Expo Ends, Judges Deliberate", "judge"],
  ["21", "Sun · 3:30 PM", "Awards & Closing Ceremony", "wrap"],
];

export function Schedule() {
  const stripRef = useRef(null);

  useEffect(() => {
    const strip = stripRef.current;
    function updateEdges() {
      strip.style.setProperty("--fade-left", strip.scrollLeft > 1 ? "12px" : "0px");
      strip.style.setProperty(
        "--fade-right",
        strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1 ? "12px" : "0px",
      );
    }
    updateEdges();
    strip.addEventListener("scroll", updateEdges, { passive: true });
    const observer = new ResizeObserver(updateEdges);
    observer.observe(strip);
    return () => {
      strip.removeEventListener("scroll", updateEdges);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    function handleScheduleKeyDown(event) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.target.isContentEditable || event.target.closest("input, textarea, select, button, a, [role='dialog']")) return;

      const strip = stripRef.current;
      const bounds = strip.getBoundingClientRect();
      if (bounds.bottom <= 0 || bounds.top >= window.innerHeight) return;

      event.preventDefault();
      const direction = event.key === "ArrowLeft" ? -1 : 1;
      strip.scrollBy({ left: direction * strip.firstElementChild.offsetWidth });
    }

    window.addEventListener("keydown", handleScheduleKeyDown);
    return () => window.removeEventListener("keydown", handleScheduleKeyDown);
  }, []);

  return (
    <section
      id="schedule"
      className="page-section"
      aria-labelledby="schedule-title"
    >
      <div>
        <div className="page-section-inner">
          <h2 id="schedule-title">Schedule</h2>
          <ul className="schedule-legend">
            <li>
              <span className="swatch swatch-kickoff" aria-hidden="true" />
              Kickoff
            </li>
            <li>
              <span className="swatch swatch-build" aria-hidden="true" />
              Build
            </li>
            <li>
              <span className="swatch swatch-judge" aria-hidden="true" />
              Judging
            </li>
            <li>
              <span className="swatch swatch-wrap" aria-hidden="true" />
              Wrap-up
            </li>
          </ul>
        </div>
        <div className="puzzle-shell">
          <ol
            id="schedule-events"
            ref={stripRef}
            className="puzzle-strip"
            tabIndex={0}
            aria-labelledby="schedule-title"
            aria-describedby="schedule-scroll-hint"
          >
            {schedule.map(([number, time, title, phase], index) => (
              <li key={number} className={`puzzle-piece phase-${phase}`}>
                <svg
                  className="piece-face"
                  viewBox="0 0 132 132"
                  aria-hidden="true"
                >
                  <path fill="currentColor" d={eventPieces[index % 2]} />
                </svg>
                <div className="piece-content">
                  <p className="piece-time">{time}</p>
                  <h3 className="piece-title">{title}</h3>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="page-section-inner">
          <p id="schedule-scroll-hint" className="puzzle-hint">
            <span aria-hidden="true">→</span>
            Scroll sideways to see more events
          </p>
        </div>
      </div>
    </section>
  );
}
