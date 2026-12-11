"use server";

import { revalidatePath } from "next/cache";
import { requirePage } from "@/lib/agency-os/access";
import { viewAsWriteBlocked } from "@/lib/agency-os/view-as";

export type ProfileActionResult =
  | { ok: true; pendingConfirmation?: boolean; message?: string }
  | { error: string };

export async function updateDisplayName(displayName: string): Promise<ProfileActionResult> {
  const { supabase, member, viewAs } = await requirePage("settings");
  const blocked = viewAsWriteBlocked(viewAs);
  if (blocked) return { error: blocked };
  if (!member.id) {
    return { error: "No team profile found for this account." };
  }
  const cleaned = displayName.trim();
  if (!cleaned) {
    return { error: "Display name is required." };
  }

  const { error } = await supabase.rpc("update_own_display_name", {
    p_display_name: cleaned,
  });
  if (error) {
    return { error: error.message };
  }

  revalidatePath("/os", "layout");
  revalidatePath("/os/settings");
  return { ok: true, message: "Display name saved." };
}

export async function updateEmail(email: string): Promise<ProfileActionResult> {
  const { supabase, user, viewAs } = await requirePage("settings");
  const blocked = viewAsWriteBlocked(viewAs);
  if (blocked) return { error: blocked };
  const cleaned = email.trim().toLowerCase();
  if (!cleaned) {
    return { error: "Email is required." };
  }
  if (!cleaned.includes("@")) {
    return { error: "Enter a valid email address." };
  }
  if (cleaned === (user.email ?? "").toLowerCase()) {
    return { ok: true, message: "Email is unchanged." };
  }

  const { data, error } = await supabase.auth.updateUser({ email: cleaned });
  if (error) {
    return { error: error.message };
  }

  const current = (data.user?.email ?? "").toLowerCase();
  const pendingConfirmation = current !== cleaned;

  revalidatePath("/os/settings");
  if (pendingConfirmation) {
    return {
      ok: true,
      pendingConfirmation: true,
      message:
        "Check your inbox to confirm the new email. Your sign-in email updates after you confirm.",
    };
  }

  return { ok: true, message: "Email saved." };
}
