"use client";

import { useEffect, useState } from "react";

// Make WEEK and hackathon weekend events in chronological order.
const milestones = [
  {
    date: "2027-01-11T08:00:00Z",
    label: "MON · JAN 11",
    title: "Idea jam & team matching",
    tone: "is-yellow",
  },
  {
    date: "2027-01-12T08:00:00Z",
    label: "TUE · JAN 12",
    title: "Fabrication basics",
    tone: "is-coral",
  },
  {
    date: "2027-01-13T08:00:00Z",
    label: "WED · JAN 13",
    title: "PCB design in KiCad",
    tone: "is-purple",
  },
  {
    date: "2027-01-14T08:00:00Z",
    label: "THU · JAN 14",
    title: "Sensors, motors & power",
    tone: "is-yellow",
  },
  {
    date: "2027-01-16T01:00:00Z",
    label: "01 · FRI · 5:00 PM",
    title: "Check-In & Dinner",
    tone: "is-coral",
  },
  {
    date: "2027-01-16T02:00:00Z",
    label: "02 · FRI · 6:00 PM",
    title: "Opening Ceremony",
    tone: "is-yellow",
  },
  {
    date: "2027-01-16T02:45:00Z",
    label: "03 · FRI · 6:45 PM",
    title: "Hacking Begins!",
    tone: "is-purple",
  },
  {
    date: "2027-01-16T03:30:00Z",
    label: "04 · FRI · 7:30 PM",
    title: "Team Formation Drop-In",
    tone: "is-coral",
  },
  {
    date: "2027-01-17T20:00:00Z",
    label: "05 · SUN · 12:00 PM",
    title: "Hacking Ends",
    tone: "is-blue",
  },
  {
    date: "2027-01-17T21:00:00Z",
    label: "06 · SUN · 1:00 PM",
    title: "Judging Expo",
    tone: "is-yellow",
  },
  {
    date: "2027-01-17T23:00:00Z",
    label: "07 · SUN · 3:00 PM",
    title: "Judging Ends",
    tone: "is-coral",
  },
  {
    date: "2027-01-17T23:30:00Z",
    label: "08 · SUN · 3:30 PM",
    title: "Awards & Closing Ceremony",
    tone: "is-purple",
  },
];

const firstMilestone = new Date(milestones[0].date).getTime();
const lastMilestone = new Date(
  milestones[milestones.length - 1].date,
).getTime();

const trackStart = 7;
const trackEnd = 98;

function getMilestonePosition(index) {
  const progress = index / (milestones.length - 1);

  return trackStart + progress * (trackEnd - trackStart);
}

function getTodayPosition(date) {
  const timestamp = date.getTime();

  if (timestamp < firstMilestone) {
    return 1.5;
  }

  if (timestamp > lastMilestone) {
    return 99;
  }

  const nextIndex = milestones.findIndex(
    (milestone) => timestamp <= new Date(milestone.date).getTime(),
  );

  if (nextIndex === 0) {
    return getMilestonePosition(0);
  }

  const previousIndex = nextIndex - 1;
  const previousTime = new Date(
    milestones[previousIndex].date,
  ).getTime();
  const nextTime = new Date(milestones[nextIndex].date).getTime();
  const progressBetweenEvents =
    (timestamp - previousTime) / (nextTime - previousTime);
  const previousPosition = getMilestonePosition(previousIndex);
  const nextPosition = getMilestonePosition(nextIndex);

  return (
    previousPosition +
    progressBetweenEvents * (nextPosition - previousPosition)
  );
}

export function PortalTimeline() {
  const [today, setToday] = useState(null);

  useEffect(() => {
    const updateToday = () => setToday(new Date());

    updateToday();
    const interval = window.setInterval(updateToday, 60 * 1000);

    return () => window.clearInterval(interval);
  }, []);

  return (
    <section
      className="portal-timeline-section"
      aria-labelledby="timeline-heading"
    >
      <header className="portal-timeline-heading">
        <p>Milestone roadmap</p>
        <h2 id="timeline-heading">MakeSB Timeline</h2>
      </header>

      <div
        className="portal-timeline-scroll"
        tabIndex={0}
        aria-label="Scrollable MakeSB milestone timeline"
      >
        <div className="portal-timeline-canvas">
          <ol className="portal-timeline-track">
            {today && (
              <li
                className="portal-milestone portal-timeline-today is-above"
                style={{ left: `${getTodayPosition(today)}%` }}
                aria-current="date"
              >
                <span className="portal-milestone-content">
                  <strong>You are here!</strong>
                </span>
              </li>
            )}

            {milestones.map((milestone, index) => (
              <li
                className={`portal-milestone ${
                  index % 2 === 0 ? "is-above" : "is-below"
                } ${milestone.tone}`}
                style={{
                  left: `${getMilestonePosition(index)}%`,
                }}
                key={milestone.date}
              >
                <span className="portal-milestone-content">
                  <span className="portal-milestone-date">
                    {milestone.label}
                  </span>

                  <strong>{milestone.title}</strong>

                  {milestone.time && <small>{milestone.time}</small>}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
