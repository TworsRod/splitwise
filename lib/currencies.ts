// The currency list comes from the browser itself (Intl), so it covers every ISO currency with no list to maintain.
const FALLBACK = ["SGD", "USD", "EUR", "GBP", "JPY", "AUD", "MYR", "THB", "VND", "IDR", "PHP", "KRW", "HKD", "CNY", "INR", "CHF", "CAD", "NZD", "TWD"];

export type Currency = { code: string; name: string; flag: string };

// "VND" -> Vietnam's flag (currency codes start with their country code). Codes like XAF or XDR have no single country.
export function flagOf(code: string) {
  if (!/^[A-Z]{3}$/.test(code) || code[0] === "X" || code === "ANG") return "🏳️";
  return String.fromCodePoint(...[code[0], code[1]].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

let cache: Currency[] | null = null;
export function allCurrencies(): Currency[] {
  if (cache) return cache;
  let codes: string[];
  try { codes = (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf("currency"); } catch { codes = FALLBACK; }
  let names: Intl.DisplayNames | null = null;
  try { names = new Intl.DisplayNames(["en"], { type: "currency" }); } catch { /* names fall back to the code */ }
  cache = codes.map((code) => ({ code, name: names?.of(code) ?? code, flag: flagOf(code) }));
  return cache;
}

export const currencyName = (code: string) => allCurrencies().find((c) => c.code === code)?.name ?? code;

/** Search by code or name; shorter, closer matches first. */
export function searchCurrencies(q: string, list = allCurrencies()) {
  const s = q.trim().toLowerCase();
  if (!s) return list;
  const rank = (c: Currency) => (c.code.toLowerCase() === s ? 0 : c.code.toLowerCase().startsWith(s) ? 1 : c.name.toLowerCase().startsWith(s) ? 2 : 3);
  return list.filter((c) => c.code.toLowerCase().includes(s) || c.name.toLowerCase().includes(s)).sort((a, b) => rank(a) - rank(b) || a.code.localeCompare(b.code));
}
