import { isCreator, requirePage } from "@/lib/agency-os/access";
import { CreatorDashboard } from "../creator-views";
import { isArchived } from "@/lib/agency-os/stages";
import {
  agencyDay,
  agencyPeriodStartDay,
  parseAgencyPeriod,
} from "@/lib/link-schedule";
import { selectAllPages } from "@/lib/supabase/paginate";
import { ClientFilter } from "../client-filter";
import { PeriodFilter } from "../period-filter";
import { money } from "../ui";

type SourceRow = {
  source: string;
  deals: number;
  open: number;
  paid: number;
  lost: number;
  inbound: number;
  outbound: number;
  value: number;
  valuedDeals: number;
};

function sourceKey(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  return trimmed || "Not set";
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string; period?: string; error?: string; missing?: string; done?: string }>;
}) {
  const { supabase, effective, viewAs } = await requirePage("dashboard");
  const { client: clientSlug = "", period: periodRaw, error, missing, done } = await searchParams;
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
  const period = parseAgencyPeriod(periodRaw);
  // deals.created_at: when the deal was entered. Prefer creation over stage-move
  // history — every deal has it, and Open/Paid/Lost still use current stage.
  const periodStartDay = agencyPeriodStartDay(period);

  const [{ data: clients }, { data: assigned }, deals] = await Promise.all([
    supabase.from("clients").select("id, slug, name").order("name"),
    effective.id
      ? supabase.from("team_member_clients").select("client_id").eq("team_member_id", effective.id)
      : Promise.resolve({ data: [] as { client_id: string }[] }),
    // PostgREST caps one response at 1000 rows; page so every deal is counted.
    selectAllPages<{
      id: string;
      client_id: string;
      stage: string;
      channel: string | null;
      direction: string | null;
      deal_value: number | null;
      closed_at: string | null;
      created_at: string | null;
    }>(
      (from, to) =>
        supabase
          .from("deals")
          .select("id, client_id, stage, channel, direction, deal_value, closed_at, created_at")
          .order("id", { ascending: true })
          .range(from, to),
      "deals",
    ),
  ]);

  const assignedIds = new Set((assigned ?? []).map((a) => a.client_id));
  // When viewing as a non-admin, admin RLS still returns every deal — filter to
  // that person's assigned clients so the view matches theirs.
  const dealsForView = deals.filter(
    (d) => effective.isAdmin || assignedIds.has(d.client_id),
  );
  const visibleDealClientIds = new Set(dealsForView.map((d) => d.client_id));
  const clientList = (clients ?? []).filter(
    (c) =>
      visibleDealClientIds.has(c.id) ||
      effective.isAdmin ||
      assignedIds.has(c.id),
  );
  const selectedClient = clientList.find((c) => c.slug === clientSlug);

  const scoped = dealsForView.filter((d) => {
    if (selectedClient && d.client_id !== selectedClient.id) return false;
    if (
      periodStartDay &&
      (!d.created_at || agencyDay(d.created_at) < periodStartDay)
    ) {
      return false;
    }
    return true;
  });

  const bySource = new Map<string, SourceRow>();
  for (const d of scoped) {
    const key = sourceKey(d.channel);
    const row =
      bySource.get(key) ??
      ({
        source: key,
        deals: 0,
        open: 0,
        paid: 0,
        lost: 0,
        inbound: 0,
        outbound: 0,
        value: 0,
        valuedDeals: 0,
      } satisfies SourceRow);
    row.deals += 1;
    if (d.stage === "paid") row.paid += 1;
    else if (d.stage === "lost") row.lost += 1;
    else if (!isArchived(d.closed_at)) row.open += 1;
    if (d.direction === "inbound") row.inbound += 1;
    if (d.direction === "outbound") row.outbound += 1;
    if (d.deal_value != null) {
      row.value += Number(d.deal_value);
      row.valuedDeals += 1;
    }
    bySource.set(key, row);
  }

  const rows = [...bySource.values()].sort(
    (a, b) => b.deals - a.deals || a.source.localeCompare(b.source),
  );

  const totals = rows.reduce(
    (acc, r) => ({
      deals: acc.deals + r.deals,
      open: acc.open + r.open,
      paid: acc.paid + r.paid,
      lost: acc.lost + r.lost,
      value: acc.value + r.value,
      valuedDeals: acc.valuedDeals + r.valuedDeals,
    }),
    { deals: 0, open: 0, paid: 0, lost: 0, value: 0, valuedDeals: 0 },
  );

  const summary = [
    { label: "Deals", value: String(totals.deals) },
    { label: "Open", value: String(totals.open) },
    { label: "Paid", value: String(totals.paid) },
    { label: "Lost", value: String(totals.lost) },
    {
      label: "Deal value",
      value: totals.valuedDeals > 0 ? money(totals.value) : "—",
    },
  ];

  const periodLabel =
    period === "week"
      ? "this week"
      : period === "month"
        ? "this month"
        : period === "quarter"
          ? "this quarter"
          : period === "year"
            ? "this year"
            : null;

  return (
    <main className="flex min-h-full flex-col bg-[var(--os-bg)]">
      <header className="border-b border-[var(--os-border)] px-6 py-4">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--os-fg)]">Dashboard</h1>
        <p className="mt-0.5 text-sm text-[var(--os-sidebar)]">
          Deal counts and value by outreach source
          {selectedClient ? ` for ${selectedClient.name}` : ""}
          {periodLabel ? ` · ${periodLabel}` : ""}.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <ClientFilter
            clients={clientList.map((c) => ({ slug: c.slug, name: c.name }))}
            clientSlug={clientSlug}
            basePath="/os/dashboard"
            allLabel="All channels"
            extraParams={period !== "all" ? { period } : undefined}
          />
          <PeriodFilter
            period={period}
            basePath="/os/dashboard"
            extraParams={clientSlug ? { client: clientSlug } : undefined}
          />
        </div>
      </header>

      <div className="flex-1 bg-[var(--os-muted)]/15 px-6 py-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {summary.map((s) => (
            <div
              key={s.label}
              className="rounded-lg border border-[var(--os-border)] bg-[var(--os-bg)] px-4 py-3 shadow-sm"
            >
              <p className="text-xs font-medium uppercase tracking-wide text-[var(--os-sidebar)]">
                {s.label}
              </p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--os-fg)]">{s.value}</p>
            </div>
          ))}
        </div>

        <section className="mt-6 overflow-hidden rounded-lg border border-[var(--os-border)] bg-[var(--os-bg)] shadow-sm">
          <div className="border-b border-[var(--os-border)] px-4 py-3">
            <h2 className="text-sm font-semibold text-[var(--os-fg)]">By source</h2>
            <p className="mt-0.5 text-xs text-[var(--os-sidebar)]">
              Source is where each deal came from (Email, IG DM, Upfluence…).
            </p>
          </div>

          {rows.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-[var(--os-sidebar)]">
              No deals
              {selectedClient ? ` for ${selectedClient.name}` : ""}
              {periodLabel ? ` ${periodLabel}` : ""} yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-[var(--os-border)] bg-[var(--os-muted)]/20 text-xs uppercase tracking-wide text-[var(--os-sidebar)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Source</th>
                    <th className="px-4 py-2.5 font-medium tabular-nums">Deals</th>
                    <th className="px-4 py-2.5 font-medium tabular-nums">Open</th>
                    <th className="px-4 py-2.5 font-medium tabular-nums">Paid</th>
                    <th className="px-4 py-2.5 font-medium tabular-nums">Lost</th>
                    <th className="px-4 py-2.5 font-medium tabular-nums">Inbound</th>
                    <th className="px-4 py-2.5 font-medium tabular-nums">Outbound</th>
                    <th className="px-4 py-2.5 font-medium tabular-nums">Deal value</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.source} className="border-b border-[var(--os-border)]/40 last:border-0">
                      <td className="px-4 py-2.5 font-medium text-[var(--os-fg)]">
                        {r.source}
                        {r.source === "Not set" ? (
                          <span className="ml-2 text-xs font-normal text-[var(--os-muted)]">
                            missing on deal
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-[var(--os-fg)]">{r.deals}</td>
                      <td className="px-4 py-2.5 tabular-nums text-[var(--os-fg)]">{r.open}</td>
                      <td className="px-4 py-2.5 tabular-nums text-[var(--os-fg)]">{r.paid}</td>
                      <td className="px-4 py-2.5 tabular-nums text-[var(--os-fg)]">{r.lost}</td>
                      <td className="px-4 py-2.5 tabular-nums text-[var(--os-fg)]">{r.inbound}</td>
                      <td className="px-4 py-2.5 tabular-nums text-[var(--os-fg)]">{r.outbound}</td>
                      <td className="px-4 py-2.5 tabular-nums text-[var(--os-fg)]">
                        {r.valuedDeals > 0 ? money(r.value) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
