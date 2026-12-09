import { getPrimaryClient, requireTeamMember } from "@/lib/data";
import { AdminNav } from "./admin-nav";

export const dynamic = "force-dynamic";

// Shared by the link-page admin (admins only, checked in each page) and
// Agency OS (whole team). The header shows the link-page client for admins
// and the signed-in person for everyone else.
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { supabase, member } = await requireTeamMember();

  const loaded = member.isAdmin ? await getPrimaryClient(supabase) : null;
  const slug = loaded?.client.slug ?? "";
  const headerName = loaded?.client.name ?? member.display_name;
  const avatarUrl = loaded?.client.avatar_url ?? null;

  return (
    <div className="min-h-full bg-[#eef1f6] text-[#171717]">
      <header className="h-12 bg-[#111]" />
      <div className="flex min-h-[calc(100vh-3rem)]">
        <AdminNav
          slug={slug}
          clientName={headerName}
          avatarUrl={avatarUrl}
          isAdmin={member.isAdmin}
        />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
