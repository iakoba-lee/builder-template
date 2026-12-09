import Link from "next/link";
import { requireTeamMember } from "@/lib/data";
import { BOARD_COLUMNS, ROLE_LABELS, isArchived, stageLabel } from "@/lib/agency-os/stages";
import { todayAgencyDay } from "@/lib/link-schedule";
import { fmtDay, type Member } from "./ui";

type Card = {
  key: string;
  dealId: string;
  title: string;
  clientName: string;
  ownerName: string;
  due: string | null;
  overdue: boolean;
};

export default async function DealsBoard({
  searchParams,
}: {
  searchParams: Promise<{ client?: string; mine?: string }>;
}) {
  const { supabase, member } = await requireTeamMember();
  const { client: clientSlug = "", mine = "" } = await searchParams;
  const today = todayAgencyDay();

  const [{ data: clients }, { data: members }, { data: deals }, { data: deliverables }] =
    await Promise.all([
      supabase.from("clients").select("id, slug, name").order("name"),
      supabase.from("team_members").select("id, display_name, role"),
      supabase
        .from("deals")
        .select("id, client_id, title, stage, owner_role, owner_member_id, next_due_on, closed_at")
        .neq("stage", "lost"),
      supabase
        .from("deliverables")
        .select("id, deal_id, type, label, stage, owner_role, owner_member_id, next_due_on")
        .not("stage", "is", null)
        .neq("stage", "complete"),
    ]);

  // Only clients this person can work on have deals; the filter lists those.
  const visibleClientIds = new Set((deals ?? []).map((d) => d.client_id));
  const clientList = (clients ?? []).filter(
    (c) => visibleClientIds.has(c.id) || member.isAdmin,
  );
  const clientById = new Map((clients ?? []).map((c) => [c.id, c]));
  const memberById = new Map(((members ?? []) as Member[]).map((m) => [m.id, m]));
  const selectedClient = clientList.find((c) => c.slug === clientSlug);

  const ownerName = (memberId: string | null, role: string | null) =>
    (memberId && memberById.get(memberId)?.display_name) ||
    (role ? ROLE_LABELS[role] ?? role : "Unowned");

  const openDeals = (deals ?? []).filter(
    (d) =>
      !isArchived(d.closed_at) &&
      (!selectedClient || d.client_id === selectedClient.id),
  );
  const dealById = new Map(openDeals.map((d) => [d.id, d]));

  const columns = new Map<string, Card[]>(BOARD_COLUMNS.map((c) => [c.key, []]));
  const keep = (ownerId: string | null) => !mine || ownerId === member.id;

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
    });
  }
  for (const v of deliverables ?? []) {
    const d = dealById.get(v.deal_id);
    if (!d || d.stage !== "in_production" || !columns.has(v.stage) || !keep(v.owner_member_id)) continue;
    columns.get(v.stage)!.push({
      key: v.id,
      dealId: d.id,
      title: `${d.title} — ${v.label || v.type.replace("_", " ")}`,
      clientName: clientById.get(d.client_id)?.name ?? "",
      ownerName: ownerName(v.owner_member_id, v.owner_role),
      due: v.next_due_on,
      overdue: !!v.next_due_on && v.next_due_on < today,
    });
  }
  for (const cards of columns.values()) {
    cards.sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  }

  const overdueCount = [...columns.values()].flat().filter((c) => c.overdue).length;
  const filterHref = (params: { client?: string; mine?: string }) => {
    const qs = new URLSearchParams();
    const c = params.client ?? clientSlug;
    const m = params.mine ?? mine;
    if (c) qs.set("client", c);
    if (m) qs.set("mine", m);
    const s = qs.toString();
    return `/admin/deals${s ? `?${s}` : ""}`;
  };

  return (
    <main className="px-8 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-[#2f6bff]">Deals</h1>
          <p className="mt-1 text-sm text-neutral-600">
            {overdueCount > 0 ? (
              <span className="font-medium text-red-600">{overdueCount} overdue. </span>
            ) : null}
            Deals move left to right. Videos show as their own cards while in production.
          </p>
        </div>
        <Link
          href="/admin/deals/new"
          className="rounded-lg bg-[#2f6bff] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2457d6]"
        >
          New deal
        </Link>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
        <Link
          href={filterHref({ client: "" })}
          className={`rounded-full px-3 py-1 ${!selectedClient ? "bg-[#111] text-white" : "bg-white text-neutral-700"}`}
        >
          All clients
        </Link>
        {clientList.map((c) => (
          <Link
            key={c.id}
            href={filterHref({ client: c.slug })}
            className={`rounded-full px-3 py-1 ${selectedClient?.id === c.id ? "bg-[#111] text-white" : "bg-white text-neutral-700"}`}
          >
            {c.name}
          </Link>
        ))}
        <span className="mx-2 h-4 w-px bg-black/10" />
        <Link
          href={filterHref({ mine: mine ? "" : "1" })}
          className={`rounded-full px-3 py-1 ${mine ? "bg-[#2f6bff] text-white" : "bg-white text-neutral-700"}`}
        >
          Only mine
        </Link>
      </div>

      <div className="mt-6 flex gap-3 overflow-x-auto pb-4">
        {BOARD_COLUMNS.map((col) => {
          const cards = columns.get(col.key) ?? [];
          return (
            <section
              key={col.key}
              className={`w-60 shrink-0 rounded-xl p-2 ${col.level === "deliverable" ? "bg-[#e3e8f1]" : "bg-[#dfe4ec]"}`}
            >
              <h2 className="flex items-center justify-between px-1 pb-2 text-xs font-semibold uppercase tracking-wide text-neutral-600">
                {stageLabel(col.key)}
                <span className="rounded bg-white/70 px-1.5 text-neutral-500">{cards.length}</span>
              </h2>
              <div className="flex flex-col gap-2">
                {cards.map((card) => (
                  <Link
                    key={card.key}
                    href={`/admin/deals/${card.dealId}`}
                    className={`block rounded-lg bg-white p-3 shadow-sm hover:ring-2 hover:ring-[#2f6bff]/40 ${card.overdue ? "border-l-4 border-red-500" : ""}`}
                  >
                    <p className="text-sm font-medium text-neutral-900">{card.title}</p>
                    <p className="mt-0.5 text-xs text-neutral-500">{card.clientName}</p>
                    <div className="mt-2 flex items-center justify-between text-xs">
                      <span className="truncate text-neutral-600">{card.ownerName}</span>
                      {card.due ? (
                        <span className={card.overdue ? "font-semibold text-red-600" : "text-neutral-500"}>
                          {card.overdue ? "Overdue " : "Due "}
                          {fmtDay(card.due)}
                        </span>
                      ) : null}
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}
