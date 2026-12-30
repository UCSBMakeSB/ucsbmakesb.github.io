import { cookies } from "next/headers";
import LoginPageClient from "./login-client";

const RECOVERY_EMAIL_COOKIE = "makesb_recovery_email";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default async function LoginPage({ searchParams }) {
  const params = await searchParams;
  let initialEmail = "";

  if (params?.notice === "application_link") {
    const recoveryEmail = (await cookies())
      .get(RECOVERY_EMAIL_COOKIE)
      ?.value.trim().toLowerCase() ?? "";
    if (recoveryEmail.length <= 254 && EMAIL_PATTERN.test(recoveryEmail)) {
      initialEmail = recoveryEmail;
    }
  }

  return <LoginPageClient initialEmail={initialEmail} />;
}
