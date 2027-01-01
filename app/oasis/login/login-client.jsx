"use client";

import { useState } from "react";
import { isOasisHost } from "../../../lib/oasis-host";
import { getSupabaseBrowser } from "../../../lib/supabase-browser";

function getOasisHomePath() {
  return isOasisHost(window.location.hostname) ? "/" : "/oasis";
}

export default function OasisLoginClient({
  canResumeExistingSession,
  initialMessage,
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("idle");
  const [message, setMessage] = useState(initialMessage);

  async function handleSubmit(event) {
    event.preventDefault();
    setStatus("submitting");
    setMessage("");

    let supabase;
    let signedIn = false;

    try {
      supabase = getSupabaseBrowser();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) {
        setStatus("error");
        setMessage(
          signInError.code === "email_not_confirmed"
            ? "Confirm your email address before signing in."
            : "Email or password is incorrect. Please try again.",
        );
        return;
      }
      signedIn = true;

      const response = await fetch("/api/oasis/participant", {
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));

      if (response.status === 403) {
        const { error: signOutError } = await supabase.auth.signOut();
        signedIn = false;
        if (signOutError) {
          console.error("OASIS rejected-user sign-out failed:", signOutError);
        }
        setStatus("error");
        setMessage("This account does not have access to OASIS.");
        return;
      }

      if (!response.ok) {
        throw new Error(data.error || "Couldn't verify participant access.");
      }
      if (
        !data.participant ||
        typeof data.participant.id !== "string" ||
        typeof data.participant.userId !== "string"
      ) {
        throw new Error("The participant response was invalid.");
      }

      window.location.replace(getOasisHomePath());
    } catch (error) {
      console.error("OASIS sign-in failed:", error);
      if (signedIn && supabase) {
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) {
          console.error("OASIS unverified-session sign-out failed:", signOutError);
        }
      }
      setStatus("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "We couldn't verify your OASIS access. Please try again.",
      );
    }
  }

  return (
    <main className="oasis-page">
      <section className="oasis-card" aria-labelledby="oasis-login-title">
        <h1 id="oasis-login-title">Sign in</h1>
        <p className="oasis-intro">
          OASIS is available to confirmed MakeSB participants.
        </p>

        <form className="oasis-form" onSubmit={handleSubmit}>
          <label className="oasis-field" htmlFor="oasis-login-email">
            <span>Email</span>
            <input
              id="oasis-login-email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>

          <label className="oasis-field" htmlFor="oasis-login-password">
            <span>Password</span>
            <input
              id="oasis-login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>

          <button
            className="oasis-submit"
            type="submit"
            disabled={status === "submitting"}
          >
            {status === "submitting" ? "Signing in..." : "Sign in"}
          </button>

          {message && (
            <p className="oasis-message" role="alert">
              {message}
            </p>
          )}
        </form>

        {canResumeExistingSession && (
          <p>
            <a className="oasis-session-link" href="https://makesb.org/api/oasis/session">
              Continue with your existing MakeSB session
            </a>
          </p>
        )}
      </section>
    </main>
  );
}
