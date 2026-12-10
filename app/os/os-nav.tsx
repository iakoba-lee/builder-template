"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOutOfOs } from "./sign-out";

export function OsNav({
  name,
  roleLabel,
  items,
}: {
  name: string;
  roleLabel: string;
  // From the page-access table (lib/agency-os/access.ts).
  items: { href: string; label: string }[];
}) {
  const pathname = usePathname();
  const isActive = (href: string) => {
    if (href === "/os") {
      return pathname === "/os" || pathname.startsWith("/os/deals/");
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <aside className="flex w-56 shrink-0 flex-col bg-[#111] px-4 py-5 text-white">
      <div className="px-2">
        <p className="text-base font-bold tracking-tight">Agency OS</p>
        <p className="mt-0.5 text-xs text-white/50">Deal tracker</p>
      </div>

      <nav className="mt-8 flex flex-col gap-1 text-sm">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={`rounded-lg px-3 py-2 transition-colors ${
              isActive(item.href)
                ? "bg-white/15 font-medium text-white"
                : "text-white/70 hover:bg-white/10 hover:text-white"
            }`}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      <div className="mt-auto border-t border-white/10 px-2 pt-4">
        <p className="truncate text-sm font-medium">{name}</p>
        <p className="truncate text-xs text-white/50">{roleLabel}</p>
        <Link
          href="/os/settings"
          className={`mt-3 block text-xs transition-colors ${
            isActive("/os/settings")
              ? "font-medium text-white"
              : "text-white/60 hover:text-white"
          }`}
        >
          Settings
        </Link>
        <form action={signOutOfOs} className="mt-2">
          <button type="submit" className="text-xs text-white/60 hover:text-white">
            Log out
          </button>
        </form>
      </div>
    </aside>
  );
}
