"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getSupabaseBrowser } from "../../lib/supabase-browser";

const NOTICES = {
  confirm_link:
    "Your email address is confirmed. Sign in with the email and password you chose to continue your application.",
  reset_link:
    "That password reset link was opened in a different browser or has expired. Use \"Forgot your password?\" below to get a new one.",
  application_link:
    "To link your application, sign in to your account.",
};

function getSafeNextPath(notice) {
  if (typeof window === "undefined") return "/portal";

  const next = new URLSearchParams(window.location.search).get("next");
  const safeNext = next?.startsWith("/") && !next.startsWith("//")
    ? next
    : "/portal";
  const destination = new URL(safeNext, window.location.origin);
  if (destination.origin !== window.location.origin) {
    return notice
      ? `/portal?notice=${encodeURIComponent(notice)}`
      : "/portal";
  }
  destination.searchParams.delete("linked");
  if (notice) destination.searchParams.set("notice", notice);
  else destination.searchParams.delete("notice");
  return `${destination.pathname}${destination.search}${destination.hash}`;
}

export default function LoginPageClient({ initialEmail }) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [resetMode, setResetMode] = useState(false);
  const [status, setStatus] = useState("idle");
  const [message, setMessage] = useState("");
  const emailLocked = Boolean(initialEmail);

  useEffect(() => {
    const notice = new URLSearchParams(window.location.search).get("notice");
    if (NOTICES[notice]) {
      setStatus("success");
      setMessage(NOTICES[notice]);
    }
    if (notice === "application_link") {
      fetch("/api/auth/recover/login-context", { method: "POST" })
        .then((response) => {
          if (!response.ok) {
            throw new Error("Couldn't clear the temporary recovery email.");
          }
        })
        .catch((error) => {
          console.error("Application login email prefill failed:", error);
        });
    }
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setStatus("submitting");
    setMessage("");

    try {
      const { error } = await getSupabaseBrowser().auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        setStatus("error");
        setMessage(
          error.code === "email_not_confirmed" ? (
            <>
              Your email isn't confirmed yet. Open the link we emailed you, or{" "}
              <a href="/auth/recover">request a new one</a>.
            </>
          ) : (
            "Email or password is incorrect. Please try again."
          ),
        );
        return;
      }

      // Link a saved application to this account by its confirmed email. This
      // is what completes sign-up for someone who confirmed in a different
      // browser. A 404/409 just means there is nothing to link.
      let linkedApplication = false;
      try {
        const claimResponse = await fetch("/api/apply/claim-draft", {
          method: "POST",
        });
        linkedApplication = claimResponse.ok;
      } catch (claimError) {
        console.error("Application draft claim after sign-in failed:", claimError);
      }

      window.location.replace(
        getSafeNextPath(linkedApplication ? "link" : null),
      );
    } catch (error) {
      console.error("Login failed:", error);
      setStatus("error");
      setMessage("We couldn't sign you in. Please try again.");
    }
  }

  async function handleResetRequest(event) {
    event.preventDefault();
    setStatus("submitting");
    setMessage("");

    try {
      const response = await fetch("/api/auth/password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setStatus("error");
        setMessage(data.error || "We couldn't process your request. Please try again.");
        return;
      }
      setStatus("success");
      setMessage(data.message);
    } catch (error) {
      console.error("Password reset request failed:", error);
      setStatus("error");
      setMessage("We couldn't process your request. Please try again.");
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="login-title">
        <p className="auth-eyebrow">MakeSB 2027 / Portal</p>
        <h1 id="login-title">Sign in</h1>
        <p className="auth-intro">
          Sign in to continue working on your MakeSB application.
        </p>

        <form
          className="auth-form"
          onSubmit={resetMode ? handleResetRequest : handleSubmit}
        >
          <label className="auth-field" htmlFor="login-email">
            <span>Email</span>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              readOnly={emailLocked}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>

          {!resetMode && (
            <label className="auth-field" htmlFor="login-password">
              <span>Password</span>
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
          )}

          <button
            className="auth-submit"
            type="submit"
            disabled={status === "submitting"}
          >
            {status === "submitting"
              ? resetMode
                ? "Sending link..."
                : "Signing in..."
              : resetMode
                ? "Send reset link"
                : "Sign in"}
          </button>

          {message && (
            <p className="auth-message" role="alert">
              {message}
            </p>
          )}
        </form>

        <p className="auth-footer">
          <button
            className="auth-text-button"
            type="button"
            onClick={() => {
              setResetMode((current) => !current);
              setStatus("idle");
              setMessage("");
            }}
          >
            {resetMode ? "Back to sign in" : "Forgot your password?"}
          </button>
        </p>
        <p className="auth-footer">
          Need to recover your application or request a new confirmation link?{" "}
          <Link href="/auth/recover">Recover your Application</Link>
        </p>
      </section>
    </main>
  );
}
