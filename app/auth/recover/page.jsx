"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getSupabaseBrowser } from "../../../lib/supabase-browser";

export default function RecoverPage() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState("loading");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState(null);
  const [newConfirmationSent, setNewConfirmationSent] = useState(false);
  const [showExpiredDialog, setShowExpiredDialog] = useState(false);
  const expiredDialog = useRef(null);

  useEffect(() => {
    let active = true;
    const notice = new URLSearchParams(window.location.search).get("notice");
    const fragment = new URLSearchParams(
      window.location.hash.replace(/^#/, ""),
    );
    // A re-sent confirmation link returns its session in the fragment, which
    // the callback route can't see. The email is confirmed, so just sign in.
    if (fragment.has("access_token")) {
      window.location.replace("/login?notice=confirm_link");
      return;
    }
    const fragmentExpired =
      fragment.get("error_code") === "otp_expired" ||
      fragment.get("error") === "access_denied";
    const expiredConfirmation =
      notice === "link_expired" || fragmentExpired;

    if (expiredConfirmation) {
      setStatus("error");
      setShowExpiredDialog(true);
      setMessage(
        <>
          This link has expired or was already used. If you already confirmed
          your email, <a href="/login">sign in</a>. Otherwise, enter your email
          above to get a new link.
        </>,
      );
    } else if (notice === "incomplete_link") {
      setStatus("error");
      setMessage(
        "This confirmation request is incomplete. Please request a new confirmation email.",
      );
    }

    async function routeSignedInUser(user) {
      try {
        const response = await fetch("/api/auth/recover", { method: "GET" });
        const data = await response.json().catch(() => ({}));
        if (!active) return;

        if (!response.ok) {
          setStatus("error");
          setMessage(
            data.error || "We couldn't check your application right now. Please try again.",
          );
          return;
        }

        if (["logged_in", "no_application", "draft_ready"].includes(data.code)) {
          if (typeof data.redirectTo !== "string") {
            setStatus("error");
            setMessage("We couldn't check your application right now. Please try again.");
            return;
          }
          window.location.replace(data.redirectTo);
          return;
        }

        setEmail(user.email || "");
        if (data.code === "draft_active") {
          setResult(data);
          setStatus("success");
          return;
        }
        if (data.code === "draft_expired") {
          await sendRecoveryRequest(user.email || "");
          return;
        }

        setStatus("error");
        setMessage(
          data.error || "We couldn't check your application right now. Please try again.",
        );
      } catch (error) {
        if (!active) return;
        console.error("Signed-in recovery check failed:", error);
        setStatus("error");
        setMessage("We couldn't check your application right now. Please try again.");
      }
    }

    getSupabaseBrowser()
      .auth.getUser()
      .then(({ data: { user } }) => {
        if (!active) return;
        if (user && !expiredConfirmation) {
          routeSignedInUser(user);
          return;
        }
        if (notice !== "incomplete_link" && !expiredConfirmation) {
          setStatus("idle");
        }
      })
      .catch((error) => {
        if (!active) return;
        console.error("Recovery session lookup failed:", error);
        setStatus("error");
        setMessage("We couldn't check your login status. Please try again.");
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (showExpiredDialog && !expiredDialog.current?.open) {
      expiredDialog.current?.showModal();
    }
  }, [showExpiredDialog]);

  async function sendRecoveryRequest(
    recoveryEmail = email,
    { resendConfirmation = false } = {},
  ) {
    setStatus("submitting");
    setMessage("");
    setResult(null);
    setNewConfirmationSent(false);

    try {
      const body = { email: recoveryEmail };
      if (resendConfirmation) body.resendConfirmation = true;

      const response = await fetch("/api/auth/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setStatus("error");
        setMessage(data.error || "Couldn't process the recovery request.");
        return;
      }

      setResult(data);
      setNewConfirmationSent(
        data.code === "draft_active" && resendConfirmation,
      );
      if (data.code === "logged_in") {
        window.location.replace("/portal");
        return;
      }
      if (data.code === "draft_ready") {
        window.location.replace(data.redirectTo);
        return;
      }
      if (data.code === "create_account") {
        window.location.replace(data.redirectTo);
        return;
      }
      if (data.code === "account_found") {
        window.location.replace(data.redirectTo);
        return;
      }
      if (data.code === "no_application") {
        window.location.replace(data.redirectTo);
        return;
      }
      setStatus("success");
    } catch {
      setStatus("error");
      setMessage("Couldn't reach the server. Check your connection and try again.");
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    await sendRecoveryRequest();
  }

  if (status === "loading") {
    return (
      <main className="auth-page">
        <section className="auth-card" aria-busy="true">
          <p role="status" aria-live="polite">
            Checking your login status
            <span className="auth-loading-ellipsis" aria-hidden="true">
              <span>.</span>
              <span>.</span>
              <span>.</span>
            </span>
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="recover-title">
        <p className="auth-eyebrow">MakeSB 2027 / Application recovery</p>
        <h1 id="recover-title">Find your application</h1>
        <p className="auth-intro">
          Enter the email address you used to apply.
        </p>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="auth-field" htmlFor="recovery-email">
            <span>Email</span>
            <input
              id="recovery-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>

          <button
            type="submit"
            className="auth-submit"
            disabled={status === "submitting"}
          >
            {status === "submitting" ? "Checking..." : "Find application"}
          </button>
        </form>

        {status === "error" && (
          <p className="auth-message" role="alert">{message}</p>
        )}

        {result?.code === "not_found" && (
          <div className="auth-recovery-result">
            <p className="auth-message" role="status">
              No matching application or saved draft was found for this email.
            </p>
            <p className="auth-footer">
              <Link href="/apply">Start a new application</Link>
            </p>
          </div>
        )}

        {result?.code === "account_found" && (
          <div className="auth-recovery-result">
            <p className="auth-success" role="status">
              A valid account was found for this email.
            </p>
            <p className="auth-footer">
              <Link href="/login">Go to sign in</Link>
            </p>
          </div>
        )}

        {result?.code === "draft_active" && (
          <div className="auth-recovery-result">
            <p className="auth-success" role="status">
              {newConfirmationSent
                ? "A new confirmation email has been sent."
                : "The confirmation email you already received is still valid."}{" "}
              Check your inbox and spam/junk folders.
            </p>
            <p className="auth-footer">
              <button
                type="button"
                className="auth-text-button"
                disabled={status === "submitting"}
                onClick={() =>
                  sendRecoveryRequest(email, { resendConfirmation: true })
                }
              >
                Send a new confirmation email
              </button>
            </p>
          </div>
        )}

        {result?.code === "draft_expired" && (
          <div className="auth-recovery-result">
            <p className="auth-success" role="status">
              A new confirmation email was sent. Check your inbox and
              spam/junk folders, then open it on this device within five days.
            </p>
          </div>
        )}
      </section>
      {showExpiredDialog && (
        <dialog
          className="auth-expired-dialog"
          ref={expiredDialog}
          aria-labelledby="expired-link-title"
          aria-describedby="expired-link-description"
        >
          <h2 id="expired-link-title">Confirmation link expired</h2>
          <p id="expired-link-description">
            This confirmation link has expired. Please request a new one at{" "}
            <Link href="/auth/recover">/auth/recover</Link>.
          </p>
          <form method="dialog">
            <button className="auth-submit" autoFocus>
              Close
            </button>
          </form>
        </dialog>
      )}
    </main>
  );
}
