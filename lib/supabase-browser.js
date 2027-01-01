import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseCookieOptions } from "./supabase-cookie-options";

let client;

export function getSupabaseBrowser() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY environment variable.",
    );
  }

  client ??= createBrowserClient(url, key, {
    cookieOptions: getSupabaseCookieOptions(
      typeof window === "undefined" ? "" : window.location.hostname,
    ),
  });
  return client;
}
