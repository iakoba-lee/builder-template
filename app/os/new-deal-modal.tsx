"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createDeal } from "./actions";
import { DELIVERABLE_REQUEST_OPTIONS } from "@/lib/agency-os/stages";
import { MultiSelect, buttonClass, inputClass, labelClass, quietButtonClass } from "./ui";

type ClientOption = { id: string; name: string };

export function NewDealModal({ clients }: { clients: ClientOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const open = searchParams.get("new") === "1";
  const error = searchParams.get("error");
  const dialogRef = useRef<HTMLDialogElement>(null);

  const close = useCallback(() => {
    const next = new URLSearchParams(searchParams.toString());
    next.delete("new");
    next.delete("error");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [pathname, router, searchParams]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      className="m-auto w-[min(100%,36rem)] max-h-[90vh] overflow-y-auto rounded-xl border border-[var(--os-border)] bg-[var(--os-bg)] p-0 text-[var(--os-fg)] shadow-2xl backdrop:bg-[var(--os-fg)]/40"
      onClose={close}
      onClick={(e) => {
        if (e.target === dialogRef.current) dialogRef.current?.close();
      }}
    >
      <div className="px-6 py-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-[var(--os-fg)]">New deal</h2>
            <p className="mt-1 text-sm text-[var(--os-sidebar)]">
              Starts in New Contact. You can fill in the rest on the deal page.
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-md px-2 py-1 text-sm text-[var(--os-muted)] hover:bg-[var(--os-muted)]/20 hover:text-[var(--os-fg)]"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {error ? (
          <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
        ) : null}

        <form action={createDeal} className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className={`${labelClass} sm:col-span-2`}>
            Client
            <select name="client_id" required className={inputClass} defaultValue="">
              <option value="" disabled>
                Choose a client
              </option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className={`${labelClass} sm:col-span-2`}>
            Deal title
            <input name="title" required placeholder="CA: Speedtest (Ookla)" className={inputClass} />
          </label>
          <label className={labelClass}>
            Brand
            <input name="brand_name" placeholder="Speedtest (Ookla)" className={inputClass} />
          </label>
          <label className={labelClass}>
            Inbound or outbound
            <select name="direction" className={inputClass} defaultValue="">
              <option value="">Not set</option>
              <option value="inbound">Inbound</option>
              <option value="outbound">Outbound</option>
            </select>
          </label>
          <label className={labelClass}>
            Contact name
            <input name="contact_name" className={inputClass} />
          </label>
          <label className={labelClass}>
            Contact email
            <input name="contact_email" type="email" className={inputClass} />
          </label>
          <label className={labelClass}>
            Source
            <input name="channel" placeholder="Email, IG DM, Upfluence…" className={inputClass} />
          </label>
          <label className={labelClass}>
            Referral or organic
            <select name="lead_type" required className={inputClass} defaultValue="">
              <option value="" disabled>
                Choose one
              </option>
              <option value="organic">Organic</option>
              <option value="referral">Referral</option>
            </select>
          </label>
          <label className={labelClass}>
            Gmail thread link
            <input name="gmail_thread_url" className={inputClass} />
          </label>
          <div className="sm:col-span-2">
            <MultiSelect
              name="deliverable_requested"
              label="Deliverable requested"
              options={DELIVERABLE_REQUEST_OPTIONS}
              selected={[]}
            />
          </div>
          <div className="flex items-center justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => dialogRef.current?.close()} className={quietButtonClass}>
              Cancel
            </button>
            <button type="submit" className={buttonClass}>
              Create deal
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
