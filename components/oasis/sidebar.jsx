"use client";

import { usePathname } from "next/navigation";
import { useOasisParticipant } from "./participant";

export function OasisSidebar({ pages, teamHref }) {
  const pathname = usePathname();
  const { participant } = useOasisParticipant();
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
                <OasisNavLink
                  className="oasis-nav-link"
                  href={page.href}
                  aria-current={isCurrent ? "page" : undefined}
                >
                  {page.title}
                </OasisNavLink>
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
          <OasisNavLink className="oasis-join-team" href={teamHref}>
            JOIN A TEAM
          </OasisNavLink>
        )}
      </div>
    </aside>
  );
}

function OasisNavLink({ href, children, onClick, ...props }) {
  function handleClick(event) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    onClick?.(event);
    if (event.defaultPrevented) return;

    event.preventDefault();
    window.history.pushState({}, "", href);
  }

  return (
    <a href={href} onClick={handleClick} {...props}>
      {children}
    </a>
  );
}

function normalizePath(path) {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}
