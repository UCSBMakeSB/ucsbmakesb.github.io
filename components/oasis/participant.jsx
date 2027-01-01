"use client";

import { createContext, useContext, useMemo, useState } from "react";

const OasisParticipantContext = createContext(null);

export function OasisParticipantProvider({
  children,
  initialParticipant,
  initialProfile,
  portalSettingsHref,
}) {
  const [participant, setParticipant] = useState(initialParticipant);
  const [profile, setProfile] = useState(initialProfile);
  const value = useMemo(
    () => ({
      participant,
      setParticipant,
      profile,
      setProfile,
      portalSettingsHref,
    }),
    [participant, profile, portalSettingsHref],
  );

  return (
    <OasisParticipantContext.Provider value={value}>
      {children}
    </OasisParticipantContext.Provider>
  );
}

export function useOasisParticipant() {
  const context = useContext(OasisParticipantContext);
  if (!context) {
    throw new Error(
      "useOasisParticipant must be used within OasisParticipantProvider",
    );
  }
  return context;
}
