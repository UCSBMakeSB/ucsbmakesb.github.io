"use client";

import { useEffect } from "react";

export function ExpiredConfirmationRedirect() {
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const fragment = new URLSearchParams(
      window.location.hash.replace(/^#/, ""),
    );
    const error =
      query.get("error") ?? fragment.get("error");
    const errorCode =
      query.get("error_code") ?? fragment.get("error_code");

    if (error === "access_denied" || errorCode === "otp_expired") {
      window.location.replace("/auth/recover?notice=link_expired");
    }
  }, []);

  return null;
}
