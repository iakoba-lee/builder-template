import { canSee, isCreator, requirePage } from "@/lib/agency-os/access";
import {
  loadCreatorClientsAsAdmin,
  loadCreatorDealsAsAdmin,
  loadCreatorDeliverablesAsAdmin,
} from "@/lib/agency-os/creator-as-admin";
import { selectAllPages } from "@/lib/supabase/paginate";
import { todayAgencyDay } from "@/lib/link-schedule";
import {
  CALENDAR_DATE_KEYS,
  CREATOR_DATE_OPTIONS,
  STAFF_DATE_OPTIONS,
  type CalendarDateKey,
  type CalendarEvent,
} from "@/lib/agency-os/calendar";
import { CalendarClient } from "./calendar-client";

type DealRow = {
  id: string;
  client_id: string;
  title: string;
  stage: string;
  next_due_on: string | null;
  close_date: string | null;
  post_deadline: string | null;
  product_arrived_on: string | null;
};

type DeliverableRow = {
  id: string;
  deal_id: string;
  type: string;
  label: string | null;
  next_due_on: string | null;
  planned_film_on: string | null;
  filmed_on: string | null;
  draft_due_on: string | null;
  post_on: string | null;
  posted_on: string | null;
};

type PaymentRow = {
  id: string;
  deal_id: string;
  received_on: string;
};

function parseDateKey(raw: string | undefined, allowed: CalendarDateKey[]): CalendarDateKey {
  if (raw && CALENDAR_DATE_KEYS.has(raw) && allowed.includes(raw as CalendarDateKey)) {
    return raw as CalendarDateKey;
  }
  return "stage_due";
}

function parseMonth(raw: string | undefined, today: string): string {
  if (raw && /^\d{4}-\d{2}$/.test(raw)) return raw;
  return today.slice(0, 7);
}

function pushDealDate(
  events: CalendarEvent[],
  deal: { id: string; title: string },
  clientName: string,
  dateKey: CalendarDateKey,
  day: string | null | undefined,
  suffix = "",
) {
  if (!day) return;
  events.push({
    key: `${dateKey}:${deal.id}${suffix}`,
    dealId: deal.id,
    title: deal.title,
    clientName,
    day,
    dateKey,
  });
}

function videoLabel(type: string, label: string | null) {
  return label || type.replaceAll("_", " ");
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string; date?: string; month?: string }>;
}) {
  const { supabase, effective, viewAs } = await requirePage("calendar");
  const { client: clientSlug = "", date: dateRaw, month: monthRaw } = await searchParams;
  const today = todayAgencyDay();
  const creator = isCreator(effective);
  const dateOptions = creator ? CREATOR_DATE_OPTIONS : STAFF_DATE_OPTIONS;
  const dateKey = parseDateKey(
    dateRaw,
    dateOptions.map((o) => o.value),
  );
  const month = parseMonth(monthRaw, today);
  const linkDeals = canSee("deal", effective);

  if (creator) {
    return (
      <CreatorCalendar
        supabase={supabase}
        asMemberId={viewAs?.id ?? null}
        clientSlug={clientSlug}
        dateKey={dateKey}
        month={month}
        today={today}
        linkDeals={linkDeals}
      />
    );
  }

  type ClientRow = { id: string; slug: string; name: string };

  const [{ data: clients }, { data: assigned }, allDeals, deliverables, payments] = await Promise.all([
    supabase.from("clients").select("id, slug, name").order("name"),
    effective.id
      ? supabase.from("team_member_clients").select("client_id").eq("team_member_id", effective.id)
      : Promise.resolve({ data: [] as { client_id: string }[] }),
    selectAllPages<DealRow>(
      (from, to) =>
        supabase
          .from("deals")
          .select(
            "id, client_id, title, stage, next_due_on, close_date, post_deadline, product_arrived_on",
          )
          .neq("stage", "lost")
          .order("id", { ascending: true })
          .range(from, to),
      "calendar deals",
    ),
    selectAllPages<DeliverableRow>(
      (from, to) =>
        supabase
          .from("deliverables")
          .select(
            "id, deal_id, type, label, next_due_on, planned_film_on, filmed_on, draft_due_on, post_on, posted_on",
          )
          .order("id", { ascending: true })
          .range(from, to),
      "calendar deliverables",
    ),
    selectAllPages<PaymentRow>(
      (from, to) =>
        supabase
          .from("payments")
          .select("id, deal_id, received_on")
          .order("id", { ascending: true })
          .range(from, to),
      "calendar payments",
    ),
  ]);

  const assignedIds = new Set((assigned ?? []).map((a) => a.client_id));
  // When an admin views as a non-admin, admin RLS still returns every deal;
  // keep only that person's channels so the view matches theirs (as the
  // dashboard does).
  const deals = allDeals.filter((d) => effective.isAdmin || assignedIds.has(d.client_id));
  // The dropdown lists clients this person can work on, plus any client that
  // already has a visible deal (same idea as the board).
  const visibleDealClientIds = new Set(deals.map((d) => d.client_id));
  const clientList = ((clients ?? []) as ClientRow[]).filter(
    (c) =>
      visibleDealClientIds.has(c.id) ||
      effective.isAdmin ||
      assignedIds.has(c.id),
  );
  const selectedClient = clientList.find((c) => c.slug === clientSlug);
  const clientById = new Map(((clients ?? []) as ClientRow[]).map((c) => [c.id, c]));
  const visibleDeals = selectedClient
    ? deals.filter((d) => d.client_id === selectedClient.id)
    : deals;
  const dealById = new Map(visibleDeals.map((d) => [d.id, d]));
  const events: CalendarEvent[] = [];

  for (const d of visibleDeals) {
    const clientName = clientById.get(d.client_id)?.name ?? "";
    pushDealDate(events, d, clientName, "stage_due", d.next_due_on);
    pushDealDate(events, d, clientName, "close_date", d.close_date);
    pushDealDate(events, d, clientName, "post_deadline", d.post_deadline);
    pushDealDate(events, d, clientName, "product_arrived_on", d.product_arrived_on);
  }

  for (const v of deliverables) {
    const d = dealById.get(v.deal_id);
    if (!d) continue;
    const clientName = clientById.get(d.client_id)?.name ?? "";
    const title = `${d.title} — ${videoLabel(v.type, v.label)}`;
    const item = { id: d.id, title };
    pushDealDate(events, item, clientName, "stage_due", v.next_due_on, `:v:${v.id}`);
    pushDealDate(events, item, clientName, "planned_film_on", v.planned_film_on, `:v:${v.id}`);
    pushDealDate(events, item, clientName, "filmed_on", v.filmed_on, `:v:${v.id}`);
    pushDealDate(events, item, clientName, "draft_due_on", v.draft_due_on, `:v:${v.id}`);
    pushDealDate(events, item, clientName, "post_on", v.post_on, `:v:${v.id}`);
    pushDealDate(events, item, clientName, "posted_on", v.posted_on, `:v:${v.id}`);
  }

  for (const p of payments) {
    const d = dealById.get(p.deal_id);
    if (!d) continue;
    const clientName = clientById.get(d.client_id)?.name ?? "";
    pushDealDate(events, d, clientName, "date_paid", p.received_on, `:p:${p.id}`);
  }

  return (
    <CalendarClient
      events={events}
      dateKey={dateKey}
      month={month}
      today={today}
      clients={clientList.map((c) => ({ slug: c.slug, name: c.name }))}
      clientSlug={clientSlug}
      dateOptions={dateOptions}
      linkDeals={linkDeals}
    />
  );
}

async function CreatorCalendar({
  supabase,
  asMemberId,
  clientSlug,
  dateKey,
  month,
  today,
  linkDeals,
}: {
  supabase: Awaited<ReturnType<typeof requirePage>>["supabase"];
  asMemberId: string | null;
  clientSlug: string;
  dateKey: CalendarDateKey;
  month: string;
  today: string;
  linkDeals: boolean;
}) {
  type CreatorClient = { id: string; slug: string; name: string };

  let clients: CreatorClient[];
  let deals: {
    id: string;
    client_id: string;
    title: string;
    next_due_on?: string | null;
    close_date: string | null;
    post_deadline: string | null;
    product_arrived_on: string | null;
  }[];
  let videos: {
    id: string;
    deal_id: string;
    type: string;
    label: string | null;
    next_due_on: string | null;
    planned_film_on: string | null;
    filmed_on: string | null;
    post_on: string | null;
    posted_on: string | null;
  }[];

  if (asMemberId) {
    clients = await loadCreatorClientsAsAdmin(supabase, asMemberId);
    const clientIds = clients.map((c) => c.id);
    const [adminDeals, adminVideos] = await Promise.all([
      loadCreatorDealsAsAdmin(supabase, clientIds),
      loadCreatorDeliverablesAsAdmin(supabase, clientIds),
    ]);
    deals = adminDeals;
    videos = adminVideos;
  } else {
    const [{ data: dealRows }, { data: videoRows }, { data: assigned }] = await Promise.all([
      supabase.rpc("creator_deals"),
      supabase.rpc("creator_deliverables"),
      supabase.from("team_member_clients").select("clients(id, slug, name)"),
    ]);
    clients = ((assigned ?? []) as { clients: CreatorClient | CreatorClient[] | null }[])
      .flatMap((row) => (Array.isArray(row.clients) ? row.clients : row.clients ? [row.clients] : []))
      .sort((a, b) => a.name.localeCompare(b.name));
    deals = (dealRows ?? []) as typeof deals;
    videos = (videoRows ?? []) as typeof videos;
  }

  const selected = clients.length > 1 ? clients.find((c) => c.slug === clientSlug) : undefined;
  const shown = selected ? [selected] : clients;
  const shownIds = new Set(shown.map((c) => c.id));
  const nameById = new Map(clients.map((c) => [c.id, c.name]));
  const scopedDeals = deals.filter((d) => shownIds.has(d.client_id));
  const scopedDealIds = new Set(scopedDeals.map((d) => d.id));
  const dealById = new Map(scopedDeals.map((d) => [d.id, d]));
  const events: CalendarEvent[] = [];

  for (const d of scopedDeals) {
    const clientName = shown.length > 1 ? nameById.get(d.client_id) ?? "" : "";
    // creator_deals has no next_due_on; stage due comes from deliverables only.
    pushDealDate(events, d, clientName, "close_date", d.close_date);
    pushDealDate(events, d, clientName, "post_deadline", d.post_deadline);
    pushDealDate(events, d, clientName, "product_arrived_on", d.product_arrived_on);
  }

  for (const v of videos.filter((vid) => scopedDealIds.has(vid.deal_id))) {
    const d = dealById.get(v.deal_id);
    if (!d) continue;
    const clientName = shown.length > 1 ? nameById.get(d.client_id) ?? "" : "";
    const title = `${d.title} — ${videoLabel(v.type, v.label)}`;
    const item = { id: d.id, title };
    pushDealDate(events, item, clientName, "stage_due", v.next_due_on, `:v:${v.id}`);
    pushDealDate(events, item, clientName, "planned_film_on", v.planned_film_on, `:v:${v.id}`);
    pushDealDate(events, item, clientName, "filmed_on", v.filmed_on, `:v:${v.id}`);
    pushDealDate(events, item, clientName, "post_on", v.post_on, `:v:${v.id}`);
    pushDealDate(events, item, clientName, "posted_on", v.posted_on, `:v:${v.id}`);
  }

  return (
    <CalendarClient
      events={events}
      dateKey={dateKey}
      month={month}
      today={today}
      clients={clients.length > 1 ? clients.map((c) => ({ slug: c.slug, name: c.name })) : []}
      clientSlug={selected?.slug ?? ""}
      dateOptions={CREATOR_DATE_OPTIONS}
      linkDeals={linkDeals}
    />
  );
}
