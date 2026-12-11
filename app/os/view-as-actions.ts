"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeamMember } from "@/lib/data";
import { firstAllowedHref } from "@/lib/agency-os/access";
import { clearViewAsCookie, setViewAsCookie } from "@/lib/agency-os/view-as";

export async function startViewAs(formData: FormData) {
  const { supabase, member } = await requireTeamMember();
  if (!member.isAdmin) {
    redirect("/os");
  }

  const targetId = String(formData.get("member_id") ?? "").trim();
  if (!targetId || targetId === member.id) {
    redirect("/os/team");
  }

  const { data: row } = await supabase
    .from("team_members")
    .select("id, role, display_name, active")
    .eq("id", targetId)
    .maybeSingle();

  if (!row || row.active === false) {
    redirect("/os/team");
  }

  await setViewAsCookie(row.id);
  revalidatePath("/os", "layout");
  redirect(
    firstAllowedHref({
      id: row.id,
      role: row.role,
      display_name: row.display_name,
      isAdmin: row.role === "admin",
    }),
  );
}

export async function exitViewAs() {
  const { member } = await requireTeamMember();
  if (!member.isAdmin) {
    redirect("/os");
  }
  await clearViewAsCookie();
  revalidatePath("/os", "layout");
  redirect("/os/team");
}
