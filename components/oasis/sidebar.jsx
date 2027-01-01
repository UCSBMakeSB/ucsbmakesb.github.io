"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function OasisSidebar({ pages, participant, teamHref }) {
  const pathname = usePathname();
  const currentPath = normalizePath(pathname ?? "");
  const initials = `${participant.firstName.trim().slice(0, 1)}${participant.lastName
    .trim()
    .slice(0, 1)}`.toUpperCase();

  return (
    <aside className="oasis-sidebar" aria-label="OASIS navigation">
      <nav aria-label="Pages">
        <ul className="oasis-nav-list">
          {pages.map((page) => {
            const isCurrent = currentPath === normalizePath(page.href);
            return (
              <li key={page.href}>
                <Link
                  className="oasis-nav-link"
                  href={page.href}
                  aria-current={isCurrent ? "page" : undefined}
                >
                  {page.title}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="oasis-sidebar-profile">
        <div className="oasis-identity">
          <span className="oasis-avatar" aria-hidden="true">
            {initials}
          </span>
          <div>
            <strong>
              {participant.firstName} {participant.lastName}
            </strong>
            <small>{participant.email}</small>
          </div>
        </div>
        {participant.teamName ? (
          <p className="oasis-team-name">{participant.teamName}</p>
        ) : (
          <Link className="oasis-join-team" href={teamHref}>
            JOIN A TEAM
          </Link>
        )}
      </div>
    </aside>
  );
}

function normalizePath(path) {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}
