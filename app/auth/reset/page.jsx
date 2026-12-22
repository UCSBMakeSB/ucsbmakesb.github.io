"use client";

import { useEffect, useState } from "react";
import { getPasswordError, PASSWORD_REQUIREMENTS } from "../../../lib/password-policy.js";

export default function ResetPasswordPage() {
  const [tokenHash, setTokenHash] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [status, setStatus] = useState("checking");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const nextTokenHash = fragment.get("token_hash");
    const type = fragment.get("type");

    if (!nextTokenHash || type !== "recovery") {
      setStatus("error");
      setMessage("This password reset link is invalid or has expired.");
      return;
    }

    setTokenHash(nextTokenHash);
    setStatus("ready");
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    const passwordError = getPasswordError(password);
    if (passwordError) {
      setStatus("error");
      setMessage(passwordError);
      return;
    }
    if (password !== confirmPassword) {
      setStatus("error");
      setMessage("Passwords do not match.");
      return;
    }

    setStatus("submitting");
    setMessage("");
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${window.location.search}`,
    );
    try {
      const response = await fetch("/api/auth/password-reset/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tokenHash,
          password,
          confirmPassword,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (
          data.code === "reset_link_invalid" ||
          data.code === "reset_verification_failed" ||
          data.code === "reset_update_failed"
        ) {
          setTokenHash("");
        }
        setStatus("error");
        setMessage(
          data.error || "We couldn't update your password. Please try again.",
        );
        return;
      }

      setTokenHash("");
      setStatus("success");
      setMessage("Your password has been updated. Redirecting to sign in...");
      window.setTimeout(() => window.location.replace("/login"), 1200);
    } catch (error) {
      console.error("Password reset failed:", error);
      setTokenHash("");
      setStatus("error");
      setMessage(
        "We couldn't confirm the reset. Reopen the email link or request a new one.",
      );
    }
  }

  if (status === "checking") {
    return (
      <main className="auth-page">
        <section className="auth-card" aria-busy="true">
          <p>Checking your password reset link...</p>
        </section>
      </main>
    );
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="reset-title">
        <p className="auth-eyebrow">MakeSB 2027 / Account recovery</p>
        <h1 id="reset-title">Set a new password</h1>
        <p className="auth-intro">
          Choose a new password for your MakeSB portal account.
        </p>

        {status === "error" && (
          <p className="auth-message" role="alert">{message}</p>
        )}

        {tokenHash && status !== "success" ? (
          <form className="auth-form" onSubmit={handleSubmit}>
            <label className="auth-field" htmlFor="reset-password">
              <span>New password</span>
              <input
                id="reset-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-describedby="reset-password-help"
                required
              />
            </label>
            <p className="auth-password-help" id="reset-password-help">
              {PASSWORD_REQUIREMENTS}
            </p>
            <label className="auth-field" htmlFor="reset-confirm-password">
              <span>Confirm password</span>
              <input
                id="reset-confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
            </label>
            <button
              className="auth-submit"
              type="submit"
              disabled={status === "submitting"}
            >
              {status === "submitting" ? "Updating password..." : "Update password"}
            </button>
          </form>
        ) : null}

        {status === "success" && (
          <p className="auth-success" role="status">{message}</p>
        )}

        {status === "error" && !tokenHash && (
          <p className="auth-footer">
            Return to <a href="/login">sign in</a> to request a new reset link.
          </p>
        )}
      </section>
    </main>
  );
}
