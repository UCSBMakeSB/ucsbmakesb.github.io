"use client";

import ReactDOM from "react-dom";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Dashboard } from "./dashboard";
import Application from "./application";
import { AccountSettings } from "./settings";
import Profile from "./profile";
import Decision from "./decision";
import { getPortalDecision } from "./decision-cache";
import { usePortalAccount } from "./account";

function validDeadline(value) {
  return (
    value === null ||
    (typeof value === "string" && Number.isFinite(Date.parse(value)))
  );
}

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
  const { account } = usePortalAccount();
  const View = views[pathname] ?? Dashboard;
  const isDecisionPage = pathname === "/portal/decision";
  if (pathname === "/portal" || isDecisionPage) {
    ReactDOM.preload("/assets/homepage.png", { as: "image" });
  }
  const [decisionState, setDecisionState] = useState({
    status: "idle",
    decision: null,
    error: "",
    firstName: "",
    waitlisted: false,
    participant: false,
    deadlines: { waitlist: null, admissionAcceptance: null },
    deadlineExpired: { waitlist: false, admissionAcceptance: false },
    waitlistStatus: "idle",
    waitlistError: "",
    acceptStatus: "idle",
    acceptError: "",
  });
  const decisionRequested = useRef(false);

  useEffect(() => {
    document.title = titles[pathname] ?? titles["/portal"];
  }, [pathname]);

  useEffect(() => {
    if (pathname !== "/portal/decision" || decisionRequested.current) return;
    if (!account.applicationReviewed && !account.complete) return;
    decisionRequested.current = true;
    setDecisionState({
      status: "loading",
      decision: null,
      error: "",
      firstName: "",
      waitlisted: false,
      participant: false,
      deadlines: { waitlist: null, admissionAcceptance: null },
      deadlineExpired: { waitlist: false, admissionAcceptance: false },
      waitlistStatus: "idle",
      waitlistError: "",
      acceptStatus: "idle",
      acceptError: "",
    });

    async function loadDecision() {
      try {
        const data = await getPortalDecision();
        if (
          !data ||
          typeof data !== "object" ||
          Array.isArray(data) ||
          !("decision" in data) ||
          typeof data.firstName !== "string" ||
          !data.firstName.trim() ||
          typeof data.waitlisted !== "boolean" ||
          typeof data.participant !== "boolean" ||
          !data.deadlines ||
          typeof data.deadlines !== "object" ||
          Array.isArray(data.deadlines) ||
          !validDeadline(data.deadlines.waitlist) ||
          !validDeadline(data.deadlines.admissionAcceptance) ||
          !data.deadlineExpired ||
          typeof data.deadlineExpired !== "object" ||
          Array.isArray(data.deadlineExpired) ||
          typeof data.deadlineExpired.waitlist !== "boolean" ||
          typeof data.deadlineExpired.admissionAcceptance !== "boolean" ||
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
          waitlisted: data.waitlisted,
          participant: data.participant,
          deadlines: data.deadlines,
          deadlineExpired: data.deadlineExpired,
          waitlistStatus: data.waitlisted ? "joined" : "idle",
          waitlistError: "",
          acceptStatus: "idle",
          acceptError: "",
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
          waitlisted: false,
          participant: false,
          deadlines: { waitlist: null, admissionAcceptance: null },
          deadlineExpired: { waitlist: false, admissionAcceptance: false },
          waitlistStatus: "idle",
          waitlistError: "",
          acceptStatus: "idle",
          acceptError: "",
        });
      }
    }

    loadDecision();
  }, [pathname, account.applicationReviewed, account.complete]);

  async function joinWaitlist() {
    setDecisionState((current) => ({
      ...current,
      waitlistStatus: "joining",
      waitlistError: "",
    }));

    try {
      const response = await fetch("/api/decision", {
        method: "POST",
        cache: "no-store",
      });
      const data = await response.json();

      if (!response.ok) {
        if (data.code === "waitlist_deadline_passed") {
          setDecisionState((current) => ({
            ...current,
            deadlineExpired: {
              ...current.deadlineExpired,
              waitlist: true,
            },
          }));
        }
        throw new Error(data.error || "Couldn't join the waitlist.");
      }
      if (
        !data ||
        typeof data !== "object" ||
        typeof data.waitlisted !== "boolean" ||
        typeof data.participant !== "boolean"
      ) {
        throw new Error("The waitlist response was invalid.");
      }

      setDecisionState((current) => ({
        ...current,
        waitlisted: data.waitlisted,
        participant: data.participant,
        waitlistStatus: data.waitlisted ? "joined" : "idle",
        waitlistError: "",
      }));
    } catch (joinError) {
      console.error("Waitlist join failed:", joinError);
      setDecisionState((current) => ({
        ...current,
        waitlistStatus: "error",
        waitlistError:
          joinError instanceof Error
            ? joinError.message
            : "Couldn't join the waitlist.",
      }));
    }
  }

  async function acceptDecision() {
    setDecisionState((current) => ({
      ...current,
      acceptStatus: "accepting",
      acceptError: "",
    }));

    try {
      const response = await fetch("/api/decision/accept", {
        method: "POST",
        cache: "no-store",
      });
      const data = await response.json();

      if (!response.ok) {
        if (data.code === "admission_acceptance_deadline_passed") {
          setDecisionState((current) => ({
            ...current,
            deadlineExpired: {
              ...current.deadlineExpired,
              admissionAcceptance: true,
            },
          }));
        }
        throw new Error(data.error || "Couldn't accept your decision.");
      }
      if (!data || typeof data !== "object" || data.participant !== true) {
        throw new Error("The participant response was invalid.");
      }

      setDecisionState((current) => ({
        ...current,
        waitlisted: false,
        participant: true,
        acceptStatus: "accepted",
        acceptError: "",
      }));
      return true;
    } catch (acceptError) {
      console.error("Participant acceptance failed:", acceptError);
      setDecisionState((current) => ({
        ...current,
        acceptStatus: "error",
        acceptError:
          acceptError instanceof Error
            ? acceptError.message
            : "Couldn't accept your decision.",
      }));
      return false;
    }
  }

  return (
    <div
      key={pathname}
      className={isDecisionPage ? undefined : "portal-page-transition"}
    >
      <View
        {...(pathname === "/portal/decision"
          ? {
              decisionState,
              onJoinWaitlist: joinWaitlist,
              onAcceptDecision: acceptDecision,
            }
          : {})}
      />
    </div>
  );
}
