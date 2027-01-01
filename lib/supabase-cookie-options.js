const ROOT_DOMAIN = "makesb.org";

export function getSupabaseCookieOptions(hostname) {
  const normalizedHostname = String(hostname ?? "")
    .toLowerCase()
    .replace(/:\d+$/, "");

  if (
    normalizedHostname === ROOT_DOMAIN ||
    normalizedHostname.endsWith(`.${ROOT_DOMAIN}`)
  ) {
    return { domain: `.${ROOT_DOMAIN}` };
  }

  return undefined;
}
