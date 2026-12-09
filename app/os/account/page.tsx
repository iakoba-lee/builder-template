import { requireTeamMember } from "@/lib/data";
import { ROLE_LABELS } from "@/lib/agency-os/stages";
import { PasswordForm } from "@/app/admin/(dashboard)/password-form";

export default async function OsAccountPage() {
  const { user, member } = await requireTeamMember();

  return (
    <main className="max-w-2xl px-8 py-8">
      <h1 className="text-3xl font-bold text-neutral-900">Account</h1>
      <section className="mt-6 rounded-xl bg-white p-6 shadow-sm">
        <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">Signed in as</p>
        <p className="mt-1 text-sm text-neutral-900">{user.email}</p>
        <p className="mt-1 text-sm text-neutral-600">{ROLE_LABELS[member.role] ?? member.role}</p>
      </section>
      <section className="mt-6 rounded-xl bg-white p-6 shadow-sm">
        <PasswordForm />
      </section>
    </main>
  );
}
