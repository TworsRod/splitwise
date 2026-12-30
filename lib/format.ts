// Currencies differ in minor units (SGD 2 decimals, JPY 0). Amounts are stored as whole minor units.
// The same table as currency_digits() in the database. The browser's own data is not used here: it says 0 for IDR, HUF, COP
// and others, so the database rejected those expenses.
const NO_DECIMALS = ["BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "UYI", "VND", "VUV", "XAF", "XOF", "XPF"];
const THREE_DECIMALS = ["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"];
export const digits = (cur: string) => (NO_DECIMALS.includes(cur) ? 0 : THREE_DECIMALS.includes(cur) ? 3 : 2);

/** How many decimals people actually type and read: none for rupiah, forint and the like, which only have cents on paper. */
export const cashDigits = (cur: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency: cur }).resolvedOptions().maximumFractionDigits === 0 ? 0 : digits(cur);
// decimals to show: the cash ones, unless this amount really has a fraction
const shown = (minor: number, cur: string) => (minor % 10 ** (digits(cur) - cashDigits(cur)) === 0 ? cashDigits(cur) : digits(cur));

export const fmt = (minor: number, cur: string) => {
  const d = shown(minor, cur);
  return new Intl.NumberFormat("en", { style: "currency", currency: cur, minimumFractionDigits: d, maximumFractionDigits: d }).format(minor / 10 ** digits(cur));
};

/** The number and currency apart, so the screen can show the currency small and the number large. A real minus sign for negatives. */
export function moneyParts(minor: number, cur: string, signed = false): { cur: string; num: string } {
  const d = shown(minor, cur);
  const num = new Intl.NumberFormat("en", { minimumFractionDigits: d, maximumFractionDigits: d }).format(Math.abs(minor) / 10 ** digits(cur));
  return { cur, num: (signed && minor < 0 ? "\u2212" : "") + num };
}

/** "1,234.50" -> 1234.5. A comma followed by one or two digits is a decimal comma ("12,50", "1.000,50"), as some phone keypads type it. */
export function parseAmount(text: string): number {
  const t = text.trim();
  const n = /^(\d+|\d{1,3}(\.\d{3})+),\d{1,2}$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  return n ? Number(n) : NaN;
}

/** parseAmount for money. Dong, rupiah and the like have no cents in cash, so there a dot before groups of three is a
 *  thousands dot ("500.000"). Not for three-decimal currencies, where "333.333" dinar is a real fraction. */
export function parseMoney(text: string, cur: string): number {
  const t = text.trim();
  const grouped = cashDigits(cur) === 0 && digits(cur) < 3 && /^[1-9]\d{0,2}\.\d{3}(\.?\d{3})*$/.test(t);
  return parseAmount(grouped ? t.replace(/\./g, "") : t);
}

/** "12.5" -> 1250 (null if not a positive amount) */
export function toMinor(text: string, cur: string): number | null {
  const n = parseMoney(text, cur);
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
      // a source that hangs on a weak signal mustn't block the next one
      const r = await fetch(src.url, AbortSignal.timeout ? { signal: AbortSignal.timeout(6000) } : undefined);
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
    if (live) {
      // only today's rate is remembered: an old date's rate must not come back later labelled as current
      if (!(date && date < new Date().toISOString().slice(0, 10))) store?.setItem(key, JSON.stringify({ rate: live, on: new Date().toLocaleDateString("en-CA") }));
      return { rate: live };
    }
    const c = JSON.parse(store?.getItem(key) ?? "null");
    if (c && c.rate > 0) return { rate: c.rate, cachedOn: c.on };
  } catch { /* storage unavailable or unreadable: behave like no cache */ }
  return live ? { rate: live } : null;
}

/** The step payments are rounded to: 5 cents for dollars/euros, 1,000 for VND and IDR, 100 for KRW, 10 for other whole-number currencies. */
export const roundUnit = (cur: string) =>
  Math.round((({ VND: 1000, IDR: 1000, KRW: 100 } as Record<string, number>)[cur] ?? (cashDigits(cur) === 0 ? 10 : 0.05)) * 10 ** digits(cur));
export const roundTo = (minor: number, unit: number) => Math.round(minor / unit) * unit;
/** Rounds each payer's running total, so several payments from one person don't drift more than half a step from what they owe. */
export function roundPlan<P extends { from: string; cents: number }>(plan: P[], unit: number): P[] {
  const sum: Record<string, number> = {};
  return plan.map((p) => {
    const before = roundTo(sum[p.from] ?? 0, unit);
    sum[p.from] = (sum[p.from] ?? 0) + p.cents;
    return { ...p, cents: roundTo(sum[p.from], unit) - before };
  }).filter((p) => p.cents > 0);
}

/** An exchange rate the way a money changer says it: "1 SGD = 20,000 VND" rather than "1 VND = 0.00005 SGD". */
export function rateText(from: string, to: string, rate: number): string {
  const n = (v: number) => v.toLocaleString("en", { maximumSignificantDigits: 6 });
  return rate > 0 && rate < 1 ? `1 ${to} = ${n(1 / rate)} ${from}` : `1 ${from} = ${n(rate)} ${to}`;
}
