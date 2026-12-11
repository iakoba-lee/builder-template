"use client";

import { useMemo, useState } from "react";
import { stageLabel } from "@/lib/agency-os/stages";
import { ClientFilter } from "./client-filter";
import { fmtDay, inputClass, money } from "./ui";

export type CreatorBoardCard = {
  key: string;
  title: string;
  subtitle: string;
  due: string | null;
  overdue: boolean;
  yourTurn: boolean;
  cut: number | null;
  value: number | null;
  fee: number | null;
};

type Column = {
  key: string;
  level: "deal" | "video";
  cards: CreatorBoardCard[];
};

type ClientOption = { id: string; slug: string; name: string };

export function CreatorBoardClient({
  clientName,
  clients,
  selectedSlug,
  columns,
}: {
  clientName: string;
  clients: ClientOption[];
  selectedSlug: string;
  columns: Column[];
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    if (!needle) return columns;
    return columns.map((col) => ({
      ...col,
      cards: col.cards.filter(
        (c) =>
          c.title.toLowerCase().includes(needle) ||
          c.subtitle.toLowerCase().includes(needle),
      ),
    }));
  }, [columns, needle]);

  return (
    <main className="flex min-h-full flex-col bg-[var(--os-bg)]">
      <header className="border-b border-[var(--os-border)] px-6 py-4">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--os-fg)]">Deal tracker</h1>
        <p className="mt-0.5 text-sm text-[var(--os-sidebar)]">
          {clientName}. Deals move left to right. Videos show as their own cards while they&apos;re being made.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {clients.length > 1 ? (
            <ClientFilter
              clients={clients.map((c) => ({ slug: c.slug, name: c.name }))}
              clientSlug={selectedSlug}
              basePath="/os"
              allLabel="All channels"
            />
          ) : null}
          <label className="relative min-w-[14rem] flex-1 sm:max-w-xs">
            <span className="sr-only">Search deals</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search deals"
              className={`${inputClass} mt-0`}
            />
          </label>
        </div>
      </header>
      <div className="flex-1 overflow-x-auto bg-[var(--os-muted)]/15 px-4 py-4">
        <div className="flex min-h-[calc(100vh-10rem)] gap-3">
          {filtered.map((col) => (
            <section key={col.key} className="flex w-[16rem] shrink-0 flex-col">
              <div className="rounded-lg border border-[var(--os-border)] bg-[var(--os-bg)] px-3 py-2.5 shadow-sm">
                <h2 className="truncate text-sm font-semibold text-[var(--os-fg)]">{stageLabel(col.key)}</h2>
                <p className="mt-0.5 text-xs text-[var(--os-sidebar)]">
                  {col.cards.length} {col.level === "video" ? "videos" : "deals"}
                </p>
              </div>
              <div className="mt-2 flex flex-1 flex-col gap-2">
                {col.cards.map((card) => (
                  <div
                    key={card.key}
                    className={`rounded-lg border bg-[var(--os-bg)] p-3 shadow-sm ${
                      card.overdue
                        ? "border-red-300 border-l-[3px] border-l-red-500"
                        : card.yourTurn
                          ? "border-[var(--os-accent)]"
                          : "border-[var(--os-border)]"
                    }`}
                  >
                    <p className="text-sm font-medium text-[var(--os-fg)]">{card.title}</p>
                    {card.subtitle ? <p className="mt-0.5 text-xs text-[var(--os-sidebar)]">{card.subtitle}</p> : null}
                    <div className="mt-2 flex items-center justify-between gap-2 text-xs text-[var(--os-sidebar)]">
                      {card.yourTurn ? (
                        <span className="rounded bg-[var(--os-accent)] px-1.5 py-0.5 font-medium text-[var(--os-bg)]">
                          Your turn
                        </span>
                      ) : (
                        <span />
                      )}
                      {card.due ? (
                        <span className={card.overdue ? "font-semibold text-red-600" : ""}>
                          {card.overdue ? "Overdue " : "Due "}
                          {fmtDay(card.due)}
                        </span>
                      ) : null}
                    </div>
                    {card.cut != null ? (
                      <p className="mt-2 text-xs text-[var(--os-fg)]">
                        <span className="font-semibold">Your cut {money(card.cut)}</span>
                        <span className="text-[var(--os-sidebar)]">
                          {" "}
                          of {money(card.value)} · agency commission {money(card.fee)}
                        </span>
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
