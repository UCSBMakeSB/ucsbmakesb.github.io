"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabaseBrowser } from "../../lib/supabase-browser";
import { ApplicationMissingNotice, usePortalAccount } from "./account";
import { PortalNavLink, usePortalPath } from "./navigation";

export function PortalSidebar({ pages }) {
  const pathname = usePortalPath();
  const { account, applicationMissing } = usePortalAccount();
  const shouldShowDecision = account.applicationReviewed || account.complete;
  const [decisionNav, setDecisionNav] = useState(() => ({
    visible: shouldShowDecision,
    phase: "visible",
  }));
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [error, setError] = useState("");
  const missingApplicationDialog = useRef(null);

  useEffect(() => {
    setDecisionNav((current) => {
      if (shouldShowDecision && !current.visible) {
        return { visible: true, phase: "entering" };
      }
      if (!shouldShowDecision && current.visible) {
        return { ...current, phase: "exiting" };
      }
      return current;
    });

    const timer = window.setTimeout(() => {
      setDecisionNav((current) => {
        if (shouldShowDecision && current.phase === "entering") {
          return { visible: true, phase: "visible" };
        }
        if (!shouldShowDecision && current.phase === "exiting") {
          return { visible: false, phase: "hidden" };
        }
        return current;
      });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [shouldShowDecision]);

  async function handleSignOut() {
    setIsSigningOut(true);
    setError("");

    try {
      const { error: signOutError } = await getSupabaseBrowser().auth.signOut();
      if (signOutError) {
        console.error("Sign out failed:", signOutError);
        setError("We couldn't sign you out. Please try again.");
        setIsSigningOut(false);
        return;
      }

      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      window.location.replace("/");
    } catch (signOutError) {
      console.error("Sign out failed:", signOutError);
      setError("We couldn't sign you out. Please try again.");
      setIsSigningOut(false);
    }
  }

  return (
    <aside className="portal-sidebar" aria-label="Portal navigation">
      <div>
        <nav>
          {pages
            .filter((page) => {
              if (
                page.href === "/portal/application" &&
                account.applicationReviewed
              ) {
                return false;
              }
              if (page.href === "/portal/decision") {
                return decisionNav.visible;
              }
              return true;
            })
            .map((page) => {
            const isSelected = pathname === page.href;
            const decisionClass =
              page.href === "/portal/decision"
                ? ` portal-decision-nav-${decisionNav.phase}`
                : "";
            return (
              <PortalNavLink
                key={page.title + page.href}
                href={page.href}
                aria-current={isSelected ? "page" : undefined}
                className={`portal-nav-link${isSelected ? " portal-selected" : ""}${decisionClass}`}
                onClick={(event) => {
                  if (applicationMissing && !isSelected) {
                    event.preventDefault();
                    if (!missingApplicationDialog.current?.open) {
                      missingApplicationDialog.current?.showModal();
                    }
                  }
                }}
              >
                {page.title} {isSelected && <span aria-hidden="true">→</span>}
              </PortalNavLink>
            );
          })}
        </nav>
        <a className="portal-back-link" href="/">
          ← Back to MakeSB
        </a>
      </div>
      <div className="portal-sidebar-footer">
        {error && (
          <p className="portal-sidebar-error" role="alert">
            {error}
          </p>
        )}
        <button
          className="portal-sign-out"
          type="button"
          onClick={handleSignOut}
          disabled={isSigningOut}
        >
          {isSigningOut ? "Signing out..." : "Sign out"}
        </button>
      </div>
      <dialog
        className="portal-missing-application-dialog"
        ref={missingApplicationDialog}
        aria-labelledby="missing-application-title"
        aria-describedby="missing-application-description"
      >
        <h2 id="missing-application-title">No matching application found</h2>
        <p id="missing-application-description">
          <ApplicationMissingNotice />
        </p>
        <div className="portal-missing-application-actions">
          <form method="dialog">
            <button className="portal-button" autoFocus>
              Close
            </button>
          </form>
        </div>
      </dialog>
    </aside>
  );
}
