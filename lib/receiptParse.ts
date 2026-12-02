// Turns the raw text from receipt OCR into item rows. Best effort: the person checks and fixes the result.
export type Scanned = { items: { name: string; amount: string }[]; tax: string };

const PRICE = /(-?\d{1,6}[.,]\d{2})\s*[A-Za-z]?\s*$/;
const SKIP = /\b(sub\s?-?total|total|cash|change|visa|master|amex|nets|paynow|card|round(ing)?|balance|tender|amount due|payment)\b/i;
const TAX = /\b(gst|vat|tax|service( charge)?|svc|s\/c)\b/i;

export function parseReceipt(text: string): Scanned {
  const items: Scanned["items"] = [];
  let tax = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(PRICE);
    if (!m) continue;
    const amount = Number(m[1].replace(",", "."));
    const name = line.slice(0, m.index).replace(/[\s.:*_-]+$/, "").replace(/^[\s.:*_-]+/, "");
    if (!(amount > 0)) continue;
    if (SKIP.test(line)) continue;
    if (TAX.test(line)) { tax += amount; continue; }
    if (name.length < 2) continue;
    items.push({ name: name.slice(0, 60), amount: amount.toFixed(2) });
  }
  return { items, tax: tax ? tax.toFixed(2) : "" };
}
