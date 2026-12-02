// Small helpers for trip dates, the cover emoji/colour and expense tags.

/** Today, kept inside the trip dates (so a new expense starts on a day of the trip). Dates are YYYY-MM-DD text. */
export function clampDay(day: string, start: string | null, end: string | null): string {
  if (start && day < start) return start;
  if (end && day > end) return end;
  return day;
}

/** "Day 3" for an expense date inside the trip; null with no start date or before it. */
export function tripDay(spentOn: string, start: string | null): number | null {
  if (!start || spentOn < start) return null;
  return Math.round((Date.parse(spentOn) - Date.parse(start)) / 864e5) + 1;
}

/** "3–9 Dec 2026", "30 Nov – 4 Dec 2026", or just the one day. Reads the text, so no time zone surprises. */
export function dateRange(start: string | null, end: string | null): string {
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const p = (d: string) => ({ y: d.slice(0, 4), m: M[Number(d.slice(5, 7)) - 1], d: String(Number(d.slice(8, 10))) });
  if (!start && !end) return "";
  if (!start || !end || start === end) { const x = p((start ?? end)!); return `${x.d} ${x.m} ${x.y}`; }
  const a = p(start), b = p(end);
  if (a.y === b.y && a.m === b.m) return `${a.d}–${b.d} ${b.m} ${b.y}`;
  return a.y === b.y ? `${a.d} ${a.m} – ${b.d} ${b.m} ${b.y}` : `${a.d} ${a.m} ${a.y} – ${b.d} ${b.m} ${b.y}`;
}

/** Adds a typed tag: trimmed, 30 characters at most, no repeats (any case), no more than 5. */
export function parseTag(text: string, tags: string[]): string[] {
  const t = text.replace(/[,\n]/g, " ").trim().slice(0, 30);
  if (!t || tags.length >= 5 || tags.some((x) => x.toLowerCase() === t.toLowerCase())) return tags;
  return [...tags, t];
}

/** Background for a trip's cover chip. Dark enough that white text passes contrast. */
export const coverColour = (hue: number | null) => (hue === null ? undefined : `hsl(${hue} 55% 36%)`);
