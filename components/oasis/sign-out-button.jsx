"use client";

import { useState } from "react";
import { getSupabaseBrowser } from "../../lib/supabase-browser";

export function OasisSignOutButton() {
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [error, setError] = useState("");

  async function handleSignOut() {
    setIsSigningOut(true);
    setError("");

    try {
      const { error: signOutError } =
        await getSupabaseBrowser().auth.signOut();
      if (signOutError) {
        console.error("OASIS sign out failed:", signOutError);
        setError("We couldn't sign you out. Please try again.");
        setIsSigningOut(false);
        return;
      }

      window.location.replace(
        window.location.hostname === "oasis.makesb.org"
          ? "https://makesb.org/"
          : "/",
      );
    } catch (signOutError) {
      console.error("OASIS sign out failed:", signOutError);
      setError("We couldn't sign you out. Please try again.");
      setIsSigningOut(false);
    }
  }

  return (
    <div className="oasis-sign-out-wrap">
      {error && (
        <p className="oasis-sign-out-error" role="alert">
          {error}
        </p>
      )}
      <button
        className="oasis-sign-out"
        type="button"
        onClick={handleSignOut}
        disabled={isSigningOut}
      >
        {isSigningOut ? "Signing out..." : "Sign out"}
      </button>
    </div>
  );
}
