import { requireTeamMember } from "@/lib/data";
import { navItems } from "@/lib/agency-os/access";
import { ROLE_LABELS } from "@/lib/agency-os/stages";
import { OsNav } from "./os-nav";
import { ViewAsBanner } from "./view-as-banner";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Agency OS",
  robots: { index: false, follow: false },
};

/** Agency OS palette — scoped to this layout root only. */
const osTokens = {
  ["--os-bg" as string]: "#EEEDF1", // Platinum
  ["--os-fg" as string]: "#080214", // Ink Black
  ["--os-muted" as string]: "#ADADB6", // Pale Slate
  ["--os-accent" as string]: "#26408B", // French Blue
  ["--os-sidebar" as string]: "#272938", // Shadow Grey
  ["--os-border" as string]: "#ADADB6", // Pale Slate
};

// Agency OS: the agency's internal deal tracker (spec 003). It's kept apart
// from the client link-page admin at /admin, with no client branding, and
// proxy.ts returns 404 for /os on any client custom domain.
export default async function OsLayout({ children }: { children: React.ReactNode }) {
  const { member, viewAs, effective } = await requireTeamMember();

  return (
    <div
      className="h-screen overflow-hidden bg-[var(--os-bg)] text-[var(--os-fg)]"
      style={osTokens}
    >
      <div className="flex h-full">
        <OsNav
          name={effective.display_name}
          roleLabel={ROLE_LABELS[effective.role] ?? effective.role}
          items={navItems(effective)}
          signedInAs={viewAs ? member.display_name : null}
        />
        <div className="min-w-0 flex-1 overflow-y-auto bg-[var(--os-bg)]">
          {viewAs ? (
            <ViewAsBanner
              name={viewAs.display_name}
              roleLabel={ROLE_LABELS[viewAs.role] ?? viewAs.role}
            />
          ) : null}
          {children}
        </div>
      </div>
    </div>
  );
}
