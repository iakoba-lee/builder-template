import type { requireTeamMember } from "@/lib/data";
import {
  DELIVERABLE_STAGES,
  DELIVERABLE_TYPES,
  deliverableRequestLabel,
  isArchived,
  stageLabel,
} from "@/lib/agency-os/stages";
import { todayAgencyDay } from "@/lib/link-schedule";
import { ClientFilter } from "./client-filter";
import { confirmArrival, saveFilming, saveRefilm } from "./creator-actions";
import { CreatorMetrics, type MoneySplit } from "./creator-metrics";
import { buttonClass, fmtDay, inputClass, labelClass, money, quietButtonClass } from "./ui";

// What a creator sees in Agency OS: their own dashboard and deal tracker. No
// client dropdown, since a creator has one account. Data comes only from
// creator_deals() / creator_deliverables() (migration 0016), which return
// confirmed deals from Deal Made on, with the creator's cut first.

type Supabase = Awaited<ReturnType<typeof requireTeamMember>>["supabase"];

type CreatorDeal = {
  id: string;
  client_id: string;
  title: string;
  brand_name: string | null;
  stage: string;
  deliverable_requested: string[];
  post_deadline: string | null;
  physical_product: boolean | null;
  product_arrived_on: string | null;
  close_date: string | null;
  deal_value: number | null;
  agency_fee: number | null;
  creator_cut: number | null;
  received: number;
  closed_at: string | null;
};

type CreatorVideo = {
  id: string;
  deal_id: string;
  type: string;
  label: string | null;
  stage: string | null;
  owner_role: string | null;
  next_due_on: string | null;
  script_url: string | null;
  planned_film_on: string | null;
  filmed_on: string | null;
  footage_url: string | null;
  post_on: string | null;
  posted_on: string | null;
  rounds: number;
  current_round_id: string | null;
  current_round_notes: string[] | null;
  new_footage_url: string | null;
  missing: string[];
};

type CreatorClient = { id: string; slug: string; name: string };

// A creator with more than one client (say, two channels) gets a client
// dropdown, defaulting to all of them; with one client there's no dropdown.
async function load(supabase: Supabase, clientSlug: string) {
  const [{ data: deals }, { data: videos }, { data: assigned }] = await Promise.all([
    supabase.rpc("creator_deals"),
    supabase.rpc("creator_deliverables"),
    supabase.from("team_member_clients").select("clients(id, slug, name)"),
  ]);
  const clients = ((assigned ?? []) as { clients: CreatorClient | CreatorClient[] | null }[])
    .flatMap((row) => (Array.isArray(row.clients) ? row.clients : row.clients ? [row.clients] : []))
    .sort((a, b) => a.name.localeCompare(b.name));
  const selected = clients.length > 1 ? clients.find((c) => c.slug === clientSlug) : undefined;
  const shown = selected ? [selected] : clients;
  const shownIds = new Set(shown.map((c) => c.id));
  const nameById = new Map(clients.map((c) => [c.id, c.name]));
  const scopedDeals = ((deals ?? []) as CreatorDeal[]).filter((d) => shownIds.has(d.client_id));
  const scopedDealIds = new Set(scopedDeals.map((d) => d.id));
  const clientName =
    shown.length === 0 ? "Your deals" : shown.map((c) => c.name).join(" and ");
  return {
    clients,
    selectedSlug: selected?.slug ?? "",
    // Label cards with their client only when several are showing at once.
    clientLabel: (clientId: string) => (shown.length > 1 ? nameById.get(clientId) ?? "" : ""),
    deals: scopedDeals.map((d) => ({
      ...d,
      deal_value: d.deal_value == null ? null : Number(d.deal_value),
      agency_fee: d.agency_fee == null ? null : Number(d.agency_fee),
      creator_cut: d.creator_cut == null ? null : Number(d.creator_cut),
      received: Number(d.received ?? 0),
    })),
    videos: ((videos ?? []) as CreatorVideo[]).filter((v) => scopedDealIds.has(v.deal_id)),
    clientName,
  };
}

function CreatorClientFilter({
  clients,
  selectedSlug,
  basePath,
  allLabel,
}: {
  clients: CreatorClient[];
  selectedSlug: string;
  basePath: string;
  allLabel?: string;
}) {
  if (clients.length < 2) return null;
  return (
    <div className="mt-3">
      <ClientFilter
        clients={clients.map((c) => ({ slug: c.slug, name: c.name }))}
        clientSlug={selectedSlug}
        basePath={basePath}
        allLabel={allLabel}
      />
    </div>
  );
}

const videoName = (v: CreatorVideo) =>
  v.label || DELIVERABLE_TYPES.find((t) => t.value === v.type)?.label || v.type;

const dealName = (d: CreatorDeal) => d.brand_name || d.title;

// --- Dashboard --------------------------------------------------------------

// Closed deals → brand price, agency fee and the creator's take, with the fee
// grouped by rate. Paid share of their take follows what the brand has paid.
function moneySplit(deals: CreatorDeal[]): MoneySplit {
  let value = 0, fee = 0, takePaid = 0;
  const byRate = new Map<number, { deals: number; fee: number }>();
  for (const d of deals) {
    const v = d.deal_value ?? 0;
    const f = d.agency_fee ?? 0;
    value += v;
    fee += f;
    if (v > 0) {
      takePaid += (Math.min(d.received, v) / v) * (v - f);
      const pct = Math.round((f / v) * 100);
      const row = byRate.get(pct) ?? { deals: 0, fee: 0 };
      row.deals += 1;
      row.fee += f;
      byRate.set(pct, row);
    }
  }
  const take = value - fee;
  const label = (pct: number) => (pct === 20 ? "organic" : pct === 30 ? "referral" : "");
  return {
    value,
    fee,
    take,
    takePaid,
    takeWaiting: Math.max(take - takePaid, 0),
    byRate: [...byRate.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([pct, r]) => ({ pct, label: label(pct), ...r })),
  };
}

export async function CreatorDashboard({
  supabase,
  flash,
  clientSlug = "",
}: {
  supabase: Supabase;
  flash: { error?: string; missing?: string; done?: string };
  clientSlug?: string;
}) {
  const { deals, videos, clientName, clients, selectedSlug, clientLabel } = await load(supabase, clientSlug);
  const today = todayAgencyDay();
  const named = (d: CreatorDeal) => {
    const label = clientLabel(d.client_id);
    return label ? `${dealName(d)} (${label})` : dealName(d);
  };
  const dealById = new Map(deals.map((d) => [d.id, d]));

  const arrivals = deals.filter(
    (d) => d.stage === "awaiting_shipment" && d.physical_product && !d.product_arrived_on,
  );
  const filming = videos.filter((v) => v.stage === "ready_to_film");
  const refilms = videos.filter((v) => v.stage === "revision_refilm");
  const yourTurn = arrivals.length + filming.length + refilms.length;

  const upcoming = videos
    .filter((v) => v.post_on && v.post_on >= today && v.stage !== "complete")
    .sort((a, b) => (a.post_on ?? "").localeCompare(b.post_on ?? ""))
    .slice(0, 8);

  // The channels in view: the one picked in the dropdown, or all of them.
  const shownClientIds = (selectedSlug ? clients.filter((c) => c.slug === selectedSlug) : clients).map((c) => c.id);

  const flashMissing = flash.missing ? flash.missing.split("|") : [];

  return (
    <main className="flex min-h-full flex-col bg-[var(--os-bg)]">
      <header className="border-b border-[var(--os-border)] px-6 py-4">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--os-fg)]">Dashboard</h1>
        <p className="mt-0.5 text-sm text-[var(--os-sidebar)]">{clientName}: your inquiries, deals and money, and what&apos;s waiting on you.</p>
        <CreatorClientFilter
          clients={clients}
          selectedSlug={selectedSlug}
          basePath="/os/dashboard"
          allLabel="All channels"
        />
      </header>

      <div className="flex-1 bg-[var(--os-muted)]/15 px-6 py-6">
        {flash.error ? (
          <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{flash.error}</p>
        ) : null}
        {flashMissing.length > 0 ? (
          <p className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Not sent yet. Still needed: {flashMissing.join(", ")}
          </p>
        ) : null}
        {flash.done ? (
          <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{flash.done}</p>
        ) : null}

        <CreatorMetrics supabase={supabase} clientIds={shownClientIds} split={moneySplit(deals)} />


        <section className="mt-6 rounded-lg border border-[var(--os-border)] bg-[var(--os-bg)] shadow-sm">
          <div className="border-b border-[var(--os-border)] px-4 py-3">
            <h2 className="text-sm font-semibold text-[var(--os-fg)]">
              Your turn{yourTurn > 0 ? <span className="ml-2 rounded bg-red-600 px-1.5 text-xs text-white">{yourTurn}</span> : null}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--os-sidebar)]">Things only you can do. The team picks up from here.</p>
          </div>
          {yourTurn === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-[var(--os-sidebar)]">Nothing waiting on you right now.</p>
          ) : (
            <div className="divide-y divide-[var(--os-border)]/40">
              {arrivals.map((d) => (
                <form key={d.id} action={confirmArrival} className="flex flex-wrap items-end gap-3 px-4 py-4">
                  <input type="hidden" name="deal_id" value={d.id} />
                  <div className="min-w-48 flex-1">
                    <p className="text-sm font-medium text-[var(--os-fg)]">{named(d)}: product on its way</p>
                    <p className="text-xs text-[var(--os-sidebar)]">Tell us when it arrives so filming can be planned.</p>
                  </div>
                  <label className={labelClass}>
                    Arrived on
                    <input type="date" name="arrived_on" required defaultValue={today} className={inputClass} />
                  </label>
                  <button type="submit" className={buttonClass}>
                    It arrived
                  </button>
                </form>
              ))}

              {filming.map((v) => {
                const d = dealById.get(v.deal_id);
                const overdue = v.next_due_on && v.next_due_on < today;
                return (
                  <form key={v.id} id={`v-${v.id}`} action={saveFilming} className="px-4 py-4">
                    <input type="hidden" name="deliverable_id" value={v.id} />
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-medium text-[var(--os-fg)]">
                        Film {d ? named(d) : ""}: {videoName(v)}
                      </p>
                      <p className={`text-xs ${overdue ? "font-semibold text-red-600" : "text-[var(--os-sidebar)]"}`}>
                        {overdue ? "Overdue " : "Due "}
                        {fmtDay(v.next_due_on)}
                        {d?.post_deadline ? ` · posts by ${fmtDay(d.post_deadline)}` : ""}
                      </p>
                    </div>
                    {v.script_url ? (
                      <a href={v.script_url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-[var(--os-sidebar)] underline">
                        Open the script
                      </a>
                    ) : null}
                    <div className="mt-3 grid gap-3 sm:grid-cols-3">
                      <label className={labelClass}>
                        Planned film date
                        <input type="date" name="planned_film_on" defaultValue={v.planned_film_on ?? ""} className={inputClass} />
                      </label>
                      <label className={labelClass}>
                        Footage drive link
                        <input name="footage_url" defaultValue={v.footage_url ?? ""} className={inputClass} />
                      </label>
                      <label className={labelClass}>
                        Filmed on
                        <input type="date" name="filmed_on" defaultValue={v.filmed_on ?? ""} className={inputClass} />
                      </label>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="submit" name="send" value="0" className={quietButtonClass}>
                        Save
                      </button>
                      <button type="submit" name="send" value="1" className={buttonClass}>
                        Footage uploaded: send to editing →
                      </button>
                    </div>
                  </form>
                );
              })}

              {refilms.map((v) => {
                const d = dealById.get(v.deal_id);
                return (
                  <form key={v.id} id={`v-${v.id}`} action={saveRefilm} className="px-4 py-4">
                    <input type="hidden" name="deliverable_id" value={v.id} />
                    <p className="text-sm font-medium text-[var(--os-fg)]">
                      Re-film {d ? named(d) : ""}: {videoName(v)} (round {v.rounds})
                    </p>
                    {v.current_round_notes?.length ? (
                      <ul className="mt-2 list-disc pl-5 text-sm text-[var(--os-sidebar)]">
                        {v.current_round_notes.map((note) => (
                          <li key={note}>{note}</li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="mt-3 flex flex-wrap items-end gap-3">
                      <label className={`${labelClass} min-w-64 flex-1`}>
                        New footage link
                        <input name="new_footage_url" defaultValue={v.new_footage_url ?? ""} className={inputClass} />
                      </label>
                      <button type="submit" name="send" value="0" className={quietButtonClass}>
                        Save
                      </button>
                      <button type="submit" name="send" value="1" className={buttonClass}>
                        Send to the editor →
                      </button>
                    </div>
                  </form>
                );
              })}
            </div>
          )}
        </section>

        <section className="mt-6 rounded-lg border border-[var(--os-border)] bg-[var(--os-bg)] shadow-sm">
          <div className="border-b border-[var(--os-border)] px-4 py-3">
            <h2 className="text-sm font-semibold text-[var(--os-fg)]">Coming up</h2>
            <p className="mt-0.5 text-xs text-[var(--os-sidebar)]">Agreed post dates.</p>
          </div>
          {upcoming.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-[var(--os-sidebar)]">No post dates set yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--os-border)]/40 text-sm">
              {upcoming.map((v) => {
                const d = dealById.get(v.deal_id);
                return (
                  <li key={v.id} className="flex justify-between gap-3 px-4 py-2.5">
                    <span className="text-[var(--os-fg)]">
                      {d ? named(d) : ""}: {videoName(v)}
                    </span>
                    <span className="text-[var(--os-sidebar)]">{fmtDay(v.post_on)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}

// --- Deal tracker -----------------------------------------------------------

const CREATOR_COLUMNS: { key: string; level: "deal" | "video" }[] = [
  { key: "deal_made", level: "deal" },
  { key: "awaiting_shipment", level: "deal" },
  ...DELIVERABLE_STAGES.filter((s) => s.key !== "complete").map((s) => ({ key: s.key, level: "video" as const })),
  { key: "ar", level: "deal" },
  { key: "paid", level: "deal" },
];

type CreatorCard = {
  key: string;
  title: string;
  subtitle: string;
  due: string | null;
  overdue: boolean;
  yourTurn: boolean;
  cut: number | null;
  value: number | null;
  fee: number | null;
};

export async function CreatorBoard({
  supabase,
  clientSlug = "",
}: {
  supabase: Supabase;
  clientSlug?: string;
}) {
  const { deals, videos, clientName, clients, selectedSlug, clientLabel } = await load(supabase, clientSlug);
  const today = todayAgencyDay();
  const columns = new Map<string, CreatorCard[]>(CREATOR_COLUMNS.map((c) => [c.key, []]));
  const dealById = new Map(deals.map((d) => [d.id, d]));

  for (const d of deals) {
    if (d.stage === "in_production" || isArchived(d.closed_at) || !columns.has(d.stage)) continue;
    columns.get(d.stage)!.push({
      key: d.id,
      title: dealName(d),
      subtitle: [clientLabel(d.client_id), d.deliverable_requested.map(deliverableRequestLabel).join(", ")]
        .filter(Boolean)
        .join(" · "),
      due: d.stage === "paid" ? null : d.post_deadline,
      overdue: false,
      yourTurn: d.stage === "awaiting_shipment" && !!d.physical_product && !d.product_arrived_on,
      cut: d.creator_cut,
      value: d.deal_value,
      fee: d.agency_fee,
    });
  }
  for (const v of videos) {
    const d = dealById.get(v.deal_id);
    if (!d || d.stage !== "in_production" || !v.stage || !columns.has(v.stage)) continue;
    columns.get(v.stage)!.push({
      key: v.id,
      title: `${dealName(d)}: ${videoName(v)}`,
      subtitle: [
        clientLabel(d.client_id),
        v.rounds > 0 ? `${v.rounds} revision round${v.rounds === 1 ? "" : "s"}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
      due: v.next_due_on,
      overdue: !!v.next_due_on && v.next_due_on < today,
      yourTurn: v.owner_role === "creator",
      cut: null,
      value: null,
      fee: null,
    });
  }

  return (
    <main className="flex min-h-full flex-col bg-[var(--os-bg)]">
      <header className="border-b border-[var(--os-border)] px-6 py-4">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--os-fg)]">Deal tracker</h1>
        <p className="mt-0.5 text-sm text-[var(--os-sidebar)]">
          {clientName}. Deals move left to right. Videos show as their own cards while they&apos;re being made.
        </p>
        <CreatorClientFilter clients={clients} selectedSlug={selectedSlug} basePath="/os" allLabel="All channels" />
      </header>
      <div className="flex-1 overflow-x-auto bg-[var(--os-muted)]/15 px-4 py-4">
        <div className="flex min-h-[calc(100vh-10rem)] gap-3">
          {CREATOR_COLUMNS.map((col) => {
            const cards = columns.get(col.key) ?? [];
            return (
              <section key={col.key} className="flex w-[16rem] shrink-0 flex-col">
                <div className="rounded-lg border border-[var(--os-border)] bg-[var(--os-bg)] px-3 py-2.5 shadow-sm">
                  <h2 className="truncate text-sm font-semibold text-[var(--os-fg)]">{stageLabel(col.key)}</h2>
                  <p className="mt-0.5 text-xs text-[var(--os-sidebar)]">
                    {cards.length} {col.level === "video" ? "videos" : "deals"}
                  </p>
                </div>
                <div className="mt-2 flex flex-1 flex-col gap-2">
                  {cards.map((card) => (
                    <div
                      key={card.key}
                      className={`rounded-lg border bg-[var(--os-bg)] p-3 shadow-sm ${
                        card.overdue
                          ? "border-red-300 border-l-[3px] border-l-red-500"
                          : card.yourTurn
                            ? "border-[var(--os-accent)]"
                            : "border-[var(--os-border)]"
                      }`}
                    >
                      <p className="text-sm font-medium text-[var(--os-fg)]">{card.title}</p>
                      {card.subtitle ? <p className="mt-0.5 text-xs text-[var(--os-sidebar)]">{card.subtitle}</p> : null}
                      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-[var(--os-sidebar)]">
                        {card.yourTurn ? (
                          <span className="rounded bg-[var(--os-accent)] px-1.5 py-0.5 font-medium text-[var(--os-bg)]">Your turn</span>
                        ) : (
                          <span />
                        )}
                        {card.due ? (
                          <span className={card.overdue ? "font-semibold text-red-600" : ""}>
                            {card.overdue ? "Overdue " : "Due "}
                            {fmtDay(card.due)}
                          </span>
                        ) : null}
                      </div>
                      {card.cut != null ? (
                        <p className="mt-2 text-xs text-[var(--os-fg)]">
                          <span className="font-semibold">Your cut {money(card.cut)}</span>
                          <span className="text-[var(--os-sidebar)]">
                            {" "}
                            of {money(card.value)} · agency fee {money(card.fee)}
                          </span>
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </main>
  );
}
