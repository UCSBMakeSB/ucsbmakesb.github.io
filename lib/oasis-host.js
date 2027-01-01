function normalizeHostname(hostname) {
  return String(hostname ?? "")
    .toLowerCase()
    .replace(/:\d+$/, "");
}

export function isOasisHost(hostname) {
  const normalizedHostname = normalizeHostname(hostname);
  return (
    normalizedHostname === "oasis.makesb.org" ||
    normalizedHostname === "oasis.localhost"
  );
}

export function isProductionOasisHost(hostname) {
  return normalizeHostname(hostname) === "oasis.makesb.org";
}

export function getOasisPath(pathname, hostname) {
  const path = pathname.startsWith("/") ? pathname : `/${pathname}`;
  if (isOasisHost(hostname)) return path;
  return path === "/" ? "/oasis" : `/oasis${path}`;
}
