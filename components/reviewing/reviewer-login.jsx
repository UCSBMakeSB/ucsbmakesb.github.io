"use client";

import { useState } from "react";

export default function ReviewerLogin({ onVerified }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState("email");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function sendCode(event) {
    event?.preventDefault();
    setPending(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/review/auth/send-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ email }),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Couldn't send the verification email.");
      }

      setEmail(email.trim());
      setCode("");
      setStep("code");
      setMessage(result.message || "A six-digit verification code was sent.");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Couldn't send the verification email.",
      );
    } finally {
      setPending(false);
    }
  }

  async function verifyCode(event) {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/review/auth/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ email, code }),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Couldn't verify the code.");
      }

      onVerified({
        accessToken: result.accessToken,
        reviewer: result.reviewer,
      });
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Couldn't verify the code.",
      );
    } finally {
      setPending(false);
    }
  }

  function changeEmail() {
    setStep("email");
    setCode("");
    setError("");
    setMessage("");
  }

  return (
    <main className="reviewer-login-page">
      <section className="reviewer-login-card" aria-labelledby="reviewer-login-title">
        <p className="decisions-eyebrow">MakeSB 2027 / JUDGING</p>
        <h1 id="reviewer-login-title" className="reviewer-login-title">
          Reviewer verification
        </h1>
        <p className="reviewer-login-copy">
          {step === "email"
            ? "Enter the email address associated with your verified reviewer account."
            : `Enter the six-digit code sent to ${email}.`}
        </p>

        {step === "email" ? (
          <form className="reviewer-login-form" onSubmit={sendCode}>
            <label className="reviewer-login-label" htmlFor="reviewer-email">
              Reviewer email
            </label>
            <input
              id="reviewer-email"
              className="reviewer-login-input"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              maxLength={254}
              disabled={pending}
            />
            <button
              className="reviewer-login-submit"
              type="submit"
              disabled={pending}
            >
              {pending ? "Sending…" : "Confirm"}
            </button>
          </form>
        ) : (
          <form className="reviewer-login-form" onSubmit={verifyCode}>
            <label className="reviewer-login-label" htmlFor="reviewer-code">
              Six-digit code
            </label>
            <input
              id="reviewer-code"
              className="reviewer-login-input reviewer-login-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              required
              disabled={pending}
              aria-describedby="reviewer-code-help"
            />
            <p id="reviewer-code-help" className="reviewer-login-help">
              Codes expire. If this one does not work, request a new email.
            </p>
            <button
              className="reviewer-login-submit"
              type="submit"
              disabled={pending || code.length !== 6}
            >
              {pending ? "Verifying…" : "Verify and continue"}
            </button>
            <div className="reviewer-login-actions">
              <button
                type="button"
                className="reviewer-login-link"
                onClick={() => void sendCode()}
                disabled={pending}
              >
                {pending ? "Sending…" : "Send a new code"}
              </button>
              <button
                type="button"
                className="reviewer-login-link"
                onClick={changeEmail}
                disabled={pending}
              >
                Change email
              </button>
            </div>
          </form>
        )}

        {error && (
          <p className="reviewer-login-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="reviewer-login-message" role="status">
            {message}
          </p>
        )}
      </section>
    </main>
  );
}
