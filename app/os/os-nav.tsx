"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { signOutOfOs } from "./sign-out";

const STORAGE_KEY = "agency-os-nav-collapsed";
const CHANGE_EVENT = "agency-os-nav-change";

// The collapsed state lives in localStorage (a per-viewer convenience). Read
// it as an external store so the server render and first paint agree (open),
// with no setState inside an effect.
function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false; // private mode or blocked storage
  }
}

function writeCollapsed(value: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
  } catch {
    // Ignore storage failures; the toggle still works for this page view.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function OsNav({
  name,
  roleLabel,
  items,
  signedInAs = null,
}: {
  name: string;
  roleLabel: string;
  // From the page-access table (lib/agency-os/access.ts).
  items: { href: string; label: string }[];
  // When an admin is viewing as someone else, show who is really signed in.
  signedInAs?: string | null;
}) {
  const pathname = usePathname();
  const collapsed = useSyncExternalStore(subscribe, readCollapsed, () => false);
  const setCollapsed = writeCollapsed;

  const isActive = (href: string) => {
    if (href === "/os") {
      return pathname === "/os" || pathname.startsWith("/os/deals/");
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  if (collapsed) {
    return (
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="absolute left-0 top-4 z-20 flex h-9 w-9 items-center justify-center rounded-r-lg bg-[var(--os-sidebar)] text-[var(--os-bg)] shadow-sm hover:bg-[var(--os-accent)]"
          aria-label="Show navigation"
          title="Show navigation"
        >
          <ChevronRightIcon />
        </button>
      </div>
    );
  }

  return (
    <aside className="flex h-full w-56 shrink-0 flex-col bg-[var(--os-sidebar)] px-4 py-5 text-[var(--os-bg)]">
      <div className="flex items-start justify-between gap-2 px-2">
        <div className="min-w-0">
          <p className="text-base font-bold tracking-tight">Agency OS</p>
          <p className="mt-0.5 text-xs text-[var(--os-muted)]">Deal tracker</p>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--os-muted)] hover:bg-white/10 hover:text-[var(--os-bg)]"
          aria-label="Hide navigation"
          title="Hide navigation"
        >
          <ChevronLeftIcon />
        </button>
      </div>

      <nav className="mt-8 flex flex-col gap-1 text-sm">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={`rounded-lg px-3 py-2 transition-colors ${
              isActive(item.href)
                ? "bg-[var(--os-accent)] font-medium text-[var(--os-bg)]"
                : "text-[var(--os-muted)] hover:bg-white/10 hover:text-[var(--os-bg)]"
            }`}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      <div className="mt-auto border-t border-[var(--os-muted)]/30 px-2 pt-4">
        <p className="truncate text-sm font-medium">{name}</p>
        <p className="truncate text-xs text-[var(--os-muted)]">{roleLabel}</p>
        {signedInAs ? (
          <p className="mt-1 truncate text-[10px] text-[var(--os-muted)]">
            Signed in as {signedInAs}
          </p>
        ) : null}
        <Link
          href="/os/settings"
          className={`mt-3 block text-xs transition-colors ${
            isActive("/os/settings")
              ? "font-medium text-[var(--os-bg)]"
              : "text-[var(--os-muted)] hover:text-[var(--os-bg)]"
          }`}
        >
          Settings
        </Link>
        <form action={signOutOfOs} className="mt-2">
          <button
            type="submit"
            className="text-xs text-[var(--os-muted)] hover:text-[var(--os-bg)]"
          >
            Log out
          </button>
        </form>
      </div>
    </aside>
  );
}

function ChevronLeftIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M10 3.5 5.5 8 10 12.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M6 3.5 10.5 8 6 12.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
