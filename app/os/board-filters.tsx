"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClientFilter } from "./client-filter";

type ClientOption = { slug: string; name: string };

export function BoardFilters({
  clients,
  clientSlug,
  mine,
  newDealHref,
}: {
  clients: ClientOption[];
  clientSlug: string;
  mine: boolean;
  newDealHref: string | null;
}) {
  const router = useRouter();

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <ClientFilter
          clients={clients}
          clientSlug={clientSlug}
          basePath="/os"
          allLabel="All channels"
          extraParams={mine ? { mine: "1" } : undefined}
        />

        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--os-fg)]">
          <input
            type="checkbox"
            checked={mine}
            onChange={(e) => {
              const qs = new URLSearchParams();
              if (clientSlug) qs.set("client", clientSlug);
              if (e.target.checked) qs.set("mine", "1");
              const s = qs.toString();
              router.push(s ? `/os?${s}` : "/os");
            }}
            className="h-4 w-4 rounded border-[var(--os-border)] text-[var(--os-accent)] accent-[var(--os-accent)] focus:ring-[var(--os-accent)]"
          />
          Assigned to me
        </label>
      </div>

      {newDealHref ? (
        <Link
          href={newDealHref}
          className="inline-flex items-center gap-1.5 rounded-md bg-[var(--os-accent)] px-3.5 py-2 text-sm font-medium text-[var(--os-bg)] hover:opacity-90"
        >
          <span aria-hidden className="text-base leading-none">
            +
          </span>
          New deal
        </Link>
      ) : null}
    </div>
  );
}
