"use client";

import { usePathname } from "next/navigation";
import { prefetchPortalDecision } from "./decision-cache";

export function usePortalPath() {
  const pathname = usePathname();
  return pathname === "/portal/" ? "/portal" : pathname;
}

export function PortalNavLink({ href, children, onClick, ...props }) {
  function prefetchDecision() {
    if (href === "/portal/decision") prefetchPortalDecision();
  }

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

    prefetchDecision();
    event.preventDefault();
    window.history.pushState({}, "", href);
  }

  return (
    <a
      href={href}
      onClick={handleClick}
      onMouseEnter={prefetchDecision}
      onFocus={prefetchDecision}
      {...props}
    >
      {children}
    </a>
  );
}
