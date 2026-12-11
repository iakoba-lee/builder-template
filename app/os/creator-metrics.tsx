import type { requireTeamMember } from "@/lib/data";
import { loadCreatorMetricsAsAdmin } from "@/lib/agency-os/creator-as-admin";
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
// the white chart surface. Assigned as in the Notion dashboard the team is used
// to: referral blue, organic orange (Jacob, 2026-12-10).
const REFERRAL = "#2a78d6";
const ORGANIC = "#eb6834";
const NOT_SET = "#9b9aa3";
const SINGLE = REFERRAL;

// Charts start at the first week with data (like Notion), at most this many weeks back.
const MAX_WEEKS = 26;
const MIN_WEEKS = 8;

// Money from closed deals (Deal Made on, not lost): brand price, agency commission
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
  // One row per closed deal for the fee "Show as table" disclosure,
  // and for naming deals in the weekly value chart hover.
  feeRows: { id: string; name: string; pct: number; fee: number; value: number; closedOn: string | null }[];
  // Creator take paid / still waiting, per deal (partial payments split across both).
  paidDeals: { id: string; name: string; amount: number }[];
  waitingDeals: { id: string; name: string; amount: number }[];
};

export async function CreatorMetrics({
  supabase,
  clientIds,
  split,
  asMemberId = null,
  agency = false,
}: {
  supabase: Supabase;
  clientIds: string[];
  split: MoneySplit;
  asMemberId?: string | null;
  // The agency's own dashboard: same page, read through the team's table
  // access across every channel they can see, worded for the agency.
  agency?: boolean;
}) {
  const ids = new Set(clientIds);
  const data = asMemberId || agency
    ? await loadCreatorMetricsAsAdmin(supabase, clientIds)
    : ((await supabase.rpc("creator_deal_metrics")).data as Metric[] | null);
  const rows = ((data ?? []) as Metric[])
    .filter((m) => ids.has(m.client_id))
    .map((m) => ({ ...m, deal_value: m.deal_value == null ? null : Number(m.deal_value), received: Number(m.received ?? 0) }));

  const deals = rows.filter((m) => m.closed_on && m.stage !== "lost");
  const count = (list: Metric[], type: Metric["lead_type"]) => list.filter((m) => m.lead_type === type).length;
  const value = (list: Metric[]) => list.reduce((s, m) => s + (m.deal_value ?? 0), 0);
  const open = deals.filter((m) => m.stage !== "paid").length;
  const lost = rows.filter((m) => m.stage === "lost").length;
  const notSetInquiries = count(rows, null);

  // From the first week with data to this week (agency calendar).
  const thisWeek = startOfAgencyWeek(todayAgencyDay());
  const firstDay = rows.reduce<string | null>((min, m) => (min == null || m.inquired_on < min ? m.inquired_on : min), null);
  const span = firstDay
    ? Math.round((Date.parse(thisWeek) - Date.parse(startOfAgencyWeek(firstDay))) / (7 * 86_400_000)) + 1
    : MIN_WEEKS;
  const weekCount = Math.min(MAX_WEEKS, Math.max(MIN_WEEKS, span));
  const weeks = Array.from({ length: weekCount }, (_, i) => shiftAgencyDay(thisWeek, -7 * (weekCount - 1 - i)));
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
  const valueWeekly = weeks.map((w) => {
    const list = inWeek(deals, (m) => m.closed_on, w);
    const items = split.feeRows
      .filter((r) => r.closedOn != null && weekOf(r.closedOn) === w)
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
      .map((r) => ({ id: r.id, label: r.name, value: r.value }));
    return { week: w, value: value(list), items };
  });
  const since = `Since the week of ${fmtDay(weeks[0])}`;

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
      <div className="space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-[var(--os-fg)]">Money from closed deals</h2>
          <p className="text-xs text-[var(--os-sidebar)]">
            What brands pay, what the agency keeps, and what {agency ? "creators take" : "you take"} home. Lost deals aren&apos;t counted.
          </p>
        </div>
        <div className="grid gap-4 xl:grid-cols-3">
          <MoneyStat title={agency ? "Creator take" : "Your take"} value={money(split.take)}>
            <div className="mt-4 w-full max-w-xs">
              <div className="flex justify-between gap-3 text-xs text-[var(--os-sidebar)]">
                <TakeDealsTip label="Paid" total={money(split.takePaid)} deals={split.paidDeals} align="left" />
                <TakeDealsTip label="Waiting" total={money(split.takeWaiting)} deals={split.waitingDeals} align="right" />
              </div>
              <div
                className="mt-1.5 flex h-3 gap-[2px] overflow-hidden rounded"
                role="img"
                aria-label={`${agency ? "Creator take" : "Your take"}: ${money(split.takePaid)} paid, ${money(split.takeWaiting)} waiting to be paid`}
              >
                {split.take > 0 && split.takePaid > 0 ? (
                  <div style={{ width: `${(split.takePaid / split.take) * 100}%`, background: SINGLE }} />
                ) : null}
                <div className="flex-1 bg-[#d9d8de]" />
              </div>
            </div>
          </MoneyStat>
          <MoneyStat title="Agency commission" value={money(split.fee)}>
            {split.byRate.length > 0 ? (
              <div className="group relative mt-2">
                <p className="cursor-default text-xs text-[var(--os-sidebar)] underline decoration-dotted underline-offset-2">
                  How it breaks down
                </p>
                <ul className="pointer-events-none absolute left-1/2 top-full z-20 mt-1 hidden w-max -translate-x-1/2 space-y-1 rounded-md border border-[var(--os-border)] bg-white px-3 py-2 text-left text-xs text-[var(--os-sidebar)] shadow-md group-hover:block">
                  {split.byRate.map((r) => (
                    <li key={r.pct}>
                      {r.pct === 0
                        ? `${r.deals} deal${r.deals === 1 ? "" : "s"} with no commission set`
                        : `${r.pct}% on ${r.deals} ${r.label} deal${r.deals === 1 ? "" : "s"}: ${money(r.fee)}`}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {split.feeRows.length > 0 ? (
              <details className="mt-2 w-full">
                <summary className="cursor-pointer text-xs text-[var(--os-sidebar)]">Show as table</summary>
                <table className="mt-2 w-full text-left text-xs">
                  <thead className="border-b border-[var(--os-border)] text-[10px] uppercase tracking-wide text-[var(--os-sidebar)]">
                    <tr>
                      <th className="py-1.5 pr-2 font-medium">Deal</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Rate</th>
                      <th className="py-1.5 pr-2 text-right font-medium">Value</th>
                      <th className="py-1.5 text-right font-medium">Commission</th>
                    </tr>
                  </thead>
                  <tbody>
                    {split.feeRows.map((r) => (
                      <tr key={r.id} className="border-b border-[var(--os-border)]/40 last:border-0">
                        <td className="py-1.5 pr-2 text-[var(--os-fg)]">{r.name}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{r.pct}%</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{money(r.value)}</td>
                        <td className="py-1.5 text-right tabular-nums">{money(r.fee)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            ) : null}
          </MoneyStat>
          <MoneyStat
            title="All-time sponsorship value"
            value={money(split.value)}
            note="What brands agreed to pay, before the agency commission"
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Deals closed per week" subtitle={`By the week they reached Deal Made · ${since}`}>
          <Columns data={dealsWeekly} format={(n) => String(n)} unit="deals" color={SINGLE} />
        </ChartCard>
        <ChartCard title="Inquiries per week" subtitle={`By the week the brand first made contact · ${since}`}>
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
          <Legend
            items={[
              { label: "Referral", color: REFERRAL },
              { label: "Organic", color: ORGANIC },
              ...(inquiriesWeekly.some((w) => w.notSet) ? [{ label: "Not set", color: NOT_SET }] : []),
            ]}
          />
        </ChartCard>
      </div>
      <ChartCard title="Total deal value per week" subtitle={`Value of deals closed that week, before the agency commission · ${since}`}>
        <Columns data={valueWeekly} format={(n) => money(n)} unit="" color={SINGLE} tall />
      </ChartCard>

      <div className="grid gap-4 sm:grid-cols-2">
        <BigStat title="Organic brand inquiries" value={count(rows, "organic")} color={ORGANIC} />
        <BigStat title="Referrals received" value={count(rows, "referral")} color={REFERRAL} />
        <BigStat
          title="Brand deal inquiries"
          value={rows.length}
          note={notSetInquiries > 0 ? `${notSetInquiries} not marked referral or organic yet` : "Every brand that reached out or was pitched"}
        />
        <BigStat title="Total number of deals" value={deals.length} note="Reached Deal Made and weren't lost" />
        <BigStat title="Organic brand deals" value={count(deals, "organic")} color={ORGANIC} />
        <BigStat title="Referral brand deals" value={count(deals, "referral")} color={REFERRAL} />
        <BigStat title="Open deals" value={open} note="Closed but not paid yet" />
        <BigStat title="Lost deals" value={lost} note="Not counted in the deal totals" />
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

// One big centered number, like the Notion tiles. Organic and referral numbers
// wear their chart color (large text, both pass 3:1 on white); totals stay ink.
function BigStat({ title, value, color, note }: { title: string; value: number; color?: string; note?: string }) {
  return (
    <section className="flex flex-col items-center justify-center rounded-lg border border-[var(--os-border)] bg-white px-4 py-8 text-center shadow-sm">
      <h2 className="text-base font-semibold text-[var(--os-fg)]">{title}</h2>
      <p className="mt-1 text-5xl font-bold tabular-nums" style={{ color: color ?? "var(--os-fg)" }}>
        {value}
      </p>
      {note ? <p className="mt-2 text-xs text-[var(--os-sidebar)]">{note}</p> : null}
    </section>
  );
}

// Same tile as BigStat, for dollar amounts (and optional paid/waiting bar).
function MoneyStat({
  title,
  value,
  note,
  children,
}: {
  title: string;
  value: string;
  note?: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col items-center justify-center rounded-lg border border-[var(--os-border)] bg-white px-4 py-8 text-center shadow-sm">
      <h2 className="max-w-full text-base font-semibold text-[var(--os-fg)]">{title}</h2>
      <p className="mt-1 max-w-full truncate text-4xl font-bold tabular-nums text-[var(--os-fg)]">{value}</p>
      {note ? <p className="mt-2 max-w-full text-xs text-[var(--os-sidebar)]">{note}</p> : null}
      {children}
    </section>
  );
}

// Hover the Paid / Waiting totals to see which deals make up that number.
function TakeDealsTip({
  label,
  total,
  deals,
  align,
}: {
  label: string;
  total: string;
  deals: { id: string; name: string; amount: number }[];
  align: "left" | "right";
}) {
  return (
    <div className={`group relative ${align === "right" ? "text-right" : "text-left"}`}>
      <span className={deals.length > 0 ? "cursor-default underline decoration-dotted underline-offset-2" : undefined}>
        {label}: <span className="font-semibold text-[var(--os-fg)]">{total}</span>
      </span>
      {deals.length > 0 ? (
        <ul
          className={`pointer-events-none absolute top-full z-20 mt-1 hidden w-max max-w-[16rem] space-y-1 rounded-md border border-[var(--os-border)] bg-white px-3 py-2 text-left text-xs text-[var(--os-sidebar)] shadow-md group-hover:block ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {deals.map((d) => (
            <li key={d.id}>
              {d.name}: {money(d.amount)}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-[var(--os-border)] bg-white p-4 shadow-sm">
      <h2 className="text-sm font-semibold text-[var(--os-fg)]">{title}</h2>
      <p className="text-xs text-[var(--os-sidebar)]">{subtitle}</p>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="mt-2 flex flex-wrap justify-center gap-4 text-xs text-[var(--os-sidebar)]">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm" style={{ background: i.color }} aria-hidden />
          {i.label}
        </span>
      ))}
    </div>
  );
}

function niceMax(n: number): number {
  if (n <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((m) => m >= n) ?? n;
}

// Shared frame: y-axis labels at 0, half and max with recessive gridlines,
// a number above each bar, week labels spaced to fit, and a hover tooltip.
function Frame({
  max,
  format,
  columns,
  table,
  tall,
}: {
  max: number;
  format: (n: number) => string;
  columns: { week: string; bar: React.ReactNode; tip: React.ReactNode }[];
  table: React.ReactNode;
  tall?: boolean;
}) {
  const plotH = tall ? 200 : 150;
  const top = 18; // room for the number above the tallest bar
  const every = Math.max(1, Math.ceil(columns.length / (tall ? 12 : 6)));
  const ticks = [max, max / 2, 0];
  return (
    <div>
      <div className="relative pl-10" style={{ height: top + plotH + 22 }}>
        {ticks.map((t, i) => (
          <div key={i} className="absolute inset-x-0 flex items-center" style={{ top: top + (plotH * i) / 2 - 6 }}>
            <span className="w-9 pr-1 text-right text-[10px] tabular-nums text-[var(--os-sidebar)]">{format(t)}</span>
            <div className={`flex-1 border-t ${t === 0 ? "border-[#c9c8cf]" : "border-dashed border-[#e4e3e8]"}`} />
          </div>
        ))}
        <div className="absolute right-0 left-10 flex" style={{ top, height: plotH }}>
          {columns.map((c, i) => (
            <div key={c.week} className="group relative flex flex-1 items-end justify-center px-[3px]" tabIndex={0}>
              {c.bar}
              <div className="pointer-events-none absolute bottom-full z-10 mb-1 hidden max-w-xs rounded-md bg-[var(--os-fg)] px-2 py-1 text-[11px] text-white shadow group-hover:block group-focus:block">
                <p className="font-medium">Week of {fmtDay(c.week)}</p>
                {c.tip}
              </div>
              {(columns.length - 1 - i) % every === 0 ? (
                <span className="absolute -bottom-5 whitespace-nowrap text-[10px] text-[var(--os-sidebar)]">{fmtDay(c.week)}</span>
              ) : null}
            </div>
          ))}
        </div>
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs text-[var(--os-sidebar)]">Show as table</summary>
        {table}
      </details>
    </div>
  );
}

// A bar with its value printed just above it.
function Bar({ pct, label, children }: { pct: number; label: string | null; children: React.ReactNode }) {
  return (
    <div className="relative w-full max-w-7" style={{ height: `${pct}%` }}>
      {label ? (
        <span className="absolute bottom-full left-1/2 mb-0.5 -translate-x-1/2 whitespace-nowrap text-[10px] tabular-nums text-[var(--os-fg)]">
          {label}
        </span>
      ) : null}
      {children}
    </div>
  );
}

function Columns({
  data,
  format,
  unit,
  color,
  tall,
}: {
  data: { week: string; value: number; items?: { id: string; label: string; value: number }[] }[];
  format: (n: number) => string;
  unit: string;
  color: string;
  tall?: boolean;
}) {
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const short = (n: number) => format(n).replace(/\.00$/, "");
  return (
    <Frame
      max={max}
      format={short}
      tall={tall}
      columns={data.map((d) => ({
        week: d.week,
        bar:
          d.value > 0 ? (
            <Bar pct={(d.value / max) * 100} label={short(d.value)}>
              <div className="h-full w-full rounded-t" style={{ background: color }} />
            </Bar>
          ) : null,
        tip: (
          <>
            <p>{format(d.value)}{unit ? ` ${unit}` : ""}</p>
            {d.items && d.items.length > 0 ? (
              <ul className="mt-1 space-y-0.5 border-t border-white/20 pt-1">
                {d.items.map((item) => (
                  <li key={item.id}>
                    {item.label}: {format(item.value)}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ),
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
  const max = niceMax(Math.max(0, ...totals));
  return (
    <Frame
      max={max}
      format={(n) => String(Math.round(n * 10) / 10)}
      columns={data.map((d, i) => ({
        week: d.week,
        bar:
          totals[i] > 0 ? (
            <Bar pct={(totals[i] / max) * 100} label={String(totals[i])}>
              {/* Stacked from the baseline; 2px white gaps between segments, rounded top only. */}
              <div className="flex h-full w-full flex-col-reverse gap-[2px]">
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
            </Bar>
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
