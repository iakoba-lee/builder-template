import { requirePage } from "@/lib/agency-os/access";
import { ROLE_LABELS } from "@/lib/agency-os/stages";
import { ProfileForm } from "./profile-form";

export default async function OsSettingsPage() {
  const { user, member, effective, viewAs } = await requirePage("settings");
  const accountTypeLabel = ROLE_LABELS[effective.role] ?? effective.role;
  const readOnly = !!viewAs;

  return (
    <main className="max-w-2xl px-8 py-8">
      <h1 className="text-3xl font-bold text-[var(--os-fg)]">Settings</h1>
      <p className="mt-2 text-sm text-[var(--os-sidebar)]">
        {readOnly
          ? `Profile for ${effective.display_name}. Look-around only — exit view to edit your own account.`
          : "Your profile for Agency OS. Account type is set by an admin."}
      </p>
      {readOnly ? (
        <div className="mt-8 space-y-6">
          <div>
            <h2 className="text-lg font-semibold text-[var(--os-fg)]">Display name</h2>
            <p className="mt-2 text-sm text-[var(--os-fg)]">{effective.display_name}</p>
          </div>
          <div>
            <h2 className="text-lg font-semibold text-[var(--os-fg)]">Account type</h2>
            <p className="mt-2 text-sm text-[var(--os-fg)]">{accountTypeLabel}</p>
          </div>
          <p className="text-sm text-[var(--os-sidebar)]">
            Email and password stay with the signed-in admin ({member.display_name}
            {user.email ? `, ${user.email}` : ""}).
          </p>
        </div>
      ) : (
        <ProfileForm
          displayName={member.display_name}
          email={user.email ?? ""}
          accountTypeLabel={accountTypeLabel}
        />
      )}
    </main>
  );
}
