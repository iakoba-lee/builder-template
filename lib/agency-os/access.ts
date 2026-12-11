import { redirect } from "next/navigation";
import { requireTeamMember, type TeamMember } from "@/lib/data";

// Who can open which Agency OS page. This one table drives both the menu and
// the check at the top of each page, so a hidden page can't be reached by
// typing its URL. Change access here, nowhere else.
//
// The database enforces data access separately (row-level security, and the
// creator_* functions in migration 0016). This table only decides pages.
//
// Editors are provisional: Jacob will design their view later (2026-12-09).

export type OsPage =
  | "dashboard"
  | "tracker"
  | "calendar"
  | "deal"
  | "new_deal"
  | "users"
  | "settings";

const STAFF = ["brand_manager", "partnerships_coordinator", "editing_manager", "posting_assistant"];

// Calendar is narrower than other staff pages: no Editing Manager or Editor.
const CALENDAR_ROLES = [
  "admin",
  "brand_manager",
  "partnerships_coordinator",
  "posting_assistant",
  "creator",
];

export const PAGE_ACCESS: Record<OsPage, string[]> = {
  dashboard: ["admin", ...STAFF, "creator"],
  tracker: ["admin", ...STAFF, "editor", "creator"],
  calendar: CALENDAR_ROLES,
  deal: ["admin", ...STAFF, "editor"],
  new_deal: ["admin", ...STAFF],
  users: ["admin"],
  settings: ["admin", ...STAFF, "editor", "creator"],
};

// Main menu, in order. Settings and Log out sit at the bottom of the menu.
const NAV: { page: OsPage; href: string; label: string }[] = [
  { page: "dashboard", href: "/os/dashboard", label: "Dashboard" },
  { page: "tracker", href: "/os", label: "Deal tracker" },
  { page: "calendar", href: "/os/calendar", label: "Calendar" },
  { page: "users", href: "/os/team", label: "Users" },
];

export function canSee(page: OsPage, member: TeamMember): boolean {
  return member.isAdmin || PAGE_ACCESS[page].includes(member.role);
}

export function navItems(member: TeamMember): { href: string; label: string }[] {
  return NAV.filter((item) => canSee(item.page, member)).map(({ href, label }) => ({ href, label }));
}

export function firstAllowedHref(member: TeamMember): string {
  return NAV.find((item) => canSee(item.page, member))?.href ?? "/os/settings";
}

export function isCreator(member: TeamMember): boolean {
  return member.role === "creator" && !member.isAdmin;
}

// Use at the top of every Agency OS page and action.
// Page ACL uses `effective` (who you're looking as), except Users, which
// always checks the real signed-in admin so Exit is never stranded.
export async function requirePage(page: OsPage) {
  const ctx = await requireTeamMember();
  const gate = page === "users" ? ctx.member : ctx.effective;
  if (!canSee(page, gate)) {
    redirect(firstAllowedHref(ctx.effective));
  }
  return ctx;
}
