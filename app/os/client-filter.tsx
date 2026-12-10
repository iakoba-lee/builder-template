"use client";

import { useRouter } from "next/navigation";

type ClientOption = { slug: string; name: string };

export function ClientFilter({
  clients,
  clientSlug,
  basePath,
  extraParams,
}: {
  clients: ClientOption[];
  clientSlug: string;
  basePath: string;
  /** Query keys to keep when the client changes (e.g. mine=1). */
  extraParams?: Record<string, string>;
}) {
  const router = useRouter();

  return (
    <label className="flex items-center gap-2 text-sm text-neutral-600">
      <span className="sr-only">Client</span>
      <select
        value={clientSlug}
        onChange={(e) => {
          const qs = new URLSearchParams(extraParams);
          if (e.target.value) qs.set("client", e.target.value);
          const s = qs.toString();
          router.push(s ? `${basePath}?${s}` : basePath);
        }}
        className="min-w-[12rem] rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
      >
        <option value="">All clients</option>
        {clients.map((c) => (
          <option key={c.slug} value={c.slug}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
