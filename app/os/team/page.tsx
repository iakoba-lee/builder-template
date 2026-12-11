import { requirePage } from "@/lib/agency-os/access";
import { ROLE_LABELS } from "@/lib/agency-os/stages";
import { startViewAs } from "../view-as-actions";

const ROLE_ORDER = Object.keys(ROLE_LABELS);

type TeamRow = {
  id: string;
  display_name: string;
  email: string;
  role: string;
  active: boolean;
};

function roleRank(role: string): number {
  const i = ROLE_ORDER.indexOf(role);
  return i === -1 ? ROLE_ORDER.length : i;
}

function compareName(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: "base" });
}

export default async function OsTeamPage() {
  const { supabase, member } = await requirePage("users");

  const { data } = await supabase
    .from("team_members")
    .select("id, display_name, email, role, active");

  const members = ((data ?? []) as TeamRow[]).slice().sort((a, b) => {
    const byRole = roleRank(a.role) - roleRank(b.role);
    if (byRole !== 0) return byRole;
    return compareName(a.display_name, b.display_name);
  });

  // Always show every known account type (including Creator), even when empty.
  const grouped = new Map<string, TeamRow[]>();
  for (const role of ROLE_ORDER) {
    grouped.set(role, []);
  }
  for (const m of members) {
    const bucket = grouped.get(m.role);
    if (bucket) {
      bucket.push(m);
    } else {
      grouped.set(m.role, [m]);
    }
  }

  const groups = [...grouped.entries()].map(([role, rows]) => ({
    role,
    label: ROLE_LABELS[role] ?? role,
    rows,
  }));

  return (
    <main className="flex min-h-full flex-col">
      <header className="border-b border-[var(--os-border)] px-6 py-5">
        <h1 className="text-2xl font-bold text-[var(--os-fg)]">Users</h1>
        <p className="mt-1 text-sm text-[var(--os-sidebar)]">
          Everyone on the agency roster, grouped by account type. View as opens
          that person&apos;s Agency OS (look-around only).
        </p>
      </header>

      <div className="flex-1 bg-[var(--os-muted)]/15 px-6 py-6">
        <div className="space-y-6">
          {groups.map((group) => (
            <section
              key={group.role}
              className="overflow-hidden rounded-lg border border-[var(--os-border)] bg-[var(--os-bg)] shadow-sm"
            >
              <div className="border-b border-[var(--os-border)] px-4 py-3">
                <h2 className="text-sm font-semibold text-[var(--os-fg)]">{group.label}</h2>
                <p className="mt-0.5 text-xs text-[var(--os-sidebar)]">
                  {group.rows.length} {group.rows.length === 1 ? "person" : "people"}
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full table-fixed text-left text-sm">
                  <colgroup>
                    <col className="w-[24%]" />
                    <col className="w-[36%]" />
                    <col className="w-[22%]" />
                    <col className="w-[18%]" />
                  </colgroup>
                  <thead className="border-b border-[var(--os-border)] bg-[var(--os-muted)]/20 text-xs uppercase tracking-wide text-[var(--os-sidebar)]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Display name</th>
                      <th className="px-4 py-2.5 font-medium">Email</th>
                      <th className="px-4 py-2.5 font-medium">Account type</th>
                      <th className="px-4 py-2.5 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.rows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-6 text-sm text-[var(--os-sidebar)]">
                          No one with this account type yet.
                        </td>
                      </tr>
                    ) : (
                      group.rows.map((m) => {
                        const canView =
                          m.active && member.id !== null && m.id !== member.id;
                        return (
                          <tr key={m.id} className="border-b border-[var(--os-border)]/40 last:border-0">
                            <td
                              className={`truncate px-4 py-2.5 font-medium ${
                                m.active ? "text-[var(--os-fg)]" : "text-[var(--os-muted)]"
                              }`}
                            >
                              {m.display_name}
                              {!m.active ? (
                                <span className="ml-2 text-xs font-normal">inactive</span>
                              ) : null}
                            </td>
                            <td
                              className={`truncate px-4 py-2.5 ${
                                m.active ? "text-[var(--os-fg)]" : "text-[var(--os-muted)]"
                              }`}
                            >
                              {m.email}
                            </td>
                            <td
                              className={`truncate px-4 py-2.5 ${
                                m.active ? "text-[var(--os-fg)]" : "text-[var(--os-muted)]"
                              }`}
                            >
                              {group.label}
                            </td>
                            <td className="px-4 py-2.5">
                              {canView ? (
                                <form action={startViewAs}>
                                  <input type="hidden" name="member_id" value={m.id} />
                                  <button
                                    type="submit"
                                    className="text-xs font-medium text-[var(--os-accent)] hover:underline"
                                  >
                                    View as
                                  </button>
                                </form>
                              ) : (
                                <span className="text-xs text-[var(--os-muted)]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
