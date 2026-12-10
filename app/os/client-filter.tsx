"use client";

import { useRouter } from "next/navigation";

type ClientOption = { slug: string; name: string };

export function ClientFilter({
  clients,
  clientSlug,
  basePath,
  extraParams,
  allLabel = "All channels",
}: {
  clients: ClientOption[];
  clientSlug: string;
  basePath: string;
  /** Query keys to keep when the channel filter changes (e.g. mine=1). */
  extraParams?: Record<string, string>;
  /** Text for the show-everything option. */
  allLabel?: string;
}) {
  const router = useRouter();

  return (
    <label className="flex items-center gap-2 text-sm text-[var(--os-sidebar)]">
      <span className="sr-only">Channel</span>
      <select
        value={clientSlug}
        onChange={(e) => {
          const qs = new URLSearchParams(extraParams);
          if (e.target.value) qs.set("client", e.target.value);
          const s = qs.toString();
          router.push(s ? `${basePath}?${s}` : basePath);
        }}
        className="min-w-[12rem] rounded-md border border-[var(--os-border)] bg-[var(--os-bg)] px-3 py-1.5 text-sm text-[var(--os-fg)] focus:border-[var(--os-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--os-accent)]/25"
      >
        <option value="">{allLabel}</option>
        {clients.map((c) => (
          <option key={c.slug} value={c.slug}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
