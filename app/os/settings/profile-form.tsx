"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { buttonClass, inputClass, labelClass } from "@/app/os/ui";
import { updateDisplayName, updateEmail } from "./actions";

type Props = {
  displayName: string;
  email: string;
  accountTypeLabel: string;
};

export function ProfileForm({ displayName, email, accountTypeLabel }: Props) {
  const [name, setName] = useState(displayName);
  const [emailValue, setEmailValue] = useState(email);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  const [nameMessage, setNameMessage] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameSaving, setNameSaving] = useState(false);

  const [emailMessage, setEmailMessage] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailSaving, setEmailSaving] = useState(false);

  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaving, setPasswordSaving] = useState(false);

  async function handleName(event: FormEvent) {
    event.preventDefault();
    setNameMessage(null);
    setNameError(null);
    setNameSaving(true);
    const result = await updateDisplayName(name);
    setNameSaving(false);
    if ("error" in result) {
      setNameError(result.error);
      return;
    }
    setNameMessage(result.message ?? "Display name saved.");
  }

  async function handleEmail(event: FormEvent) {
    event.preventDefault();
    setEmailMessage(null);
    setEmailError(null);
    setEmailSaving(true);
    const result = await updateEmail(emailValue);
    setEmailSaving(false);
    if ("error" in result) {
      setEmailError(result.error);
      return;
    }
    setEmailMessage(result.message ?? "Email saved.");
  }

  async function handlePassword(event: FormEvent) {
    event.preventDefault();
    setPasswordMessage(null);
    setPasswordError(null);
    if (password !== confirm) {
      setPasswordError("Passwords do not match.");
      return;
    }
    setPasswordSaving(true);
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password });
    setPasswordSaving(false);
    if (error) {
      setPasswordError(error.message);
      return;
    }
    setPassword("");
    setConfirm("");
    setPasswordMessage("Password saved.");
  }

  return (
    <div className="mt-8 space-y-8">
      <form onSubmit={handleName} className="space-y-3 border-b border-[var(--os-border)] pb-8">
        <h2 className="text-lg font-semibold text-[var(--os-fg)]">Display name</h2>
        <p className="text-sm text-[var(--os-sidebar)]">Shown in the nav and on the deal board.</p>
        <label className={labelClass}>
          Name
          <input
            type="text"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={inputClass}
          />
        </label>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={nameSaving} className={buttonClass}>
            {nameSaving ? "Saving…" : "Save name"}
          </button>
          {nameError && <p className="text-sm text-red-600">{nameError}</p>}
          {nameMessage && <p className="text-sm text-[var(--os-fg)]">{nameMessage}</p>}
        </div>
      </form>

      <form onSubmit={handleEmail} className="space-y-3 border-b border-[var(--os-border)] pb-8">
        <h2 className="text-lg font-semibold text-[var(--os-fg)]">Email</h2>
        <p className="text-sm text-[var(--os-sidebar)]">Your sign-in email for Agency OS.</p>
        <label className={labelClass}>
          Email
          <input
            type="email"
            required
            value={emailValue}
            onChange={(event) => setEmailValue(event.target.value)}
            className={inputClass}
          />
        </label>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={emailSaving} className={buttonClass}>
            {emailSaving ? "Saving…" : "Save email"}
          </button>
          {emailError && <p className="text-sm text-red-600">{emailError}</p>}
          {emailMessage && <p className="text-sm text-[var(--os-fg)]">{emailMessage}</p>}
        </div>
      </form>

      <form onSubmit={handlePassword} className="space-y-3 border-b border-[var(--os-border)] pb-8">
        <h2 className="text-lg font-semibold text-[var(--os-fg)]">Password</h2>
        <label className={labelClass}>
          New
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            placeholder="Enter your new password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          Confirm
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            placeholder="Enter your new password (again)"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            className={inputClass}
          />
        </label>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={passwordSaving} className={buttonClass}>
            {passwordSaving ? "Saving…" : "Save password"}
          </button>
          {passwordError && <p className="text-sm text-red-600">{passwordError}</p>}
          {passwordMessage && <p className="text-sm text-[var(--os-fg)]">{passwordMessage}</p>}
        </div>
      </form>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[var(--os-fg)]">Account type</h2>
        <p className="text-sm text-[var(--os-sidebar)]">Set by an admin. You can view it here only.</p>
        <label className={labelClass}>
          Account type
          <input
            type="text"
            readOnly
            value={accountTypeLabel}
            className={`${inputClass} bg-[var(--os-muted)]/20 text-[var(--os-sidebar)]`}
          />
        </label>
      </section>
    </div>
  );
}
