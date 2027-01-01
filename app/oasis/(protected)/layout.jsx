import { headers } from "next/headers";
import { OasisSidebar } from "../../../components/oasis/sidebar";
import { OasisParticipantProvider } from "../../../components/oasis/participant";
import { OasisSignOutButton } from "../../../components/oasis/sign-out-button";
import {
  getCurrentOasisParticipant,
  getOasisPath,
} from "../../../lib/oasis-data";
import { getMainSiteHref } from "../../../lib/oasis-host";

export default async function OasisLayout({ children }) {
  const { profile: initialProfile, ...initialParticipant } =
    await getCurrentOasisParticipant();
  const requestHeaders = await headers();
  const hostname = requestHeaders.get("host");
  const teamHref = getOasisPath("/team", hostname);
  const portalSettingsHref = getMainSiteHref("/portal/settings", hostname);
  const pages = [
    {
      title: "Dashboard",
      href: getOasisPath("/", hostname),
    },
    {
      title: "Profile",
      href: getOasisPath("/profile", hostname),
    },
    {
      title: "Team",
      href: teamHref,
    },
  ];

  return (
    <OasisParticipantProvider
      initialParticipant={initialParticipant}
      initialProfile={initialProfile}
      portalSettingsHref={portalSettingsHref}
    >
      <div className="oasis-dashboard-layout">
        <div className="oasis-sidebar-stack">
          <OasisSidebar
            pages={pages}
            teamHref={teamHref}
          />
          <OasisSignOutButton />
        </div>
        <main className="oasis-main">{children}</main>
      </div>
    </OasisParticipantProvider>
  );
}
