import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getOasisParticipant, getOasisPath } from "../../../lib/oasis-data";
import { isProductionOasisHost } from "../../../lib/oasis-host";
import { getSupabaseServer } from "../../../lib/supabase-server";
import OasisLoginClient from "./login-client";

export default async function OasisLoginPage({ searchParams }) {
  const requestHeaders = await headers();
  const hostname = requestHeaders.get("host");
  const canResumeExistingSession = isProductionOasisHost(hostname);
  const supabase = await getSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    const participant = await getOasisParticipant(user.id);
    if (participant) redirect(getOasisPath("/", hostname));
  }

  const params = await searchParams;
  return (
    <OasisLoginClient
      canResumeExistingSession={canResumeExistingSession}
      initialMessage={
        params?.notice === "not_participant"
          ? "This account does not have access to OASIS. Sign in with an eligible participant account."
          : params?.notice === "session_unavailable"
            ? "We couldn't resume your existing session. Sign in with your email and password."
          : user
            ? "The signed-in account does not have access to OASIS. Sign in with an eligible participant account."
            : ""
      }
    />
  );
}
