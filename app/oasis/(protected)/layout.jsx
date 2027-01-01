import { headers } from "next/headers";
import { OasisSidebar } from "../../../components/oasis/sidebar";
import { OasisParticipantProvider } from "../../../components/oasis/participant";
import { OasisSignOutButton } from "../../../components/oasis/sign-out-button";
import {
  getCurrentOasisParticipant,
  getOasisPath,
} from "../../../lib/oasis-data";

export default async function OasisLayout({ children }) {
  const initialParticipant = await getCurrentOasisParticipant();
  const requestHeaders = await headers();
  const teamHref = getOasisPath("/team", requestHeaders.get("host"));
  const pages = [
    {
      title: "Dashboard",
      href: getOasisPath("/", requestHeaders.get("host")),
    },
    {
      title: "Team",
      href: teamHref,
    },
    {
      title: "Profile",
      href: getOasisPath("/profile", requestHeaders.get("host")),
    },
  ];

  return (
    <OasisParticipantProvider initialParticipant={initialParticipant}>
      <div className="oasis-dashboard-layout">
        <div className="oasis-sidebar-stack">
          <OasisSidebar
            pages={pages}
            participant={initialParticipant}
            teamHref={teamHref}
          />
          <OasisSignOutButton />
        </div>
        <main className="oasis-main">{children}</main>
      </div>
    </OasisParticipantProvider>
  );
}
