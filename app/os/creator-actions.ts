"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePage } from "@/lib/agency-os/access";
import { viewAsWriteBlocked } from "@/lib/agency-os/view-as";

// A creator's own steps (spec 003, "Creator accounts"). Each goes through a
// database function that checks it's their client and their stage; moves
// still pass the same gates as everyone else's.

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function normalizeUrl(raw: string): string {
  if (!raw) return "";
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

function back(params: Record<string, string>, hash = ""): never {
  revalidatePath("/os/dashboard");
  revalidatePath("/os");
  const qs = new URLSearchParams(params).toString();
  redirect(`/os/dashboard${qs ? `?${qs}` : ""}${hash ? `#${hash}` : ""}`);
}

export async function confirmArrival(formData: FormData) {
  const { supabase, viewAs } = await requirePage("dashboard");
  const blocked = viewAsWriteBlocked(viewAs);
  if (blocked) back({ error: blocked });
  const { error } = await supabase.rpc("creator_confirm_arrival", {
    p_deal_id: str(formData, "deal_id"),
    p_arrived_on: str(formData, "arrived_on") || null,
  });
  if (error) back({ error: error.message });
  back({ done: "Thanks. The product is marked as arrived." });
}

export async function saveFilming(formData: FormData) {
  const { supabase, viewAs } = await requirePage("dashboard");
  const blocked = viewAsWriteBlocked(viewAs);
  if (blocked) back({ error: blocked });
  const id = str(formData, "deliverable_id");
  const { error } = await supabase.rpc("creator_update_filming", {
    p_deliverable_id: id,
    p_planned_film_on: str(formData, "planned_film_on") || null,
    p_footage_url: normalizeUrl(str(formData, "footage_url")),
    p_filmed_on: str(formData, "filmed_on") || null,
  });
  if (error) back({ error: error.message }, `v-${id}`);

  if (str(formData, "send") === "1") {
    const { data, error: moveError } = await supabase.rpc("move_deliverable", {
      p_deliverable_id: id,
      p_to_stage: "sent_to_editing",
      p_note: null,
      p_next_due_on: null,
      p_owner_member_id: null,
      p_items: null,
      p_override: false,
    });
    if (moveError) back({ error: moveError.message }, `v-${id}`);
    const result = data as { ok: boolean; missing: string[] };
    if (!result.ok) back({ missing: result.missing.join("|") }, `v-${id}`);
    back({ done: "Sent to the editing team." });
  }
  back({ done: "Saved." }, `v-${id}`);
}

export async function saveRefilm(formData: FormData) {
  const { supabase, viewAs } = await requirePage("dashboard");
  const blocked = viewAsWriteBlocked(viewAs);
  if (blocked) back({ error: blocked });
  const id = str(formData, "deliverable_id");
  const { error } = await supabase.rpc("creator_set_refilm_footage", {
    p_deliverable_id: id,
    p_footage_url: normalizeUrl(str(formData, "new_footage_url")),
  });
  if (error) back({ error: error.message }, `v-${id}`);

  if (str(formData, "send") === "1") {
    const { data, error: moveError } = await supabase.rpc("move_deliverable", {
      p_deliverable_id: id,
      p_to_stage: "revision_edit",
      p_note: null,
      p_next_due_on: null,
      p_owner_member_id: null,
      p_items: null,
      p_override: false,
    });
    if (moveError) back({ error: moveError.message }, `v-${id}`);
    const result = data as { ok: boolean; missing: string[] };
    if (!result.ok) back({ missing: result.missing.join("|") }, `v-${id}`);
    back({ done: "New footage sent to the editor." });
  }
  back({ done: "Saved." }, `v-${id}`);
}
