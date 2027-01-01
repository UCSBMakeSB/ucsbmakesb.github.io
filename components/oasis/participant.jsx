"use client";

import { createContext, useContext, useMemo, useState } from "react";

const OasisParticipantContext = createContext(null);

export function OasisParticipantProvider({ children, initialParticipant }) {
  const [participant, setParticipant] = useState(initialParticipant);
  const value = useMemo(
    () => ({ participant, setParticipant }),
    [participant],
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
