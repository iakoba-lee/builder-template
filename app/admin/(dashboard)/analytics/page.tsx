import { loadClickAggregates } from "@/lib/click-counts";
import { getPrimaryClient, requireUser } from "@/lib/data";
import {
  agencyDay,
  agencyDaysBetween,
  formatAgencyDay,
  isLiveLink,
  onPageRange,
  shiftAgencyDay,
  todayAgencyDay,
} from "@/lib/link-schedule";
import { socialPlatformForUrl } from "@/lib/social";
import { AnalyticsClicks, type ClicksRange } from "./analytics-clicks";
import { AnalyticsLinks } from "./analytics-links";
import { AnalyticsSocials } from "./analytics-socials";

function seriesFromDays(
  dayKeys: string[],
  countsByDay: Map<string, number>,
): { day: string; count: number }[] {
  return dayKeys.map((day) => ({
    day,
    count: countsByDay.get(day) ?? 0,
  }));
}

function sumSeries(series: { day: string; count: number }[]) {
  return series.reduce((sum, point) => sum + point.count, 0);
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export default async function AnalyticsPage() {
  const { supabase } = await requireUser();
  const loaded = await getPrimaryClient(supabase);

  if (!loaded) {
    return (
      <main className="px-8 py-8">
        <h1 className="text-3xl font-bold text-[#2f6bff]">Analytics</h1>
        <p className="mt-4 text-sm text-neutral-600">No client is set up yet.</p>
      </main>
    );
  }

  const now = new Date();
  const todayDay = todayAgencyDay(now);
  const accent = loaded.theme?.color ?? "#2F6BFF";

  const clicks = await loadClickAggregates(
    supabase,
    loaded.client.id,
    todayDay,
  );
  const countsByDay = clicks.byDay;
  const dayKeys30 = agencyDaysBetween(shiftAgencyDay(todayDay, -29), todayDay);
  let earliestDay: string | null = null;
  for (const day of countsByDay.keys()) {
    if (!earliestDay || day < earliestDay) earliestDay = day;
  }

  function seriesForDays(linkId: string, days: string[]) {
    const byDayForLink = clicks.byLink.get(linkId)?.byDay;
    return days.map((day) => ({
      day,
      count: byDayForLink?.get(day) ?? 0,
    }));
  }

  function seriesForLink(linkId: string) {
    return seriesForDays(linkId, dayKeys30);
  }

  const weekStart = shiftAgencyDay(todayDay, -6);
  const monthStart = `${todayDay.slice(0, 8)}01`;
  const allStart = earliestDay ?? weekStart;

  const weekSeries = seriesFromDays(
    agencyDaysBetween(weekStart, todayDay),
    countsByDay,
  );
  const monthSeries = seriesFromDays(
    agencyDaysBetween(monthStart, todayDay),
    countsByDay,
  );
  const allSeries = seriesFromDays(
    agencyDaysBetween(allStart, todayDay),
    countsByDay,
  );

  const ranges: ClicksRange[] = [
    {
      key: "7d",
      label: "Last 7 days",
      total: sumSeries(weekSeries),
      series: weekSeries,
    },
    {
      key: "month",
      label: "This month",
      total: sumSeries(monthSeries),
      series: monthSeries,
    },
    {
      key: "all",
      label: "All time",
      total: clicks.total,
      series: allSeries,
    },
  ];

  const totalClicks = clicks.total;
  const socialItems: {
    id: string;
    title: string;
    platform: ReturnType<typeof socialPlatformForUrl>;
    url: string;
    clicks: number;
    today: number;
    series: { day: string; count: number }[];
  }[] = [];
  const archivedItems: {
    id: string;
    title: string;
    url: string;
    domain: string;
    redirectPath: string;
    clicks: number;
    today: number;
    share: number;
    series: { day: string; count: number }[];
    trendSubtitle: string;
  }[] = [];
  const linkItems: {
    id: string;
    title: string;
    url: string;
    domain: string;
    redirectPath: string;
    clicks: number;
    today: number;
    share: number;
    series: { day: string; count: number }[];
  }[] = [];

  for (const link of loaded.links) {
    const linkClicks = clicks.byLink.get(link.id);
    const linkTotal = linkClicks?.total ?? 0;
    const todayClicks = linkClicks?.today ?? 0;

    const item = {
      id: link.id,
      title: link.title,
      url: link.url,
      domain: domainOf(link.url),
      redirectPath: `/l/${link.id}`,
      clicks: linkTotal,
      today: todayClicks,
      share: totalClicks > 0 ? Math.round((linkTotal / totalClicks) * 100) : 0,
      series: seriesForLink(link.id),
    };

    if (link.placement !== "profile" && !isLiveLink(link)) {
      const range = onPageRange(link, now);
      const startDay = agencyDay(range.start.toISOString());
      const endDay = agencyDay(range.end.toISOString());
      const start = formatAgencyDay(range.start.toISOString());
      const end = formatAgencyDay(range.end.toISOString());
      const span = start === end ? start : `${start} – ${end}`;
      archivedItems.push({
        ...item,
        series: seriesForDays(link.id, agencyDaysBetween(startDay, endDay)),
        trendSubtitle: `Clicks while it was on the page · ${span} · ${item.domain}`,
      });
      continue;
    }

    if (link.placement === "profile") {
      socialItems.push({
        id: link.id,
        title: link.title,
        platform: socialPlatformForUrl(link.url),
        url: link.url,
        clicks: linkTotal,
        today: todayClicks,
        series: seriesForLink(link.id),
      });
      continue;
    }

    linkItems.push(item);
  }

  return (
    <main className="px-8 py-8">
      <h1 className="text-3xl font-bold text-[#2f6bff]">Analytics</h1>
      <AnalyticsClicks
        todayCount={clicks.today}
        ranges={ranges}
        accent={accent}
      />
      <AnalyticsSocials socials={socialItems} accent={accent} />
      <AnalyticsLinks links={linkItems} accent={accent} />
      {archivedItems.length > 0 ? (
        <AnalyticsLinks
          links={archivedItems}
          accent={accent}
          heading="Archived"
        />
      ) : null}
    </main>
  );
}
