/** Read every page in a bounded source before projecting financial history. */
export async function dbk188HistoryPages<T>(
  fetchPage: (cursor: { time: string; id: string } | null, size: number) => Promise<T[]>,
  cursorOf: (row: T) => { time: string; id: string },
  label: string,
  maxRows = 10000,
  pageSize = 250,
): Promise<T[]> {
  const rows: T[] = [];
  const seen = new Set<string>();
  let cursor: { time: string; id: string } | null = null;
  while (true) {
    const page = await fetchPage(cursor, pageSize);
    if (page.length > pageSize || rows.length + page.length > maxRows) throw new Error(`DBK188 ${label} history exceeds ${maxRows} rows; use a narrower range.`);
    for (const row of page) {
      const next = cursorOf(row);
      if (!next.id || !next.time || !Number.isFinite(Date.parse(next.time)) || seen.has(next.id)) throw new Error(`DBK188 ${label} history cursor invalid`);
      seen.add(next.id);
      rows.push(row);
    }
    if (page.length < pageSize) return rows;
    cursor = cursorOf(page[page.length - 1]);
  }
}
