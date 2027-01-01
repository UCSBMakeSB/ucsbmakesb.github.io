"use client";

import { useOasisParticipant } from "./participant";

export default function OasisHome() {
  const { participant } = useOasisParticipant();

  return (
    <section className="oasis-home" aria-labelledby="oasis-title">
      <h1 id="oasis-title">Welcome, {participant.firstName}!</h1>
      <p className="oasis-intro">
        We're excited to see you at MakeSB soon! Make sure to complete the following checklist to be prepared: TODO
      </p>
    </section>
  );
}
