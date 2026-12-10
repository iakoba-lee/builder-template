import { requirePage } from "@/lib/agency-os/access";
import { ROLE_LABELS } from "@/lib/agency-os/stages";
import { ProfileForm } from "./profile-form";

export default async function OsSettingsPage() {
  const { user, member } = await requirePage("settings");
  const accountTypeLabel = ROLE_LABELS[member.role] ?? member.role;

  return (
    <main className="max-w-2xl px-8 py-8">
      <h1 className="text-3xl font-bold text-[var(--os-fg)]">Settings</h1>
      <p className="mt-2 text-sm text-[var(--os-sidebar)]">
        Your profile for Agency OS. Account type is set by an admin.
      </p>
      <ProfileForm
        displayName={member.display_name}
        email={user.email ?? ""}
        accountTypeLabel={accountTypeLabel}
      />
    </main>
  );
}
