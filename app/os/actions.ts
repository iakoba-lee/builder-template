"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeamMember, type TeamMember } from "@/lib/data";
import { requirePage } from "@/lib/agency-os/access";
import {
  ALL_DEAL_FIELDS,
  ALL_DELIVERABLE_FIELDS,
  type FieldDef,
} from "@/lib/agency-os/stages";
import { viewAsWriteBlocked } from "@/lib/agency-os/view-as";
import { shiftAgencyDay, todayAgencyDay } from "@/lib/link-schedule";

// Every action re-checks the session; row-level security decides what the
// person can actually read or write (spec 003). Stage changes go only
// through move_deal() / move_deliverable(), which enforce the gates.

type Supabase = Awaited<ReturnType<typeof requireTeamMember>>["supabase"];

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function refuseIfViewingAs(viewAs: TeamMember | null, dealId?: string): void {
  const message = viewAsWriteBlocked(viewAs);
  if (!message) return;
  if (dealId) fail(dealId, message);
  redirect(`/os?error=${encodeURIComponent(message)}`);
}

function back(dealId: string, params: Record<string, string> = {}, hash = ""): never {
  const qs = new URLSearchParams(params).toString();
  revalidatePath(`/os/deals/${dealId}`);
  revalidatePath("/os");
  redirect(`/os/deals/${dealId}${qs ? `?${qs}` : ""}${hash ? `#${hash}` : ""}`);
}

function fail(dealId: string, message: string, hash = ""): never {
  back(dealId, { error: message }, hash);
}

function normalizeUrl(raw: string): string {
  if (!raw) return "";
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

// Turn the submitted form into column values for the listed fields only.
// A hidden "fields" input names every field the form rendered, so an
// unticked checkbox saves as false instead of being skipped.
function parseFields(formData: FormData, defs: FieldDef[]) {
  const rendered = new Set(str(formData, "fields").split(",").filter(Boolean));
  const values: Record<string, unknown> = {};
  for (const def of defs) {
    if (!rendered.has(def.key)) continue;
    const raw = str(formData, def.key);
    switch (def.type) {
      case "bool":
        values[def.key] = formData.get(def.key) === "on";
        break;
      case "yesno":
        values[def.key] = raw === "yes" ? true : raw === "no" ? false : null;
        break;
      case "number":
        values[def.key] = raw === "" ? null : Number(raw);
        break;
      case "url":
        values[def.key] = raw ? normalizeUrl(raw) : null;
        break;
      case "multiselect":
        values[def.key] = formData
          .getAll(def.key)
          .map((v) => String(v))
          .filter(Boolean);
        break;
      case "platforms":
        values[def.key] = raw
          .split(",")
          .map((p) => p.trim().toLowerCase())
          .filter(Boolean);
        break;
      default:
        values[def.key] = raw || null;
    }
  }
  return values;
}

async function findOrCreateOrganization(supabase: Supabase, name: string) {
  const { data: existing } = await supabase
    .from("organizations")
    .select("id")
    .ilike("name", name)
    .maybeSingle();
  if (existing) return existing.id as string;
  const { data, error } = await supabase
    .from("organizations")
    .insert({ name })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

// --- Deals ------------------------------------------------------------------

export async function createDeal(formData: FormData) {
  const { supabase, viewAs } = await requirePage("new_deal");
  refuseIfViewingAs(viewAs);
  const clientId = str(formData, "client_id");
  const title = str(formData, "title");
  const brandName = str(formData, "brand_name");
  if (!clientId || !title) {
    redirect("/os?new=1&error=Client and title are required.");
  }

  const brandOrgId = brandName ? await findOrCreateOrganization(supabase, brandName) : null;
  let contactId: string | null = null;
  const contactName = str(formData, "contact_name");
  if (contactName) {
    const { data, error } = await supabase
      .from("contacts")
      .insert({
        name: contactName,
        email: str(formData, "contact_email") || null,
        organization_id: brandOrgId,
      })
      .select("id")
      .single();
    if (error) redirect(`/os?new=1&error=${encodeURIComponent(error.message)}`);
    contactId = data.id;
  }

  const direction = str(formData, "direction");
  // New Contact is owned by whoever logged it, due tomorrow (spec 003).
  const { data: memberId } = await supabase.rpc("current_member_id");
  const { data: deal, error } = await supabase
    .from("deals")
    .insert({
      client_id: clientId,
      title,
      owner_role: "partnerships_coordinator",
      owner_member_id: memberId ?? null,
      next_due_on: shiftAgencyDay(todayAgencyDay(), 1),
      brand_org_id: brandOrgId,
      contact_id: contactId,
      direction: direction || null,
      channel: str(formData, "channel") || null,
      lead_type: ["organic", "referral"].includes(str(formData, "lead_type")) ? str(formData, "lead_type") : null,
      gmail_thread_url: normalizeUrl(str(formData, "gmail_thread_url")) || null,
      deliverable_requested: formData.getAll("deliverable_requested").map(String).filter(Boolean),
    })
    .select("id")
    .single();
  if (error) redirect(`/os?new=1&error=${encodeURIComponent(error.message)}`);

  revalidatePath("/os");
  redirect(`/os/deals/${deal.id}`);
}

export async function updateDeal(formData: FormData) {
  const { supabase, viewAs } = await requirePage("deal");
  const dealId = str(formData, "deal_id");
  refuseIfViewingAs(viewAs, dealId);
  const values = parseFields(formData, ALL_DEAL_FIELDS);

  // Brand and contact live in their own tables.
  const rendered = new Set(str(formData, "fields").split(","));
  if (rendered.has("brand_name")) {
    const name = str(formData, "brand_name");
    values.brand_org_id = name ? await findOrCreateOrganization(supabase, name) : null;
  }
  delete values.brand_name;
  if (rendered.has("contact_name") || rendered.has("contact_email")) {
    const name = str(formData, "contact_name");
    const email = str(formData, "contact_email") || null;
    const { data: deal } = await supabase
      .from("deals")
      .select("contact_id, brand_org_id")
      .eq("id", dealId)
      .single();
    if (deal?.contact_id) {
      await supabase
        .from("contacts")
        .update({ name: name || "Unknown", email })
        .eq("id", deal.contact_id);
    } else if (name || email) {
      const { data: contact, error } = await supabase
        .from("contacts")
        .insert({
          name: name || "Unknown",
          email,
          organization_id: (values.brand_org_id as string | null) ?? deal?.brand_org_id ?? null,
        })
        .select("id")
        .single();
      if (error) fail(dealId, error.message);
      values.contact_id = contact.id;
    }
  }
  delete values.contact_name;
  delete values.contact_email;

  // The owner and due date can be changed without a move.
  if (formData.has("owner_member_id")) {
    values.owner_member_id = str(formData, "owner_member_id") || null;
  }
  if (formData.has("next_due_on")) {
    values.next_due_on = str(formData, "next_due_on") || null;
  }

  const { error } = await supabase.from("deals").update(values).eq("id", dealId);
  if (error) fail(dealId, error.message);
  back(dealId, { saved: "1" });
}

export async function toggleCheck(formData: FormData) {
  const { supabase, viewAs } = await requirePage("deal");
  const dealId = str(formData, "deal_id");
  refuseIfViewingAs(viewAs, dealId);
  const deliverableId = str(formData, "deliverable_id") || null;
  const key = str(formData, "key");
  const on = str(formData, "on") === "1";
  const hash = deliverableId ? `d-${deliverableId}` : "stage";

  if (on) {
    const { error } = await supabase
      .from("deal_checks")
      .insert({ deal_id: dealId, deliverable_id: deliverableId, key });
    if (error && !error.message.includes("duplicate")) {
      fail(dealId, key === "rate_approved" ? "Only a Brand Manager or admin can approve the rate." : error.message, hash);
    }
  } else {
    let query = supabase.from("deal_checks").delete().eq("deal_id", dealId).eq("key", key);
    query = deliverableId ? query.eq("deliverable_id", deliverableId) : query.is("deliverable_id", null);
    const { error } = await query;
    if (error) fail(dealId, error.message, hash);
  }
  back(dealId, {}, hash);
}

type MoveResult = { ok: boolean; missing: string[] };

export async function moveDeal(formData: FormData) {
  const { supabase, viewAs } = await requirePage("deal");
  const dealId = str(formData, "deal_id");
  refuseIfViewingAs(viewAs, dealId);
  const { data, error } = await supabase.rpc("move_deal", {
    p_deal_id: dealId,
    p_to_stage: str(formData, "to"),
    p_note: str(formData, "note") || null,
    p_next_due_on: str(formData, "next_due_on") || null,
    p_owner_member_id: null,
    p_lost_reason: str(formData, "lost_reason") || null,
    p_override: false,
  });
  if (error) fail(dealId, error.message, "stage");
  const result = data as MoveResult;
  if (!result.ok) {
    back(dealId, { missing: result.missing.join("|") }, "stage");
  }
  back(dealId, { moved: "1" });
}

// --- Deliverables -----------------------------------------------------------

export async function addDeliverable(formData: FormData) {
  const { supabase, viewAs } = await requirePage("deal");
  const dealId = str(formData, "deal_id");
  refuseIfViewingAs(viewAs, dealId);
  const { error } = await supabase.from("deliverables").insert({
    deal_id: dealId,
    type: str(formData, "type") || "long_form",
    label: str(formData, "label") || null,
  });
  if (error) fail(dealId, error.message, "deliverables");
  back(dealId, {}, "deliverables");
}

export async function deleteDeliverable(formData: FormData) {
  const { supabase, viewAs } = await requirePage("deal");
  const dealId = str(formData, "deal_id");
  refuseIfViewingAs(viewAs, dealId);
  const { error } = await supabase
    .from("deliverables")
    .delete()
    .eq("id", str(formData, "deliverable_id"));
  if (error) fail(dealId, error.message, "deliverables");
  back(dealId, {}, "deliverables");
}

export async function updateDeliverable(formData: FormData) {
  const { supabase, viewAs } = await requirePage("deal");
  const dealId = str(formData, "deal_id");
  refuseIfViewingAs(viewAs, dealId);
  const deliverableId = str(formData, "deliverable_id");
  const values = parseFields(formData, [
    ...ALL_DELIVERABLE_FIELDS,
    { key: "label", label: "Label", type: "text" },
  ]);
  if (formData.has("next_due_on")) {
    values.next_due_on = str(formData, "next_due_on") || null;
  }
  const { error } = await supabase.from("deliverables").update(values).eq("id", deliverableId);
  if (error) fail(dealId, error.message, `d-${deliverableId}`);
  back(dealId, { saved: "1" }, `d-${deliverableId}`);
}

export async function moveDeliverable(formData: FormData) {
  const { supabase, viewAs } = await requirePage("deal");
  const dealId = str(formData, "deal_id");
  refuseIfViewingAs(viewAs, dealId);
  const deliverableId = str(formData, "deliverable_id");
  const items = str(formData, "items")
    .split("\n")
    .map((line) => line.replace(/^[-*•\s]+/, "").trim())
    .filter(Boolean);
  const { data, error } = await supabase.rpc("move_deliverable", {
    p_deliverable_id: deliverableId,
    p_to_stage: str(formData, "to"),
    p_note: str(formData, "note") || null,
    p_next_due_on: str(formData, "next_due_on") || null,
    p_owner_member_id: null,
    p_items: items.length ? items : null,
    p_override: false,
  });
  const hash = `d-${deliverableId}`;
  if (error) fail(dealId, error.message, hash);
  const result = data as MoveResult;
  if (!result.ok) {
    back(dealId, { missing: result.missing.join("|"), for: deliverableId }, hash);
  }
  back(dealId, { moved: "1" }, hash);
}

export async function upsertPost(formData: FormData) {
  const { supabase, viewAs } = await requirePage("deal");
  const dealId = str(formData, "deal_id");
  refuseIfViewingAs(viewAs, dealId);
  const deliverableId = str(formData, "deliverable_id");
  const { error } = await supabase.from("deliverable_posts").upsert(
    {
      deliverable_id: deliverableId,
      deal_id: dealId,
      platform: str(formData, "platform"),
      live_url: normalizeUrl(str(formData, "live_url")) || null,
      ad_code: str(formData, "ad_code") || null,
      ad_code_expires_on: str(formData, "ad_code_expires_on") || null,
    },
    { onConflict: "deliverable_id,platform" },
  );
  if (error) fail(dealId, error.message, `d-${deliverableId}`);
  back(dealId, {}, `d-${deliverableId}`);
}

// --- Revision rounds --------------------------------------------------------

export async function updateRound(formData: FormData) {
  const { supabase, viewAs } = await requirePage("deal");
  const dealId = str(formData, "deal_id");
  refuseIfViewingAs(viewAs, dealId);
  const deliverableId = str(formData, "deliverable_id");
  const values: Record<string, unknown> = {};
  if (formData.has("new_footage_url")) {
    values.new_footage_url = normalizeUrl(str(formData, "new_footage_url")) || null;
  }
  if (formData.has("revised_draft_url")) {
    values.revised_draft_url = normalizeUrl(str(formData, "revised_draft_url")) || null;
  }
  if (formData.has("review_checked")) {
    values.review_checked_at = str(formData, "review_checked") === "1" ? new Date().toISOString() : null;
  }
  const { error } = await supabase
    .from("revision_rounds")
    .update(values)
    .eq("id", str(formData, "round_id"));
  if (error) fail(dealId, error.message, `d-${deliverableId}`);
  back(dealId, {}, `d-${deliverableId}`);
}

export async function toggleRevisionItem(formData: FormData) {
  const { supabase, viewAs } = await requirePage("deal");
  const dealId = str(formData, "deal_id");
  refuseIfViewingAs(viewAs, dealId);
  const deliverableId = str(formData, "deliverable_id");
  const { error } = await supabase
    .from("revision_items")
    .update({ addressed_at: str(formData, "on") === "1" ? new Date().toISOString() : null })
    .eq("id", str(formData, "item_id"));
  if (error) fail(dealId, error.message, `d-${deliverableId}`);
  back(dealId, {}, `d-${deliverableId}`);
}

// --- Money ------------------------------------------------------------------

export async function addInvoice(formData: FormData) {
  const { supabase, viewAs } = await requirePage("deal");
  const dealId = str(formData, "deal_id");
  refuseIfViewingAs(viewAs, dealId);
  const amount = Number(str(formData, "amount"));
  if (!Number.isFinite(amount) || amount < 0) fail(dealId, "Invoice amount is required.", "money");
  const { error } = await supabase.from("invoices").insert({
    deal_id: dealId,
    kind: str(formData, "kind") || "deal",
    number: str(formData, "number") || null,
    url: normalizeUrl(str(formData, "url")) || null,
    amount,
    issued_on: str(formData, "issued_on") || null,
    due_on: str(formData, "due_on") || null,
    provider: str(formData, "provider") || null,
  });
  if (error) fail(dealId, error.message, "money");
  back(dealId, {}, "money");
}

export async function addPayment(formData: FormData) {
  const { supabase, viewAs } = await requirePage("deal");
  const dealId = str(formData, "deal_id");
  refuseIfViewingAs(viewAs, dealId);
  const amount = Number(str(formData, "amount"));
  if (!Number.isFinite(amount) || amount <= 0) fail(dealId, "Payment amount is required.", "money");
  const { error } = await supabase.from("payments").insert({
    invoice_id: str(formData, "invoice_id"),
    deal_id: dealId,
    amount,
    received_on: str(formData, "received_on"),
    method: str(formData, "method"),
    method_other: str(formData, "method_other") || null,
  });
  if (error) {
    fail(
      dealId,
      error.message.includes("method_other") || error.message.includes("check")
        ? "Name the platform when the method is Other platform."
        : error.message,
      "money",
    );
  }
  back(dealId, {}, "money");
}
