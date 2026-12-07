// Currencies differ in minor units (SGD 2 decimals, JPY 0). Amounts are stored as whole minor units.
export const digits = (cur: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency: cur }).resolvedOptions().maximumFractionDigits ?? 2;

export const fmt = (minor: number, cur: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency: cur }).format(minor / 10 ** digits(cur));

/** The number and currency apart, so the screen can show the currency small and the number large. A real minus sign for negatives. */
export function moneyParts(minor: number, cur: string, signed = false): { cur: string; num: string } {
  const d = digits(cur);
  const num = new Intl.NumberFormat("en", { minimumFractionDigits: d, maximumFractionDigits: d }).format(Math.abs(minor) / 10 ** d);
  return { cur, num: (signed && minor < 0 ? "\u2212" : "") + num };
}

/** "12.5" -> 1250 (null if not a positive amount) */
export function toMinor(text: string, cur: string): number | null {
  const n = Number(text.replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 10 ** digits(cur));
}

/** minor units of `from` -> minor units of `to` at `rate` (1 major `from` = rate major `to`) */
export const convertMinor = (minor: number, from: string, to: string, rate: number) =>
  Math.round((minor / 10 ** digits(from)) * rate * 10 ** digits(to));

/** Where to look a rate up, best source first. The first two cover about 200 currencies (VND, LAK, KHR and so on) with daily history from
 *  March 2024; Frankfurter (ECB) only has ~30 major currencies, so it is the last resort. */
export function rateSources(from: string, to: string, date?: string, today = new Date().toISOString().slice(0, 10)) {
  const day = date && date < today ? date : "latest";
  const f = from.toLowerCase(), t = to.toLowerCase();
  const pick = (j: Record<string, Record<string, number>>) => j?.[f]?.[t];
  return [
    { url: `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${day}/v1/currencies/${f}.json`, pick },
    { url: `https://${day}.currency-api.pages.dev/v1/currencies/${f}.json`, pick },
    { url: `https://api.frankfurter.dev/v1/${day}?base=${from}&symbols=${to}`, pick: (j: { rates?: Record<string, number> }) => j?.rates?.[to] },
  ] as { url: string; pick: (j: never) => number | undefined }[];
}

/** Exchange rate on a given day (YYYY-MM-DD); today's rate when no date or a future date is given. Null if no source knows it. */
export async function fetchRate(from: string, to: string, date?: string): Promise<number | null> {
  if (from === to) return 1;
  for (const src of rateSources(from, to, date)) {
    try {
      const r = await fetch(src.url);
      if (!r.ok) continue;
      const rate = src.pick(await r.json() as never);
      if (typeof rate === "number" && rate > 0) return rate;
    } catch { /* try the next source */ }
  }
  return null;
}

type RateStore = Pick<Storage, "getItem" | "setItem">;
/**
 * Like fetchRate, but remembers the last rate it got for each pair and falls back to it with no signal.
 * `cachedOn` is set only when the rate is a remembered one, so the form can say so.
 */
export async function fetchRateCached(from: string, to: string, date?: string, store: RateStore | undefined = typeof localStorage === "undefined" ? undefined : localStorage): Promise<{ rate: number; cachedOn?: string } | null> {
  const key = `rate:${from}>${to}`;
  const live = await fetchRate(from, to, date);
  try {
    if (live) { store?.setItem(key, JSON.stringify({ rate: live, on: new Date().toLocaleDateString("en-CA") })); return { rate: live }; }
    const c = JSON.parse(store?.getItem(key) ?? "null");
    if (c && c.rate > 0) return { rate: c.rate, cachedOn: c.on };
  } catch { /* storage unavailable or unreadable: behave like no cache */ }
  return live ? { rate: live } : null;
}

/** The step payments are rounded to: 5 cents for dollars/euros, 1,000 for VND and IDR, 100 for KRW, 10 for other whole-number currencies. */
export const roundUnit = (cur: string) => ({ VND: 1000, IDR: 1000, KRW: 100 } as Record<string, number>)[cur] ?? (digits(cur) === 0 ? 10 : digits(cur) === 3 ? 50 : 5);
export const roundTo = (minor: number, unit: number) => Math.round(minor / unit) * unit;
