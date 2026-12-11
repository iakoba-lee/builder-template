// PostgREST returns at most 1000 rows per request. Without paging, dashboards
// and boards silently truncate — same bug click analytics hit (lib/click-counts.ts).

const PAGE_SIZE = 1000;
const MAX_PAGES = 200;

type PageResult<T> = {
  data: T[] | null;
  error: { message: string } | null;
};

export async function selectAllPages<T>(
  runPage: (from: number, to: number) => PromiseLike<PageResult<T>>,
  label = "rows",
): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE_SIZE;
    const { data, error } = await runPage(from, from + PAGE_SIZE - 1);
    if (error) {
      throw new Error(`Could not load ${label}: ${error.message}`);
    }
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
  }
  throw new Error(
    `Could not load all ${label}: exceeded ${MAX_PAGES * PAGE_SIZE} rows. Aggregate in the database before loading more.`,
  );
}
