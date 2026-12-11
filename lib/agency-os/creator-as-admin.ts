import { agencyDay } from "@/lib/link-schedule";
import { selectAllPages } from "@/lib/supabase/paginate";

// Admin look-around for a creator: same filters as creator_deals() /
// creator_deliverables() / creator_deal_metrics(), but queried through the
// admin's table access. Used when viewing as a creator so we don't depend on
// migration 0020's optional p_as_member_id being applied yet.

const CONFIRMED = ["deal_made", "awaiting_shipment", "in_production", "ar", "paid"] as const;

type Supabase = {
  from: (table: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  rpc: (fn: string, args?: Record<string, unknown>) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

export type AdminCreatorDeal = {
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

export type AdminCreatorVideo = {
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

export type AdminCreatorMetric = {
  client_id: string;
  stage: string;
  lead_type: "organic" | "referral" | null;
  source: string | null;
  inquired_on: string;
  closed_on: string | null;
  deal_value: number | null;
  received: number;
};

function feeOf(dealValue: number | null, commissionAmount: number | null, commissionPct: number | null) {
  if (commissionAmount != null) return Number(commissionAmount);
  if (dealValue == null || commissionPct == null) return null;
  return Math.round(dealValue * commissionPct) / 100;
}

export async function loadCreatorClientsAsAdmin(
  supabase: Supabase,
  asMemberId: string,
): Promise<{ id: string; slug: string; name: string }[]> {
  const { data } = await supabase
    .from("team_member_clients")
    .select("clients(id, slug, name)")
    .eq("team_member_id", asMemberId);
  return ((data ?? []) as { clients: { id: string; slug: string; name: string } | { id: string; slug: string; name: string }[] | null }[])
    .flatMap((row) => (Array.isArray(row.clients) ? row.clients : row.clients ? [row.clients] : []))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadCreatorDealsAsAdmin(
  supabase: Supabase,
  clientIds: string[],
): Promise<AdminCreatorDeal[]> {
  if (clientIds.length === 0) return [];
  const data = await selectAllPages<Record<string, unknown>>(
    (from, to) =>
      supabase
        .from("deals")
        .select(
          "id, client_id, title, stage, deliverable_requested, post_deadline, physical_product, product_arrived_on, close_date, deal_value, commission_amount, commission_pct, closed_at, organizations!deals_brand_org_id_fkey(name), payments(amount)",
        )
        .in("client_id", clientIds)
        .in("stage", [...CONFIRMED])
        .order("id", { ascending: true })
        .range(from, to),
    "creator deals",
  );

  return data.map((d) => {
    const value = d.deal_value == null ? null : Number(d.deal_value);
    const fee = feeOf(value, d.commission_amount as number | null, d.commission_pct as number | null);
    const org = d.organizations as { name: string } | { name: string }[] | null;
    const brand = Array.isArray(org) ? org[0]?.name ?? null : org?.name ?? null;
    const payments = (d.payments as { amount: number }[] | null) ?? [];
    const received = payments.reduce((sum, p) => sum + Number(p.amount ?? 0), 0);
    return {
      id: d.id as string,
      client_id: d.client_id as string,
      title: d.title as string,
      brand_name: brand,
      stage: d.stage as string,
      deliverable_requested: (d.deliverable_requested as string[]) ?? [],
      post_deadline: (d.post_deadline as string | null) ?? null,
      physical_product: (d.physical_product as boolean | null) ?? null,
      product_arrived_on: (d.product_arrived_on as string | null) ?? null,
      close_date: (d.close_date as string | null) ?? null,
      deal_value: value,
      agency_fee: fee,
      creator_cut: value == null || fee == null ? null : value - fee,
      received,
      closed_at: (d.closed_at as string | null) ?? null,
    };
  });
}

export async function loadCreatorDeliverablesAsAdmin(
  supabase: Supabase,
  clientIds: string[],
): Promise<AdminCreatorVideo[]> {
  if (clientIds.length === 0) return [];
  const rows = await selectAllPages<Record<string, unknown>>(
    (from, to) =>
      supabase
        .from("deliverables")
        .select(
          "id, deal_id, type, label, stage, owner_role, next_due_on, script_url, planned_film_on, filmed_on, footage_url, post_on, posted_on, deals!inner(client_id, stage), revision_rounds(id, round_number, new_footage_url, revision_items(text, position))",
        )
        .in("deals.client_id", clientIds)
        .in("deals.stage", [...CONFIRMED])
        .order("id", { ascending: true })
        .range(from, to),
    "creator deliverables",
  );
  const videos: AdminCreatorVideo[] = [];

  for (const v of rows) {
    const rounds = ((v.revision_rounds as Record<string, unknown>[] | null) ?? [])
      .slice()
      .sort((a, b) => Number(b.round_number) - Number(a.round_number));
    const current = rounds[0] ?? null;
    const notes = current
      ? (((current.revision_items as { text: string; position: number }[] | null) ?? [])
          .slice()
          .sort((a, b) => a.position - b.position)
          .map((i) => i.text))
      : null;
    let missing: string[] = [];
    if (v.owner_role === "creator") {
      const { data: miss } = await supabase.rpc("deliverable_missing", {
        p_deliverable_id: v.id,
      });
      missing = (miss as string[]) ?? [];
    }
    videos.push({
      id: v.id as string,
      deal_id: v.deal_id as string,
      type: v.type as string,
      label: (v.label as string | null) ?? null,
      stage: (v.stage as string | null) ?? null,
      owner_role: (v.owner_role as string | null) ?? null,
      next_due_on: (v.next_due_on as string | null) ?? null,
      script_url: (v.script_url as string | null) ?? null,
      planned_film_on: (v.planned_film_on as string | null) ?? null,
      filmed_on: (v.filmed_on as string | null) ?? null,
      footage_url: (v.footage_url as string | null) ?? null,
      post_on: (v.post_on as string | null) ?? null,
      posted_on: (v.posted_on as string | null) ?? null,
      rounds: rounds.length,
      current_round_id: current ? (current.id as string) : null,
      current_round_notes: notes,
      new_footage_url: current ? ((current.new_footage_url as string | null) ?? null) : null,
      missing,
    });
  }
  return videos;
}

export async function loadCreatorMetricsAsAdmin(
  supabase: Supabase,
  clientIds: string[],
): Promise<AdminCreatorMetric[]> {
  if (clientIds.length === 0) return [];
  const data = await selectAllPages<Record<string, unknown>>(
    (from, to) =>
      supabase
        .from("deals")
        .select("client_id, stage, lead_type, channel, created_at, close_date, deal_value, payments(amount)")
        .in("client_id", clientIds)
        .order("id", { ascending: true })
        .range(from, to),
    "creator metrics",
  );

  return data.map((d) => {
    const stage = d.stage as string;
    const confirmed = (CONFIRMED as readonly string[]).includes(stage);
    const payments = (d.payments as { amount: number }[] | null) ?? [];
    const received = payments.reduce((sum, p) => sum + Number(p.amount ?? 0), 0);
    const source = String(d.channel ?? "").trim() || null;
    const lead = d.lead_type === "organic" || d.lead_type === "referral" ? d.lead_type : null;
    return {
      client_id: d.client_id as string,
      stage,
      lead_type: lead,
      source,
      inquired_on: agencyDay(d.created_at as string),
      closed_on: confirmed
        ? ((d.close_date as string | null) ?? agencyDay(d.created_at as string))
        : null,
      deal_value: d.deal_value == null ? null : Number(d.deal_value),
      received,
    };
  });
}
