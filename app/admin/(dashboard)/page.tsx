import { loadClickAggregates } from "@/lib/click-counts";
import { getPrimaryClient, requireUser } from "@/lib/data";
import {
  agencyDay,
  agencyDaysBetween,
  isLiveLink,
  onPageRange,
  shiftAgencyDay,
  todayAgencyDay,
} from "@/lib/link-schedule";
import { PageEditor, type LinkClickStats } from "./page-editor";

export default async function MyPage() {
  const { supabase } = await requireUser();
  const loaded = await getPrimaryClient(supabase);

  if (!loaded) {
    return (
      <main className="px-8 py-8">
        <h1 className="text-3xl font-bold text-[#2f6bff]">My Page</h1>
        <p className="mt-4 text-sm text-neutral-600">
          No client is set up yet.
        </p>
      </main>
    );
  }

  const now = new Date();
  const todayDay = todayAgencyDay(now);
  const dayKeys = agencyDaysBetween(shiftAgencyDay(todayDay, -29), todayDay);
  const clicks = await loadClickAggregates(
    supabase,
    loaded.client.id,
    todayDay,
  );

  const linkStats: Record<string, LinkClickStats> = {};
  for (const link of loaded.links) {
    const linkClicks = clicks.byLink.get(link.id);
    const linkTotal = linkClicks?.total ?? 0;
    const byDay = linkClicks?.byDay;
    const archived = link.placement === "page" && !isLiveLink(link);
    const range = archived ? onPageRange(link, now) : null;
    const keys = range
      ? agencyDaysBetween(
          agencyDay(range.start.toISOString()),
          agencyDay(range.end.toISOString()),
        )
      : dayKeys;
    linkStats[link.id] = {
      clicks: linkTotal,
      today: linkClicks?.today ?? 0,
      share:
        clicks.total > 0 ? Math.round((linkTotal / clicks.total) * 100) : 0,
      series: keys.map((day) => ({
        day,
        count: byDay?.get(day) ?? 0,
      })),
    };
  }

  return (
    <PageEditor
      client={loaded.client}
      theme={loaded.theme}
      links={loaded.links.filter((link) => isLiveLink(link))}
      archivedLinks={loaded.links
        .filter((link) => link.placement === "page" && !isLiveLink(link))
        .sort((a, b) =>
          (b.archived_at ?? b.expires_at ?? "").localeCompare(
            a.archived_at ?? a.expires_at ?? "",
          ),
        )}
      linkStats={linkStats}
    />
  );
}
