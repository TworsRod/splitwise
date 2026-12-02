// Currencies differ in minor units (SGD 2 decimals, JPY 0). Amounts are stored as whole minor units.
export const digits = (cur: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency: cur }).resolvedOptions().maximumFractionDigits ?? 2;

export const fmt = (minor: number, cur: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency: cur }).format(minor / 10 ** digits(cur));

/** "12.5" -> 1250 (null if not a positive amount) */
export function toMinor(text: string, cur: string): number | null {
  const n = Number(text.replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 10 ** digits(cur));
}

/** minor units of `from` -> minor units of `to` at `rate` (1 major `from` = rate major `to`) */
export const convertMinor = (minor: number, from: string, to: string, rate: number) =>
  Math.round((minor / 10 ** digits(from)) * rate * 10 ** digits(to));

/** Exchange rate on a given day (YYYY-MM-DD); today's rate when no date or a future date is given. */
export async function fetchRate(from: string, to: string, date?: string): Promise<number | null> {
  if (from === to) return 1;
  try {
    const day = date && date < new Date().toISOString().slice(0, 10) ? date : "latest";
    const r = await fetch(`https://api.frankfurter.dev/v1/${day}?base=${from}&symbols=${to}`);
    const j = await r.json();
    return j.rates?.[to] ?? null;
  } catch {
    return null;
  }
}
