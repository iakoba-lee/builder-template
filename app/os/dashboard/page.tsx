import { isCreator, requirePage } from "@/lib/agency-os/access";
import { loadCreatorDealsAsAdmin } from "@/lib/agency-os/creator-as-admin";
import { ClientFilter } from "../client-filter";
import { CreatorMetrics } from "../creator-metrics";
import { CreatorDashboard, moneySplit } from "../creator-views";

// One dashboard for everyone (Jacob, 2026-12-10: "the admin dashboard should
// look the same as the creator dashboard"). Creators see their own channels.
// The team sees the same charts, tiles, money and by-source table across every
// channel they're on (admins: all), with the "All channels" dropdown.

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string; error?: string; missing?: string; done?: string }>;
}) {
  const { supabase, effective, viewAs } = await requirePage("dashboard");
  const { client: clientSlug = "", error, missing, done } = await searchParams;
  if (isCreator(effective)) {
    return (
      <CreatorDashboard
        supabase={supabase}
        flash={{ error, missing, done }}
        clientSlug={clientSlug}
        asMemberId={viewAs?.id ?? null}
        readOnly={!!viewAs}
      />
    );
  }

  const [{ data: clients }, { data: assigned }] = await Promise.all([
    supabase.from("clients").select("id, slug, name").order("name"),
    effective.id
      ? supabase.from("team_member_clients").select("client_id").eq("team_member_id", effective.id)
      : Promise.resolve({ data: [] as { client_id: string }[] }),
  ]);

  // Admins see every channel; everyone else (and an admin viewing as them)
  // sees only the channels they're assigned to.
  const assignedIds = new Set((assigned ?? []).map((a) => a.client_id));
  const clientList = (clients ?? []).filter((c) => effective.isAdmin || assignedIds.has(c.id));
  const selected = clientList.find((c) => c.slug === clientSlug);
  const shown = selected ? [selected] : clientList;
  const shownIds = shown.map((c) => c.id);

  const deals = await loadCreatorDealsAsAdmin(supabase, shownIds);
  const scope = selected ? selected.name : clientList.length === 1 ? clientList[0].name : "All channels";

  return (
    <main className="flex min-h-full flex-col bg-[var(--os-bg)]">
      <header className="border-b border-[var(--os-border)] px-6 py-4">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--os-fg)]">Dashboard</h1>
        <p className="mt-0.5 text-sm text-[var(--os-sidebar)]">{scope}: inquiries, deals and money.</p>
        {clientList.length > 1 ? (
          <div className="mt-3">
            <ClientFilter
              clients={clientList.map((c) => ({ slug: c.slug, name: c.name }))}
              clientSlug={selected?.slug ?? ""}
              basePath="/os/dashboard"
              allLabel="All channels"
            />
          </div>
        ) : null}
      </header>

      <div className="flex-1 bg-[var(--os-muted)]/15 px-6 py-6">
        {error ? <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
        <CreatorMetrics supabase={supabase} clientIds={shownIds} split={moneySplit(deals)} agency />
      </div>
    </main>
  );
}
