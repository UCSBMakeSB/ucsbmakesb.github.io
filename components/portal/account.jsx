"use client";

import Link from "next/link";
import { createContext, useContext, useMemo, useState } from "react";

export const APPLICATION_MISSING_MESSAGE =
  "No matching application was found for your account.";

export function ApplicationMissingNotice() {
  return (
    <>
      {APPLICATION_MISSING_MESSAGE} Go to the{" "}
      <Link href="/auth/recover">Recovery page</Link> to find your application.
      For help, contact the MakeSB team at team@makesb.org.
    </>
  );
}

export function isMissingPortalApplication(response, data) {
  return response.status === 404 && data?.error === "Application not found.";
}

const PortalAccountContext = createContext(null);

export function PortalAccountProvider({
  children,
  initialAccount,
}) {
  const [account, setAccount] = useState(initialAccount);
  const [applicationMissing, setApplicationMissing] = useState(false);
  const value = useMemo(
    () => ({
      account,
      setAccount,
      applicationMissing,
      setApplicationMissing,
    }),
    [account, applicationMissing],
  );

  return (
    <PortalAccountContext.Provider value={value}>
      {children}
    </PortalAccountContext.Provider>
  );
}

export function usePortalAccount() {
  const context = useContext(PortalAccountContext);
  if (!context)
    throw new Error(
      "usePortalAccount must be used within PortalAccountProvider",
    );
  return context;
}
