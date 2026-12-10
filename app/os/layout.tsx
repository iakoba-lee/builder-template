import { requireTeamMember } from "@/lib/data";
import { ROLE_LABELS } from "@/lib/agency-os/stages";
import { OsNav } from "./os-nav";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Agency OS",
  robots: { index: false, follow: false },
};

// Agency OS: the agency's internal deal tracker (spec 003). It's kept apart
// from the client link-page admin at /admin, with no client branding, and
// proxy.ts returns 404 for /os on any client custom domain.
export default async function OsLayout({ children }: { children: React.ReactNode }) {
  const { member } = await requireTeamMember();

  return (
    <div className="min-h-full bg-white text-neutral-900">
      <div className="flex min-h-screen">
        <OsNav
          name={member.display_name}
          roleLabel={ROLE_LABELS[member.role] ?? member.role}
          isAdmin={member.isAdmin}
        />
        <div className="min-w-0 flex-1 bg-white">{children}</div>
      </div>
    </div>
  );
}
