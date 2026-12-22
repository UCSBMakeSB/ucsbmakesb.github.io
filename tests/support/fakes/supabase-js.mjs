// Fake of @supabase/supabase-js for the routes that talk to Supabase Auth
// directly (password-reset, settings). Only the auth surface they use exists.
import { addUser, db, publicUser } from "./db.mjs";

export function createClient() {
  let sessionUser = null;

  return {
    auth: {
      async signInWithPassword({ email, password }) {
        db.calls.push({ type: "signInWithPassword", email });
        const user = [...db.users.values()].find(
          (candidate) => candidate.email === String(email).toLowerCase(),
        );
        if (!user || user.password !== password) {
          return {
            data: { user: null, session: null },
            error: { message: "Invalid login credentials", code: "invalid_credentials", status: 400 },
          };
        }
        sessionUser = user;
        return { data: { user: publicUser(user), session: {} }, error: null };
      },

      async updateUser(attributes, options = {}) {
        if (!sessionUser) {
          return { data: null, error: { message: "Auth session missing!", status: 400 } };
        }
        if (attributes.password) {
          const failure = db.failures.get("auth.updateUser");
          if (failure) {
            db.failures.delete("auth.updateUser");
            return { data: null, error: failure };
          }
          sessionUser.password = attributes.password;
          db.calls.push({ type: "auth.updateUser.password", userId: sessionUser.id });
        }
        if (attributes.email) {
          const email = attributes.email.toLowerCase();
          const taken = [...db.users.values()].some(
            (candidate) => candidate.id !== sessionUser.id && candidate.email === email,
          );
          if (taken) {
            return {
              data: null,
              error: {
                message: "A user with this email address has already been registered",
                code: "email_exists",
                status: 422,
              },
            };
          }
          db.emailChanges.push({
            userId: sessionUser.id,
            email,
            redirectTo: options.emailRedirectTo,
          });
        }
        return { data: { user: publicUser(sessionUser) }, error: null };
      },

      async verifyOtp({ token_hash: tokenHash, type }) {
        const failure = db.failures.get("auth.verifyOtp");
        if (failure) {
          db.failures.delete("auth.verifyOtp");
          return { data: { user: null, session: null }, error: failure };
        }
        const entry = db.recoveryTokens.get(tokenHash);
        if (
          type !== "recovery" ||
          !entry ||
          entry.used ||
          entry.error ||
          !db.users.has(entry.userId)
        ) {
          return {
            data: { user: null, session: null },
            error: entry?.error ?? {
              message: "Invalid or expired recovery token",
              code: "otp_expired",
              status: 403,
            },
          };
        }
        entry.used = true;
        sessionUser = db.users.get(entry.userId);
        return {
          data: { user: publicUser(sessionUser), session: {} },
          error: null,
        };
      },

      async resetPasswordForEmail(email, options = {}) {
        if (db.failures.has("auth.resetPasswordForEmail")) {
          const error = db.failures.get("auth.resetPasswordForEmail");
          db.failures.delete("auth.resetPasswordForEmail");
          return { data: null, error };
        }
        // Real Supabase answers identically whether or not the account exists.
        db.resetRequests.push({ email, redirectTo: options.redirectTo });
        return { data: {}, error: null };
      },

      async resend({ type, email, options = {} }) {
        if (db.failures.has("auth.resend")) {
          const error = db.failures.get("auth.resend");
          db.failures.delete("auth.resend");
          return { data: null, error };
        }
        db.confirmationRequests.push({
          type,
          email: email.toLowerCase(),
          redirectTo: options.emailRedirectTo,
        });
        return { data: {}, error: null };
      },

      async signInWithOtp({ email, options = {} }) {
        const normalizedEmail = email.toLowerCase();
        db.otpRequests.push({
          email: normalizedEmail,
          redirectTo: options.emailRedirectTo,
        });
        const user = [...db.users.values()].find(
          (candidate) => candidate.email === normalizedEmail,
        );
        if (!user && options.shouldCreateUser !== false) {
          addUser({ email: normalizedEmail, confirmed: false });
        }
        return { data: {}, error: null };
      },

      async verifyOtp({ email, token, token_hash: tokenHash, type }) {
        if (tokenHash !== undefined) {
          const failure = db.failures.get("auth.verifyOtp");
          if (failure) {
            db.failures.delete("auth.verifyOtp");
            return { data: { user: null, session: null }, error: failure };
          }
          const entry = db.recoveryTokens.get(tokenHash);
          if (
            type !== "recovery" ||
            !entry ||
            entry.used ||
            entry.error ||
            !db.users.has(entry.userId)
          ) {
            return {
              data: { user: null, session: null },
              error: entry?.error ?? {
                message: "Invalid or expired recovery token",
                code: "otp_expired",
                status: 403,
              },
            };
          }
          entry.used = true;
          sessionUser = db.users.get(entry.userId);
          return {
            data: { user: publicUser(sessionUser), session: {} },
            error: null,
          };
        }

        const normalizedEmail = email.toLowerCase();
        const user = [...db.users.values()].find(
          (candidate) => candidate.email === normalizedEmail,
        );
        const codeWasSent = db.otpRequests.some(
          (request) => request.email === normalizedEmail,
        );
        if (type !== "email" || token !== "123456" || !user || !codeWasSent) {
          return {
            data: { user: null, session: null },
            error: { message: "Invalid or expired OTP", code: "otp_expired" },
          };
        }

        user.email_confirmed_at ??= new Date().toISOString();
        const accessToken = `access-token-${user.id}`;
        db.accessTokens.set(accessToken, user.id);
        return {
          data: {
            user: publicUser(user),
            session: {
              access_token: accessToken,
              refresh_token: `refresh-token-${user.id}`,
            },
          },
          error: null,
        };
      },
    },
  };
}
