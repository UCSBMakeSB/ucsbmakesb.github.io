"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getSupabaseBrowser } from "../../lib/supabase-browser";
import { getPasswordError, PASSWORD_REQUIREMENTS } from "../../lib/password-policy.js";

export default function AuthPage() {
  const [email, setEmail] = useState("");
  const [confirmEmail, setConfirmEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [status, setStatus] = useState("loading");
  const [authState, setAuthState] = useState("checking");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const error = new URLSearchParams(window.location.search).get("error");
    if (error === "confirmation_failed") {
      setStatus("error");
      setMessage("We couldn't confirm your email. Please request a new confirmation email.");
    } else if (error === "missing_code") {
      setStatus("error");
      setMessage("That confirmation link is incomplete. Please request a new one.");
    } else if (error === "draft_claimed") {
      setStatus("error");
      setMessage("This application is already linked to an account. Sign in to continue.");
    } else if (error === "draft_expired") {
      setStatus("error");
      setMessage("Your saved application expired. Please start a new application.");
    } else if (error === "email_sync_failed") {
      setStatus("error");
      setMessage(
        "Your email was confirmed, but we couldn't sync your application. Please contact MakeSB support at team@makesb.org.",
      );
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function loadAuthState() {
      const { data: { user } } = await getSupabaseBrowser().auth.getUser();
      if (user) {
        window.location.replace("/portal");
        return;
      }

      if (active) setAuthState("signed-out");
      const recoveryEmail = new URLSearchParams(window.location.search).get("email");
      const response = await fetch("/api/apply/draft");
      const data = await response.json().catch(() => ({}));
      if (response.ok && active) {
        setEmail(data.email);
        setConfirmEmail(data.email);
        setStatus("idle");
      } else if (recoveryEmail && active) {
        const normalizedEmail = recoveryEmail.trim().toLowerCase();
        setEmail(normalizedEmail);
        setConfirmEmail(normalizedEmail);
        setStatus("idle");
      } else if (active) {
        setStatus("idle");
      }
    }

    loadAuthState().catch((error) => {
      if (active) {
        setStatus("error");
        setMessage(error.message);
      }
    });

    function handleConfirmation(event) {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type !== "makesb-auth-confirmed") return;
      setStatus("error");
      setMessage("Your email is confirmed. Sign in to continue your application.");
      window.setTimeout(() => window.location.replace("/login"), 1200);
    }

    window.addEventListener("message", handleConfirmation);

    return () => {
      active = false;
      window.removeEventListener("message", handleConfirmation);
    };
  }, []);

  async function signInWithProvidedCredentials(normalizedEmail) {
    try {
      const { data, error } =
        await getSupabaseBrowser().auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
      return !error && Boolean(data.session);
    } catch (error) {
      console.error("Existing account sign-in failed:", error);
      return false;
    }
  }

  async function claimDraftAndContinue({ existingAccount = false } = {}) {
    const claimResponse = await fetch("/api/apply/claim-draft", {
      method: "POST",
    });
    const claimData = await claimResponse.json().catch(() => ({}));

    if (!claimResponse.ok) {
      setStatus("error");
      setMessage(claimData.error || "We couldn't finish creating your application.");
      return;
    }

    if (existingAccount) {
      window.location.replace("/portal?notice=from_auth&linked=1");
      return;
    }

    window.location.replace("/portal/application");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();

    if (normalizedEmail !== confirmEmail.trim().toLowerCase()) {
      setStatus("error");
      setMessage("Email addresses do not match.");
      return;
    }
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

    try {
      const preflightResponse = await fetch("/api/auth/prepare-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      const preflight = await preflightResponse.json().catch(() => ({}));

      if (!preflightResponse.ok) {
        setStatus("error");
        setMessage(preflight.error || "Couldn't check your application status.");
        return;
      }
      if (preflight.code === "no_application") {
        if (await signInWithProvidedCredentials(normalizedEmail)) {
          window.location.replace("/portal?notice=from_auth");
          return;
        }
        window.alert(
          "If this email has an application, we'll help you continue. Otherwise, please start an application first.",
        );
        window.location.replace("/apply");
        return;
      }
      if (preflight.code === "application_exists") {
        if (await signInWithProvidedCredentials(normalizedEmail)) {
          window.location.replace("/portal?notice=from_auth");
          return;
        }
        window.location.replace("/login");
        return;
      }
      const { data, error } = await getSupabaseBrowser().auth.signUp({
        email: normalizedEmail,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });

      if (error) {
        if (error.message.toLowerCase().includes("already")) {
          if (await signInWithProvidedCredentials(normalizedEmail)) {
            await claimDraftAndContinue({ existingAccount: true });
            return;
          }
          setStatus("error");
          setMessage("An account already exists for this email. Sign in instead.");
          return;
        }
        setStatus("error");
        setMessage(error.message);
        return;
      }

      // For an email that already has a confirmed account, Supabase returns no
      // error and sends no email, only a user with no identities.
      if (data.user?.identities?.length === 0) {
        if (await signInWithProvidedCredentials(normalizedEmail)) {
          await claimDraftAndContinue({ existingAccount: true });
          return;
        }
        setStatus("error");
        setMessage(
          "An account already exists for this email. Sign in and we'll add your saved application to it.",
        );
        return;
      }

      if (!data.session) {
        setStatus("success");
        setMessage(
          "Your account was created. Check your email to confirm your account. We will continue your application after confirmation.",
        );
        return;
      }

      await claimDraftAndContinue();
    } catch (error) {
      console.error("Signup failed:", error);
      setStatus("error");
      setMessage("We couldn't create your account. Please try again.");
    }
  }

  if (authState === "checking" || status === "loading") {
    return (
      <main className="auth-page">
        <section className="auth-card" aria-busy="true">
          <p>Loading your application...</p>
        </section>
      </main>
    );
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="signup-title">
        <p className="auth-eyebrow">MakeSB 2027 / Create account</p>
        <h1 id="signup-title">Secure your application</h1>
        <p className="auth-intro">
          Create an account to save your application and finish it in the portal.
        </p>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="auth-field" htmlFor="signup-email">
            <span>Email</span>
            <input
              id="signup-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>

          <label className="auth-field" htmlFor="signup-confirm-email">
            <span>Confirm email</span>
            <input
              id="signup-confirm-email"
              type="email"
              autoComplete="email"
              value={confirmEmail}
              onChange={(event) => setConfirmEmail(event.target.value)}
              required
            />
          </label>

          <label className="auth-field" htmlFor="signup-password">
            <span>Password</span>
            <input
              id="signup-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-describedby="signup-password-help"
              required
            />
          </label>

          <p className="auth-password-help" id="signup-password-help">
            {PASSWORD_REQUIREMENTS}
          </p>

          <label className="auth-field" htmlFor="signup-confirm-password">
            <span>Confirm password</span>
            <input
              id="signup-confirm-password"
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
            {status === "submitting" ? "Creating account..." : "Create account"}
          </button>

          {message && (
            <p className="auth-message" data-status={status} role="alert">
              {message}
            </p>
          )}
        </form>

        <p className="auth-footer">
          Already have an account? <Link href="/login">Sign in</Link>
        </p>
        <p className="auth-footer">
          Need to recover your application or request a new confirmation link?{" "}
          <Link href="/auth/recover">Recover your Application</Link>
        </p>
      </section>
    </main>
  );
}
