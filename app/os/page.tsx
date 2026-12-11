import Link from "next/link";
import { Suspense } from "react";
import { canSee, isCreator, requirePage } from "@/lib/agency-os/access";
import { CreatorBoard } from "./creator-views";
import { BOARD_COLUMNS, ROLE_LABELS, isArchived, stageLabel } from "@/lib/agency-os/stages";
import { todayAgencyDay } from "@/lib/link-schedule";
import { selectAllPages } from "@/lib/supabase/paginate";
import { BoardFilters } from "./board-filters";
import { NewDealModal } from "./new-deal-modal";
import { fmtDay, money, type Member } from "./ui";

function newDealHref(search?: { client?: string; mine?: string }) {
  const next = new URLSearchParams();
  if (search?.client) next.set("client", search.client);
  if (search?.mine) next.set("mine", search.mine);
  next.set("new", "1");
  return `/os?${next.toString()}`;
}

type Card = {
  key: string;
  dealId: string;
  title: string;
  clientName: string;
  ownerName: string;
  due: string | null;
  overdue: boolean;
  value: number | null;
};

export default async function DealsBoard({
  searchParams,
}: {
  searchParams: Promise<{ client?: string; mine?: string; new?: string; error?: string }>;
}) {
  const { supabase, effective, viewAs } = await requirePage("tracker");
  const { client: clientSlug = "", mine = "" } = await searchParams;
  if (isCreator(effective)) {
    return (
      <CreatorBoard
        supabase={supabase}
        clientSlug={clientSlug}
        asMemberId={viewAs?.id ?? null}
      />
    );
  }
  const mayCreate = canSee("new_deal", effective) && !viewAs;
  const today = todayAgencyDay();

  type BoardDeal = {
    id: string;
    client_id: string;
    title: string;
    stage: string;
    owner_role: string | null;
    owner_member_id: string | null;
    next_due_on: string | null;
    closed_at: string | null;
    deal_value: number | null;
  };
  type BoardDeliverable = {
    id: string;
    deal_id: string;
    type: string;
    label: string | null;
    stage: string | null;
    owner_role: string | null;
    owner_member_id: string | null;
    next_due_on: string | null;
  };

  const [{ data: clients }, { data: assigned }, { data: members }, deals, deliverables] =
    await Promise.all([
      supabase.from("clients").select("id, slug, name").order("name"),
      effective.id
        ? supabase.from("team_member_clients").select("client_id").eq("team_member_id", effective.id)
        : Promise.resolve({ data: [] as { client_id: string }[] }),
      supabase.from("team_members").select("id, display_name, role"),
      selectAllPages<BoardDeal>(
        (from, to) =>
          supabase
            .from("deals")
            .select(
              "id, client_id, title, stage, owner_role, owner_member_id, next_due_on, closed_at, deal_value",
            )
            .neq("stage", "lost")
            .order("id", { ascending: true })
            .range(from, to),
        "deals",
      ),
      selectAllPages<BoardDeliverable>(
        (from, to) =>
          supabase
            .from("deliverables")
            .select("id, deal_id, type, label, stage, owner_role, owner_member_id, next_due_on")
            .not("stage", "is", null)
            .neq("stage", "complete")
            .order("id", { ascending: true })
            .range(from, to),
        "deliverables",
      ),
    ]);

  const assignedIds = new Set((assigned ?? []).map((a) => a.client_id));
  const dealsForView = deals.filter(
    (d) => effective.isAdmin || assignedIds.has(d.client_id),
  );
  // Only clients this person can work on have deals; the filter lists those.
  const visibleClientIds = new Set(dealsForView.map((d) => d.client_id));
  const clientList = (clients ?? []).filter(
    (c) => visibleClientIds.has(c.id) || effective.isAdmin,
  );
  const newDealClients = (clients ?? [])
    .filter((c) => effective.isAdmin || assignedIds.has(c.id))
    .map((c) => ({ id: c.id, name: c.name }));
  const clientById = new Map((clients ?? []).map((c) => [c.id, c]));
  const memberById = new Map(((members ?? []) as Member[]).map((m) => [m.id, m]));
  const selectedClient = clientList.find((c) => c.slug === clientSlug);

  const ownerName = (memberId: string | null, role: string | null) =>
    (memberId && memberById.get(memberId)?.display_name) ||
    (role ? ROLE_LABELS[role] ?? role : "Unowned");

  const openDeals = dealsForView.filter(
    (d) =>
      !isArchived(d.closed_at) &&
      (!selectedClient || d.client_id === selectedClient.id),
  );
  const dealById = new Map(openDeals.map((d) => [d.id, d]));

  const columns = new Map<string, Card[]>(BOARD_COLUMNS.map((c) => [c.key, []]));
  const keep = (ownerId: string | null) => !mine || ownerId === effective.id;

  for (const d of openDeals) {
    if (d.stage === "in_production" || !columns.has(d.stage) || !keep(d.owner_member_id)) continue;
    const open = d.stage !== "paid";
    columns.get(d.stage)!.push({
      key: d.id,
      dealId: d.id,
      title: d.title,
      clientName: clientById.get(d.client_id)?.name ?? "",
      ownerName: ownerName(d.owner_member_id, d.owner_role),
      due: open ? d.next_due_on : null,
      overdue: open && !!d.next_due_on && d.next_due_on < today,
      value: d.deal_value == null ? null : Number(d.deal_value),
    });
  }
  for (const v of deliverables) {
    const d = dealById.get(v.deal_id);
    const stage = v.stage;
    if (!d || !stage || d.stage !== "in_production" || !columns.has(stage) || !keep(v.owner_member_id)) continue;
    columns.get(stage)!.push({
      key: v.id,
      dealId: d.id,
      title: `${d.title} — ${v.label || v.type.replace("_", " ")}`,
      clientName: clientById.get(d.client_id)?.name ?? "",
      ownerName: ownerName(v.owner_member_id, v.owner_role),
      due: v.next_due_on,
      overdue: !!v.next_due_on && v.next_due_on < today,
      value: null,
    });
  }
  for (const cards of columns.values()) {
    cards.sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  }

  const overdueCount = [...columns.values()].flat().filter((c) => c.overdue).length;

  return (
    <main className="flex min-h-full flex-col bg-[var(--os-bg)]">
      <header className="border-b border-[var(--os-border)] px-6 py-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--os-fg)]">Deal tracker</h1>
          {overdueCount > 0 ? (
            <p className="mt-0.5 text-sm text-[var(--os-sidebar)]">
              <span className="font-medium text-red-600">{overdueCount} overdue</span>
              {" · "}
              Deals move left to right. Videos show as their own cards in production.
            </p>
          ) : (
            <p className="mt-0.5 text-sm text-[var(--os-sidebar)]">
              Deals move left to right. Videos show as their own cards in production.
            </p>
          )}
        </div>

        <BoardFilters
          clients={clientList.map((c) => ({ slug: c.slug, name: c.name }))}
          clientSlug={clientSlug}
          mine={!!mine}
          newDealHref={mayCreate ? newDealHref({ client: clientSlug, mine }) : null}
        />
      </header>

      <div className="flex-1 overflow-x-auto bg-[var(--os-muted)]/15 px-4 py-4">
        <div className="flex min-h-[calc(100vh-12rem)] gap-3">
          {BOARD_COLUMNS.map((col) => {
            const cards = columns.get(col.key) ?? [];
            const unit = col.level === "deliverable" ? "videos" : "deals";
            return (
              <section key={col.key} className="flex w-[17.5rem] shrink-0 flex-col">
                <div className="rounded-lg border border-[var(--os-border)] bg-[var(--os-bg)] shadow-sm">
                  <div className="h-1 rounded-t-lg bg-[var(--os-accent)]" />
                  <div className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--os-accent)]" aria-hidden />
                      <h2 className="truncate text-sm font-semibold text-[var(--os-fg)]">
                        {stageLabel(col.key)}
                      </h2>
                    </div>
                    <p className="mt-1 text-xs text-[var(--os-sidebar)]">
                      {cards.length} {unit}
                    </p>
                  </div>
                </div>

                <div className="mt-2 flex flex-1 flex-col gap-2">
                  {cards.map((card) => (
                    <Link
                      key={card.key}
                      href={`/os/deals/${card.dealId}`}
                      className={`block rounded-lg border bg-[var(--os-bg)] p-3 shadow-sm transition-colors hover:border-[var(--os-accent)] ${
                        card.overdue
                          ? "border-red-300 border-l-[3px] border-l-red-500"
                          : "border-[var(--os-border)]"
                      }`}
                    >
                      <p className="text-sm font-medium text-[var(--os-fg)]">{card.title}</p>
                      <p className="mt-0.5 text-xs text-[var(--os-sidebar)]">{card.clientName}</p>
                      <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-[var(--os-sidebar)]">
                        <span className="truncate">{card.ownerName}</span>
                        {card.due ? (
                          <span
                            className={
                              card.overdue ? "shrink-0 font-semibold text-red-600" : "shrink-0"
                            }
                          >
                            {card.overdue ? "Overdue " : "Due "}
                            {fmtDay(card.due)}
                          </span>
                        ) : null}
                      </div>
                      {card.value != null ? (
                        <p className="mt-2 text-xs font-medium text-[var(--os-fg)]">{money(card.value)}</p>
                      ) : null}
                    </Link>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      <Suspense fallback={null}>
        {mayCreate ? <NewDealModal clients={newDealClients} /> : null}
      </Suspense>
    </main>
  );
}
