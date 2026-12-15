"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Dashboard } from "./dashboard";
import Application from "./application";
import { AccountSettings } from "./settings";
import Profile from "./profile";
import Decision from "./decision";

const views = {
  "/portal": Dashboard,
  "/portal/profile": Profile,
  "/portal/application": Application,
  "/portal/decision": Decision,
  "/portal/settings": AccountSettings,
};

const titles = {
  "/portal": "Portal | MakeSB",
  "/portal/profile": "Profile | MakeSB",
  "/portal/application": "Application | MakeSB",
  "/portal/decision": "Decision | MakeSB",
  "/portal/settings": "Account settings | MakeSB",
};

export function PortalApp() {
  const pathname = usePathname();
  const View = views[pathname] ?? Dashboard;
  const isDecisionPage = pathname === "/portal/decision";
  const [decisionState, setDecisionState] = useState({
    status: "idle",
    decision: null,
    error: "",
    firstName: "",
  });
  const decisionRequested = useRef(false);

  useEffect(() => {
    document.title = titles[pathname] ?? titles["/portal"];
  }, [pathname]);

  useEffect(() => {
    if (pathname !== "/portal/decision" || decisionRequested.current) return;
    decisionRequested.current = true;
    setDecisionState({
      status: "loading",
      decision: null,
      error: "",
      firstName: "",
    });

    async function loadDecision() {
      try {
        const response = await fetch("/api/decision", { cache: "no-store" });
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Couldn't load your decision.");
        }
        if (
          !data ||
          typeof data !== "object" ||
          Array.isArray(data) ||
          !("decision" in data) ||
          typeof data.firstName !== "string" ||
          !data.firstName.trim() ||
          (data.decision !== null &&
            (typeof data.decision !== "object" || Array.isArray(data.decision)))
        ) {
          throw new Error("The decision response was invalid.");
        }

        setDecisionState({
          status: "loaded",
          decision: data.decision,
          error: "",
          firstName: data.firstName.trim(),
        });
      } catch (loadError) {
        console.error("Decision lookup failed:", loadError);
        setDecisionState({
          status: "error",
          decision: null,
          error:
            loadError instanceof Error
              ? loadError.message
              : "Couldn't load your decision.",
          firstName: "",
        });
      }
    }

    loadDecision();
  }, [pathname]);

  return (
    <div
      key={pathname}
      className={isDecisionPage ? undefined : "portal-page-transition"}
    >
      <View
        {...(pathname === "/portal/decision" ? { decisionState } : {})}
      />
    </div>
  );
}
