import type { requireTeamMember } from "@/lib/data";
import { shiftAgencyDay, startOfAgencyWeek, todayAgencyDay } from "@/lib/link-schedule";
import { fmtDay, money } from "./ui";

// The numbers at the top of a creator's dashboard (Jacob, 2026-12-09):
// inquiries and closed deals per week, split organic vs referral; deal value
// per week; totals; paid vs waiting; where deals came from (source); open and
// lost. Data: creator_deal_metrics() (migration 0018), which counts every deal
// on their channels, leads and Lost included, without names.
//
// Definitions, shown on the page too:
//   inquiry = any deal entered for the channel, whatever happened to it
//   deal    = reached Deal Made and wasn't lost
//   open    = a deal not yet paid
// Weeks run Sunday to Saturday on the agency's calendar day (Learned Rule 5).

type Supabase = Awaited<ReturnType<typeof requireTeamMember>>["supabase"];

type Metric = {
  client_id: string;
  stage: string;
  lead_type: "organic" | "referral" | null;
  source: string | null;
  inquired_on: string;
  closed_on: string | null;
  deal_value: number | null;
  received: number;
};

// Categorical slots 1 and 2, validated (dataviz validate_palette.js) against
// the white chart surface: lightness, chroma, colour-blind separation, contrast.
const ORGANIC = "#2a78d6";
const REFERRAL = "#eb6834";
const NOT_SET = "#9b9aa3";
const SINGLE = ORGANIC;

const WEEKS = 12;

// Money from closed deals (Deal Made on, not lost): brand price, agency fee
// and the creator's take, computed per deal from creator_deals(). The agency
// fee is shown up front with its rates (20% organic, 30% referral), so the
// creator can check it (Jacob, 2026-12-09).
export type MoneySplit = {
  value: number;
  fee: number;
  take: number;
  takePaid: number;
  takeWaiting: number;
  byRate: { pct: number; label: string; deals: number; fee: number }[];
};

export async function CreatorMetrics({
  supabase,
  clientIds,
  split,
}: {
  supabase: Supabase;
  clientIds: string[];
  split: MoneySplit;
}) {
  const { data } = await supabase.rpc("creator_deal_metrics");
  const ids = new Set(clientIds);
  const rows = ((data ?? []) as Metric[])
    .filter((m) => ids.has(m.client_id))
    .map((m) => ({ ...m, deal_value: m.deal_value == null ? null : Number(m.deal_value), received: Number(m.received ?? 0) }));

  const deals = rows.filter((m) => m.closed_on && m.stage !== "lost");
  const count = (list: Metric[], type: Metric["lead_type"]) => list.filter((m) => m.lead_type === type).length;
  const value = (list: Metric[]) => list.reduce((s, m) => s + (m.deal_value ?? 0), 0);
  const open = deals.filter((m) => m.stage !== "paid").length;
  const lost = rows.filter((m) => m.stage === "lost").length;
  const notSetInquiries = count(rows, null);

  // Last 12 agency weeks, oldest first.
  const thisWeek = startOfAgencyWeek(todayAgencyDay());
  const weeks = Array.from({ length: WEEKS }, (_, i) => shiftAgencyDay(thisWeek, -7 * (WEEKS - 1 - i)));
  const weekOf = (day: string) => startOfAgencyWeek(day);
  const inWeek = (list: Metric[], pick: (m: Metric) => string | null, week: string) =>
    list.filter((m) => {
      const d = pick(m);
      return d != null && weekOf(d) === week;
    });

  const inquiriesWeekly = weeks.map((w) => {
    const list = inWeek(rows, (m) => m.inquired_on, w);
    return { week: w, organic: count(list, "organic"), referral: count(list, "referral"), notSet: count(list, null) };
  });
  const dealsWeekly = weeks.map((w) => ({ week: w, value: inWeek(deals, (m) => m.closed_on, w).length }));
  const valueWeekly = weeks.map((w) => ({ week: w, value: value(inWeek(deals, (m) => m.closed_on, w)) }));

  const bySource = new Map<string, { inquiries: number; deals: number; value: number }>();
  for (const m of rows) {
    const key = m.source ?? "Not set";
    const row = bySource.get(key) ?? { inquiries: 0, deals: 0, value: 0 };
    row.inquiries += 1;
    if (m.closed_on && m.stage !== "lost") {
      row.deals += 1;
      row.value += m.deal_value ?? 0;
    }
    bySource.set(key, row);
  }
  const sources = [...bySource.entries()].sort((a, b) => b[1].inquiries - a[1].inquiries || a[0].localeCompare(b[0]));

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-3">
        <StatGroup
          title="Brand inquiries"
          note="Every brand that reached out or was pitched"
          stats={[
            { label: "Total", value: rows.length },
            { label: "Organic", value: count(rows, "organic"), swatch: ORGANIC },
            { label: "Referral", value: count(rows, "referral"), swatch: REFERRAL },
          ]}
          footnote={notSetInquiries > 0 ? `${notSetInquiries} not marked referral or organic yet` : undefined}
        />
        <StatGroup
          title="Brand deals"
          note="Inquiries that reached Deal Made"
          stats={[
            { label: "Total", value: deals.length },
            { label: "Organic", value: count(deals, "organic"), swatch: ORGANIC },
            { label: "Referral", value: count(deals, "referral"), swatch: REFERRAL },
          ]}
        />
        <StatGroup
          title="Right now"
          note="Open = closed but not yet paid"
          stats={[
            { label: "Open deals", value: open },
            { label: "Lost", value: lost },
          ]}
        />
      </div>

      <section className="rounded-lg border border-[var(--os-border)] bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-[var(--os-fg)]">Money from closed deals</h2>
        <p className="text-xs text-[var(--os-sidebar)]">
          What brands pay, what the agency keeps, and what you take home. Lost deals aren&apos;t counted.
        </p>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--os-sidebar)]">Your take</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-[var(--os-fg)]">{money(split.take)}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--os-sidebar)]">Agency fee</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-[var(--os-fg)]">{money(split.fee)}</p>
            <ul className="mt-1 text-xs text-[var(--os-sidebar)]">
              {split.byRate.map((r) => (
                <li key={r.pct}>
                  {r.pct}% on {r.deals} {r.label} deal{r.deals === 1 ? "" : "s"}: {money(r.fee)}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--os-sidebar)]">All-time sponsorship value</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-[var(--os-fg)]">{money(split.value)}</p>
            <p className="mt-1 text-xs text-[var(--os-sidebar)]">What brands agreed to pay, before the agency fee</p>
          </div>
        </div>
        <div className="mt-4 max-w-xl">
          <div className="flex justify-between text-xs text-[var(--os-sidebar)]">
            <span>
              Your take paid: <span className="font-semibold text-[var(--os-fg)]">{money(split.takePaid)}</span>
            </span>
            <span>
              Waiting to be paid: <span className="font-semibold text-[var(--os-fg)]">{money(split.takeWaiting)}</span>
            </span>
          </div>
          <div className="mt-1.5 flex h-3 gap-[2px] overflow-hidden rounded" role="img"
            aria-label={`Your take: ${money(split.takePaid)} paid, ${money(split.takeWaiting)} waiting to be paid`}>
            {split.take > 0 && split.takePaid > 0 ? (
              <div style={{ width: `${(split.takePaid / split.take) * 100}%`, background: SINGLE }} />
            ) : null}
            <div className="flex-1 bg-[#d9d8de]" />
          </div>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-3">
        <ChartCard title="Inquiries per week" subtitle="Organic vs referral, by the week they came in">
          <Legend
            items={[
              { label: "Organic", color: ORGANIC },
              { label: "Referral", color: REFERRAL },
              ...(inquiriesWeekly.some((w) => w.notSet) ? [{ label: "Not set", color: NOT_SET }] : []),
            ]}
          />
          <StackedColumns
            data={inquiriesWeekly.map((w) => ({
              week: w.week,
              parts: [
                { label: "Organic", value: w.organic, color: ORGANIC },
                { label: "Referral", value: w.referral, color: REFERRAL },
                { label: "Not set", value: w.notSet, color: NOT_SET },
              ],
            }))}
          />
        </ChartCard>
        <ChartCard title="Deals closed per week" subtitle="By the week they reached Deal Made">
          <Columns data={dealsWeekly} format={(n) => String(n)} unit="deals" />
        </ChartCard>
        <ChartCard title="Deal value per week" subtitle="Value of deals closed that week">
          <Columns data={valueWeekly} format={(n) => money(n)} unit="" />
        </ChartCard>
      </div>

      <section className="overflow-hidden rounded-lg border border-[var(--os-border)] bg-white shadow-sm">
        <div className="border-b border-[var(--os-border)] px-4 py-3">
          <h2 className="text-sm font-semibold text-[var(--os-fg)]">By source</h2>
          <p className="mt-0.5 text-xs text-[var(--os-sidebar)]">Where each inquiry came from (Email, IG DM, Upfluence…).</p>
        </div>
        {sources.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-[var(--os-sidebar)]">No inquiries yet.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--os-border)] text-xs uppercase tracking-wide text-[var(--os-sidebar)]">
              <tr>
                <th className="px-4 py-2 font-medium">Source</th>
                <th className="px-4 py-2 text-right font-medium">Inquiries</th>
                <th className="px-4 py-2 text-right font-medium">Deals</th>
                <th className="px-4 py-2 text-right font-medium">Deal value</th>
              </tr>
            </thead>
            <tbody>
              {sources.map(([source, r]) => (
                <tr key={source} className="border-b border-[var(--os-border)]/40 last:border-0">
                  <td className="px-4 py-2 text-[var(--os-fg)]">{source}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.inquiries}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.deals}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{r.deals ? money(r.value) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

// --- Pieces -----------------------------------------------------------------

function StatGroup({
  title,
  note,
  stats,
  footnote,
}: {
  title: string;
  note: string;
  stats: { label: string; value: number; swatch?: string }[];
  footnote?: string;
}) {
  return (
    <section className="rounded-lg border border-[var(--os-border)] bg-white p-4 shadow-sm">
      <h2 className="text-sm font-semibold text-[var(--os-fg)]">{title}</h2>
      <p className="text-xs text-[var(--os-sidebar)]">{note}</p>
      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
        {stats.map((s) => (
          <div key={s.label}>
            <dt className="flex items-center gap-1.5 text-xs text-[var(--os-sidebar)]">
              {s.swatch ? <span className="h-2 w-2 rounded-sm" style={{ background: s.swatch }} aria-hidden /> : null}
              {s.label}
            </dt>
            <dd className="text-2xl font-semibold tabular-nums text-[var(--os-fg)]">{s.value}</dd>
          </div>
        ))}
      </dl>
      {footnote ? <p className="mt-2 text-xs text-[var(--os-sidebar)]">{footnote}</p> : null}
    </section>
  );
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-[var(--os-border)] bg-white p-4 shadow-sm">
      <h2 className="text-sm font-semibold text-[var(--os-fg)]">{title}</h2>
      <p className="text-xs text-[var(--os-sidebar)]">{subtitle} · last {WEEKS} weeks</p>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-3 text-xs text-[var(--os-sidebar)]">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm" style={{ background: i.color }} aria-hidden />
          {i.label}
        </span>
      ))}
    </div>
  );
}

const PLOT_H = 140;

function niceMax(n: number): number {
  if (n <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((m) => m >= n) ?? n;
}

// Shared frame: recessive gridline at the max, baseline, a week label every
// other column, and one hover column per week that shows a tooltip.
function Frame({
  max,
  maxLabel,
  columns,
  table,
}: {
  max: number;
  maxLabel: string;
  columns: { week: string; bar: React.ReactNode; tip: React.ReactNode }[];
  table: React.ReactNode;
}) {
  return (
    <div>
      <div className="relative" style={{ height: PLOT_H + 20 }}>
        <span className="absolute left-0 top-0 text-[10px] text-[var(--os-sidebar)]">{maxLabel}</span>
        <div className="absolute inset-x-0 top-2 border-t border-dashed border-[#e4e3e8]" />
        <div className="absolute inset-x-0 border-t border-[#c9c8cf]" style={{ top: PLOT_H + 2 }} />
        <div className="absolute inset-x-0 top-2 flex" style={{ height: PLOT_H }}>
          {columns.map((c, i) => (
            <div key={c.week} className="group relative flex flex-1 items-end justify-center" tabIndex={0}>
              {c.bar}
              <div className="pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-md bg-[var(--os-fg)] px-2 py-1 text-[11px] text-white shadow group-hover:block group-focus:block">
                <p className="font-medium">Week of {fmtDay(c.week)}</p>
                {c.tip}
              </div>
              {i % 2 === 1 || i === columns.length - 1 ? (
                <span className="absolute -bottom-5 text-[10px] text-[var(--os-sidebar)]">{fmtDay(c.week)}</span>
              ) : null}
            </div>
          ))}
        </div>
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs text-[var(--os-sidebar)]">Show as table</summary>
        {table}
      </details>
      <span className="sr-only">Highest value on the chart: {maxLabel}.</span>
      {max === 0 ? <p className="text-xs text-[var(--os-sidebar)]">Nothing in these weeks yet.</p> : null}
    </div>
  );
}

function Columns({
  data,
  format,
  unit,
}: {
  data: { week: string; value: number }[];
  format: (n: number) => string;
  unit: string;
}) {
  const peak = Math.max(0, ...data.map((d) => d.value));
  const max = niceMax(peak);
  return (
    <Frame
      max={peak}
      maxLabel={format(max)}
      columns={data.map((d) => ({
        week: d.week,
        bar:
          d.value > 0 ? (
            <div className="w-full max-w-6 rounded-t" style={{ height: `${(d.value / max) * 100}%`, background: SINGLE }} />
          ) : null,
        tip: <p>{format(d.value)}{unit ? ` ${unit}` : ""}</p>,
      }))}
      table={
        <table className="mt-1 w-full text-left text-xs">
          <tbody>
            {data.map((d) => (
              <tr key={d.week} className="border-t border-[#eeedf1]">
                <td className="py-1">Week of {fmtDay(d.week)}</td>
                <td className="py-1 text-right tabular-nums">{format(d.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    />
  );
}

function StackedColumns({
  data,
}: {
  data: { week: string; parts: { label: string; value: number; color: string }[] }[];
}) {
  const totals = data.map((d) => d.parts.reduce((s, p) => s + p.value, 0));
  const peak = Math.max(0, ...totals);
  const max = niceMax(peak);
  return (
    <Frame
      max={peak}
      maxLabel={String(max)}
      columns={data.map((d, i) => ({
        week: d.week,
        bar:
          totals[i] > 0 ? (
            // Stacked from the baseline; 2px white gaps between segments, rounded top only.
            <div className="flex w-full max-w-6 flex-col-reverse gap-[2px]" style={{ height: `${(totals[i] / max) * 100}%` }}>
              {d.parts
                .filter((p) => p.value > 0)
                .map((p, j, shown) => (
                  <div
                    key={p.label}
                    className={j === shown.length - 1 ? "rounded-t" : ""}
                    style={{ flexGrow: p.value, flexBasis: 0, background: p.color }}
                  />
                ))}
            </div>
          ) : null,
        tip: (
          <>
            {d.parts.filter((p) => p.value > 0 || p.label !== "Not set").map((p) => (
              <p key={p.label}>
                {p.label}: {p.value}
              </p>
            ))}
            <p>Total: {totals[i]}</p>
          </>
        ),
      }))}
      table={
        <table className="mt-1 w-full text-left text-xs">
          <thead className="text-[var(--os-sidebar)]">
            <tr>
              <th className="py-1 font-medium">Week</th>
              {data[0]?.parts.map((p) => (
                <th key={p.label} className="py-1 text-right font-medium">{p.label}</th>
              ))}
              <th className="py-1 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d, i) => (
              <tr key={d.week} className="border-t border-[#eeedf1]">
                <td className="py-1">{fmtDay(d.week)}</td>
                {d.parts.map((p) => (
                  <td key={p.label} className="py-1 text-right tabular-nums">{p.value}</td>
                ))}
                <td className="py-1 text-right tabular-nums">{totals[i]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    />
  );
}
