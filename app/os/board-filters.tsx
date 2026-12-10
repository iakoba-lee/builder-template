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
          extraParams={mine ? { mine: "1" } : undefined}
        />

        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-neutral-700">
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
            className="h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
          />
          Assigned to me
        </label>
      </div>

      {newDealHref ? (
      <Link
        href={newDealHref}
        className="inline-flex items-center gap-1.5 rounded-md bg-neutral-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-black"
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
