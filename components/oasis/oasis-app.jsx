"use client";

import { usePathname } from "next/navigation";
import OasisHome from "./home";
import OasisProfile from "./profile";
import OasisTeam from "./team";

const views = {
  "/": OasisHome,
  "/profile": OasisProfile,
  "/team": OasisTeam,
};

export default function OasisApp() {
  const pathname = usePathname() ?? "/";
  const currentPath = normalizePath(pathname);
  const pagePath =
    currentPath === "/oasis"
      ? "/"
      : currentPath.startsWith("/oasis/")
        ? currentPath.slice("/oasis".length)
        : currentPath;
  const View = views[pagePath] ?? OasisHome;

  return (
    <div key={pagePath} className="oasis-page-transition">
      <View />
    </div>
  );
}

function normalizePath(path) {
  const normalized = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return normalized || "/";
}
