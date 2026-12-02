// Turns the raw text from receipt OCR into item rows. Best effort: the person checks and fixes the result.
export type Scanned = { items: { name: string; amount: string }[]; tax: string; tip: string; total: string };

const SKIP = /\b(sub\s?-?total|cash|change|visa|master|amex|nets|paynow|card|round(ing)?|balance|tender|amount due|payment)\b/i;
const TOTAL = /\btotal\b/i;
const TAX = /\b(gst|vat|tax|service( charge)?|svc|s\/c)\b/i;
const TIP = /\b(tip|gratuity)\b/i;
const TAIL = /(\d[\d.,]*)\s*[A-Za-z]{0,2}\s*$/;

// "1,234.50", "3,50", "65.000" or "65000" -> a number in major units; null when it doesn't look like a price
export function parseAmount(token: string, digits: number): number | null {
  const t = token.replace(/[.,]+$/, "");
  if (digits === 0) {
    if (!/^\d{1,3}([.,]\d{3})+$|^\d{3,}$/.test(t)) return null; // whole-number currencies price in thousands: "65.000" or "65000"
    return Number(t.replace(/[.,]/g, ""));
  }
  const dec = t.match(/^(\d{1,3}(?:[.,]\d{3})*|\d+)[.,](\d{2})$/);
  if (!dec) return null; // a bare "12" is more likely a table number or a quantity than a price
  return Number(dec[1].replace(/[.,]/g, "") + "." + dec[2]);
}

export function parseReceipt(text: string, digits = 2): Scanned {
  const items: Scanned["items"] = [];
  let tax = 0, tip = 0, total = 0;
  const show = (n: number) => n.toFixed(digits);
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(TAIL);
    if (!m) continue;
    const amount = parseAmount(m[1], digits);
    if (amount === null || !(amount > 0)) continue;
    const name = line.slice(0, m.index).replace(/[\s.:*_%-]+$/, "").replace(/^[\s.:*_-]+/, "");
    if (TOTAL.test(line) && !/sub\s?-?total/i.test(line)) { total = amount; continue; }
    if (SKIP.test(line)) continue;
    if (TIP.test(line)) { tip += amount; continue; }
    if (TAX.test(line)) { tax += amount; continue; }
    if (name.length < 2) continue;
    items.push({ name: name.slice(0, 60), amount: show(amount) });
  }
  return { items, tax: tax ? show(tax) : "", tip: tip ? show(tip) : "", total: total ? show(total) : "" };
}

// Says whether the scan adds up to the receipt's own total, so a missed or misread line gets noticed.
export function checkTotal(s: Scanned): string {
  if (!s.total) return "";
  const sum = s.items.reduce((a, i) => a + Number(i.amount), 0) + Number(s.tax || 0) + Number(s.tip || 0);
  const diff = Math.abs(sum - Number(s.total));
  return diff < 0.005 ? `Everything adds up to the receipt total (${s.total}).` : `The receipt total is ${s.total} but these add up to ${sum.toFixed(s.total.includes(".") ? 2 : 0)}. A line may be missing or misread: check each one.`;
}
