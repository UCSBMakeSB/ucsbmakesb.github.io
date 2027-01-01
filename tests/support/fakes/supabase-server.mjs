// Fake of lib/supabase-server.js. Same exports, backed by the in-memory db.
import { createAdminClient, db, publicUser } from "./db.mjs";
import { createClient } from "./supabase-js.mjs";

let admin;

export function getSupabaseAdmin() {
  admin ??= createAdminClient();
  return admin;
}

export function getSupabaseReviewerAuthClient() {
  return createClient();
}

export async function getSupabaseServer() {
  return {
    auth: {
      async getUser() {
        const user = db.users.get(db.currentUserId);
        return {
          data: { user: db.authUserError ? null : publicUser(user) },
          error: db.authUserError || (user
            ? null
            : {
                name: "AuthSessionMissingError",
                message: "Auth session missing!",
                status: 400,
              }),
        };
      },
      async refreshSession() {
        const user = db.users.get(db.currentUserId);
        if (!user) {
          return {
            data: { session: null, user: null },
            error: { name: "AuthSessionMissingError" },
          };
        }
        db.calls.push({ type: "auth.refreshSession", id: user.id });
        return {
          data: {
            session: { user: publicUser(user) },
            user: publicUser(user),
          },
          error: null,
        };
      },
      async exchangeCodeForSession(code) {
        const entry = db.codes.get(code);
        if (!entry) return { data: null, error: { message: "invalid or expired code" } };
        if (entry.error) return { data: null, error: entry.error };
        db.currentUserId = entry.userId;
        return { data: { session: {} }, error: null };
      },
    },
  };
}
