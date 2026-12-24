// The database returns at most 1,000 rows at a time, so a long trip must be read in pages or balances come out wrong.
type Res<T> = { data: T[] | null; error: { message: string } | null; count?: number | null };

/** `page` must ask for { count: "exact" } and sort in a fixed order. */
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<Res<T>>): Promise<Res<T>> {
  const rows: T[] = [];
  for (;;) {
    const r = await page(rows.length, rows.length + 999);
    if (r.error) return r;
    rows.push(...(r.data ?? []));
    if (!r.data?.length || rows.length >= (r.count ?? 0)) {
      // something added between two pages shifts the rows along, so one can arrive twice
      return { ...r, data: [...new Map(rows.map((x, i) => [(x as { id?: string }).id ?? i, x])).values()] };
    }
  }
}
