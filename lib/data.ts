import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { clearViewAsCookie, readViewAsCookie } from "@/lib/agency-os/view-as";
import type { Client, LinkRow, ThemeSettings } from "@/lib/types";

async function stampExpiredLinks(
  supabase: Awaited<ReturnType<typeof createClient>>,
  clientId: string,
) {
  const now = new Date().toISOString();
  await supabase
    .from("links")
    .update({ archived_at: now })
    .eq("client_id", clientId)
    .is("archived_at", null)
    .lte("expires_at", now);
}

export type TeamMember = {
  id: string | null;
  role: string;
  display_name: string;
  isAdmin: boolean;
};

function toTeamMember(row: {
  id: string;
  role: string;
  display_name: string;
  active?: boolean | null;
}): TeamMember {
  return {
    id: row.id,
    role: row.role,
    display_name: row.display_name,
    isAdmin: row.role === "admin" && row.active !== false,
  };
}

async function resolveViewAs(
  supabase: Awaited<ReturnType<typeof createClient>>,
  member: TeamMember,
): Promise<TeamMember | null> {
  if (!member.isAdmin) {
    // Non-admins never keep a view-as cookie.
    const leftover = await readViewAsCookie();
    if (leftover) await clearViewAsCookie();
    return null;
  }

  const targetId = await readViewAsCookie();
  if (!targetId) return null;
  // Viewing yourself is a no-op; clear the cookie.
  if (member.id && targetId === member.id) {
    await clearViewAsCookie();
    return null;
  }

  const { data: row } = await supabase
    .from("team_members")
    .select("id, role, display_name, active")
    .eq("id", targetId)
    .maybeSingle();

  if (!row || row.active === false) {
    await clearViewAsCookie();
    return null;
  }

  return toTeamMember(row);
}

// Link-page admin pages and actions: only the admin allowlist. Team members
// who aren't admins are sent to Agency OS instead of being signed out.
export async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/admin/login");
  }
  const { data: isAdmin } = await supabase.rpc("is_admin_email");
  if (!isAdmin) {
    const { data: isTeam } = await supabase.rpc("is_team_member");
    if (isTeam) {
      redirect("/os");
    }
    await supabase.auth.signOut();
    redirect("/admin/login?error=not-authorized");
  }
  return { supabase, user };
}

// Agency OS pages and actions (/os): anyone on the team (spec 003). What
// each person can see is enforced by row-level security, not here.
// When an admin has a view-as cookie, `viewAs` / `effective` describe the
// person they're looking around as; writes still use the real `member`.
export async function requireTeamMember() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/admin/login?next=/os");
  }
  const [{ data: isTeam }, { data: agencyAdmin }, { data: row }] = await Promise.all([
    supabase.rpc("is_team_member"),
    supabase.rpc("is_agency_admin"),
    supabase
      .from("team_members")
      .select("id, role, display_name, active")
      .eq("email", (user.email ?? "").toLowerCase())
      .maybeSingle(),
  ]);
  if (!isTeam) {
    await supabase.auth.signOut();
    redirect("/admin/login?error=not-authorized&next=/os");
  }
  // Agency OS admin = active team_members.role admin (spec 003). Also treat the
  // link-page allowlist (is_agency_admin) as admin when there is no row yet.
  const roleAdmin = row?.role === "admin" && row.active !== false;
  const member: TeamMember = {
    id: row?.id ?? null,
    role: row?.role ?? (agencyAdmin ? "admin" : "unknown"),
    display_name: row?.display_name ?? user.email ?? "",
    isAdmin: roleAdmin || Boolean(agencyAdmin),
  };
  const viewAs = await resolveViewAs(supabase, member);
  const effective = viewAs ?? member;
  return { supabase, user, member, viewAs, effective };
}

export async function getPrimaryClient(supabase: Awaited<
  ReturnType<typeof createClient>
>): Promise<{
  client: Client;
  theme: ThemeSettings | null;
  links: LinkRow[];
} | null> {
  const { data: client, error } = await supabase
    .from("clients")
    .select("*")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error || !client) {
    return null;
  }

  await stampExpiredLinks(supabase, client.id);

  const [{ data: theme }, { data: links }] = await Promise.all([
    supabase
      .from("theme_settings")
      .select("*")
      .eq("client_id", client.id)
      .maybeSingle(),
    supabase
      .from("links")
      .select("*")
      .eq("client_id", client.id)
      .order("position", { ascending: true }),
  ]);

  return {
    client: client as Client,
    theme: (theme as ThemeSettings | null) ?? null,
    links: (links as LinkRow[]) ?? [],
  };
}
