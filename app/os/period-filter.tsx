"use client";

import { useRouter } from "next/navigation";
import type { AgencyPeriod } from "@/lib/link-schedule";

const PERIOD_OPTIONS: { value: AgencyPeriod; label: string }[] = [
  { value: "all", label: "All time" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "quarter", label: "This quarter" },
  { value: "year", label: "This year" },
];

export function PeriodFilter({
  period,
  basePath,
  extraParams,
}: {
  period: AgencyPeriod;
  basePath: string;
  /** Query keys to keep when the period changes (e.g. client=…). */
  extraParams?: Record<string, string>;
}) {
  const router = useRouter();

  return (
    <label className="flex items-center gap-2 text-sm text-[var(--os-sidebar)]">
      <span className="sr-only">Time period</span>
      <select
        value={period}
        onChange={(e) => {
          const qs = new URLSearchParams(extraParams);
          const next = e.target.value as AgencyPeriod;
          if (next !== "all") qs.set("period", next);
          const s = qs.toString();
          router.push(s ? `${basePath}?${s}` : basePath);
        }}
        className="min-w-[10rem] rounded-md border border-[var(--os-border)] bg-[var(--os-bg)] px-3 py-1.5 text-sm text-[var(--os-fg)] focus:border-[var(--os-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--os-accent)]/25"
      >
        {PERIOD_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
