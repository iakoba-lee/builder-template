"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CalendarDateKey, CalendarEvent } from "@/lib/agency-os/calendar";
import { ClientFilter } from "../client-filter";
import { quietButtonClass } from "../ui";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function daysInMonth(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function firstWeekday(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
}

function pushQuery(
  router: ReturnType<typeof useRouter>,
  basePath: string,
  next: { dateKey: string; month: string; clientSlug: string },
) {
  const qs = new URLSearchParams();
  if (next.dateKey && next.dateKey !== "stage_due") qs.set("date", next.dateKey);
  if (next.month) qs.set("month", next.month);
  if (next.clientSlug) qs.set("client", next.clientSlug);
  const s = qs.toString();
  router.push(s ? `${basePath}?${s}` : basePath);
}

export function CalendarClient({
  events,
  dateKey,
  month,
  today,
  clients,
  clientSlug,
  dateOptions,
  linkDeals,
}: {
  events: CalendarEvent[];
  dateKey: CalendarDateKey;
  month: string;
  today: string;
  clients: { slug: string; name: string }[];
  clientSlug: string;
  dateOptions: { value: CalendarDateKey; label: string }[];
  linkDeals: boolean;
}) {
  const router = useRouter();
  const basePath = "/os/calendar";
  const [year, monthNum] = month.split("-").map(Number);
  const totalDays = daysInMonth(month);
  const pad = firstWeekday(month);
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(totalDays).padStart(2, "0")}`;

  const byDay = new Map<string, CalendarEvent[]>();
  for (const e of events) {
    if (e.dateKey !== dateKey) continue;
    if (e.day < monthStart || e.day > monthEnd) continue;
    const list = byDay.get(e.day) ?? [];
    list.push(e);
    byDay.set(e.day, list);
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => a.title.localeCompare(b.title));
  }

  const cells: (string | null)[] = [];
  for (let i = 0; i < pad; i += 1) cells.push(null);
  for (let d = 1; d <= totalDays; d += 1) {
    cells.push(`${month}-${String(d).padStart(2, "0")}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const dateLabel = dateOptions.find((o) => o.value === dateKey)?.label ?? dateKey;

  return (
    <main className="flex min-h-full flex-col bg-[var(--os-bg)]">
      <header className="border-b border-[var(--os-border)] px-6 py-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--os-fg)]">Calendar</h1>
          <p className="mt-0.5 text-sm text-[var(--os-sidebar)]">
            Deals placed by {dateLabel.toLowerCase()}.
          </p>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-[var(--os-sidebar)]">
            <span className="sr-only">Date field</span>
            <select
              value={dateKey}
              onChange={(e) =>
                pushQuery(router, basePath, {
                  dateKey: e.target.value,
                  month,
                  clientSlug,
                })
              }
              className="min-w-[12rem] rounded-md border border-[var(--os-border)] bg-[var(--os-bg)] px-3 py-1.5 text-sm text-[var(--os-fg)] focus:border-[var(--os-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--os-accent)]/25"
            >
              {dateOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>

          {clients.length > 0 ? (
            <ClientFilter
              clients={clients}
              clientSlug={clientSlug}
              basePath={basePath}
              extraParams={{
                ...(dateKey !== "stage_due" ? { date: dateKey } : {}),
                month,
              }}
            />
          ) : null}

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              className={quietButtonClass}
              onClick={() =>
                pushQuery(router, basePath, {
                  dateKey,
                  month: shiftMonth(month, -1),
                  clientSlug,
                })
              }
            >
              Previous
            </button>
            <p className="min-w-[9rem] text-center text-sm font-medium text-[var(--os-fg)]">
              {MONTH_NAMES[monthNum - 1]} {year}
            </p>
            <button
              type="button"
              className={quietButtonClass}
              onClick={() =>
                pushQuery(router, basePath, {
                  dateKey,
                  month: shiftMonth(month, 1),
                  clientSlug,
                })
              }
            >
              Next
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 px-4 py-4">
        <div className="overflow-hidden rounded-lg border border-[var(--os-border)] bg-[var(--os-bg)]">
          <div className="grid grid-cols-7 border-b border-[var(--os-border)] bg-[var(--os-muted)]/20">
            {WEEKDAYS.map((d) => (
              <div
                key={d}
                className="px-2 py-2 text-center text-xs font-medium uppercase tracking-wide text-[var(--os-sidebar)]"
              >
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {cells.map((day, i) => {
              if (!day) {
                return (
                  <div
                    key={`empty-${i}`}
                    className="min-h-[7.5rem] border-b border-r border-[var(--os-border)]/60 bg-[var(--os-muted)]/10"
                  />
                );
              }
              const dayEvents = byDay.get(day) ?? [];
              const isToday = day === today;
              const dayNum = Number(day.slice(8));
              return (
                <div
                  key={day}
                  className={`min-h-[7.5rem] border-b border-r border-[var(--os-border)]/60 p-1.5 ${
                    isToday ? "bg-[var(--os-accent)]/5" : ""
                  }`}
                >
                  <p
                    className={`mb-1 text-xs font-medium ${
                      isToday ? "text-[var(--os-accent)]" : "text-[var(--os-sidebar)]"
                    }`}
                  >
                    {dayNum}
                  </p>
                  <ul className="flex flex-col gap-1">
                    {dayEvents.slice(0, 4).map((e) => {
                      const body = (
                        <>
                          <span className="line-clamp-2">{e.title}</span>
                          {e.clientName ? (
                            <span className="mt-0.5 block truncate text-[10px] text-[var(--os-sidebar)]">
                              {e.clientName}
                            </span>
                          ) : null}
                        </>
                      );
                      const className =
                        "block rounded px-1.5 py-1 text-left text-[11px] leading-snug text-[var(--os-fg)] bg-[var(--os-muted)]/25 hover:bg-[var(--os-accent)]/15";
                      return (
                        <li key={e.key}>
                          {linkDeals ? (
                            <Link href={`/os/deals/${e.dealId}`} className={className}>
                              {body}
                            </Link>
                          ) : (
                            <div className={className}>{body}</div>
                          )}
                        </li>
                      );
                    })}
                    {dayEvents.length > 4 ? (
                      <li className="px-1 text-[10px] text-[var(--os-sidebar)]">
                        +{dayEvents.length - 4} more
                      </li>
                    ) : null}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </main>
  );
}
