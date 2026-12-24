// Turns the raw text from receipt OCR into item rows. Best effort: the person checks and fixes the result.
export type Scanned = { items: { name: string; amount: string }[]; tax: string; tip: string; total: string; discount?: string };

// a currency sign or code next to the price ("12,50 €", "65.000đ", "S$ 4.00"); letter codes only as whole words, so "Farm" keeps its "rm"
const CUR = String.raw`(?:(?<![a-z])(?:s\$|rm|vnd|sgd|usd|eur|gbp|jpy|thb|krw|myr)(?![a-z])|[€£¥₫₩฿$]|円|元|원|đ(?!\p{L}))`;
// the price at the end of a line; a minus touching the number marks money taken off ("-2.00", "2.00-"), a spaced dash is just a separator
const TAIL = new RegExp(String.raw`(?<neg>[-−])?(?<cur1>${CUR}\s*)?(?<num>\d[\d.,]*)\s*(?<cur2>${CUR}|[a-z]{0,2})?(?<neg2>-)?\s*$`, "iu");
const IS_CUR = new RegExp(`^${CUR}`, "iu");
const SKIP = /\b(sub\s?-?total|zwischensumme|cash|change|visa|master|amex|nets|paynow|card|round(ing)?|balance|tender|amount due|payment|tien mat|tien thua|contanti|mwst|iva|tva|tax code|mst|ma so thue|tel|fax|hotline)\b|\bphone\s*(no\b|[:.#+])/i;
const CASH_LINE = new RegExp(String.raw`^(bar|resto)\b[\s:.]*(${CUR}\s*)?\d`, "iu"); // German "cash" and Italian "change"
const TOTAL = /\b(total|totale|summe|gesamt|tong cong)\b|合計|合计/i;
const TAX = /\b(gst|vat|tax|service( charge)?|svc|s\/c)\b/i;
const TIP = /\b(tip|gratuity)\b/i;
// "promo" and "savings" are left out: they're usually part of a set meal's name, and a real one has a minus sign
const DISCOUNT = /\b(discount|voucher|rabatt|sconto|total savings?|savings? total)\b/i;

// "1,234.50", "3,50", "65.000" or "65000" -> a number in major units; null when it doesn't look like a price.
// `marked`: a currency sign sat next to it, so even "¥80" is a price.
export function parseAmount(token: string, digits: number, marked = false): number | null {
  const t = token.replace(/[.,]+$/, "");
  if (digits === 0) {
    // whole-number currencies price in thousands: "65.000" or "65000"; ten digits or more is a phone number or barcode
    if (!/^\d{1,3}([.,]\d{3}){1,2}$|^\d{3,9}$/.test(t) && !(marked && /^\d{1,2}$/.test(t))) return null;
    return Number(t.replace(/[.,]/g, ""));
  }
  const dec = t.match(new RegExp(`^(\\d{1,3}(?:[.,]\\d{3}){1,2}|\\d{1,9})[.,](\\d{${digits}})$`));
  if (!dec) return null; // a bare "12" is more likely a table number or a quantity than a price
  return Number(dec[1].replace(/[.,]/g, "") + "." + dec[2]);
}

export function parseReceipt(text: string, digits = 2): Scanned {
  const items: Scanned["items"] = [];
  let tax = 0, tip = 0, total = 0, discount = 0;
  const show = (n: number) => n.toFixed(digits);
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(TAIL);
    if (!m) continue;
    const g = m.groups!;
    const amount = parseAmount(g.num, digits, !!g.cur1 || IS_CUR.test(g.cur2 ?? ""));
    if (amount === null || !(amount > 0)) continue;
    const name = line.slice(0, m.index).replace(new RegExp(String.raw`(\s|[.:*_%-]|${CUR})+$`, "iu"), "").replace(/^[\s.:*_-]+/, "");
    const isTotal = TOTAL.test(line) && !/sub\s?-?total/i.test(line);
    const minus = g.neg || (g.neg2 && !/[.,]$/.test(g.num)); // "25.000,-" means no cents, not money off
    if (minus || (DISCOUNT.test(line) && !/after|net/i.test(line))) {
      discount = isTotal ? Math.max(discount, amount) : discount + amount; // a "total savings" line repeats the ones above it
      continue;
    }
    if (isTotal) {
      if (!TAX.test(line) || /incl|with/i.test(line)) total = amount; // "Total GST 1.60" is not the bill's total, "Total with GST" is
      continue;
    }
    if (SKIP.test(line) || CASH_LINE.test(line)) continue;
    if (TIP.test(line)) { tip += amount; continue; }
    if (TAX.test(line)) { if (!/incl/i.test(line)) tax += amount; continue; } // tax already inside the prices isn't added again
    if (name.length < 2 || !/\p{L}/u.test(name)) continue;
    items.push({ name: name.slice(0, 60), amount: show(amount) });
  }
  return { items, tax: tax ? show(tax) : "", tip: tip ? show(tip) : "", total: total ? show(total) : "", ...(discount ? { discount: show(discount) } : {}) };
}

// Says whether the scan adds up to the receipt's own total, so a missed or misread line gets noticed.
export function checkTotal(s: Scanned): string {
  const off = s.discount ? `There's a discount of ${s.discount}, so take it off the item prices. ` : "";
  if (!s.total) return off.trim();
  const sum = s.items.reduce((a, i) => a + Number(i.amount), 0) + Number(s.tax || 0) + Number(s.tip || 0) - Number(s.discount || 0);
  const diff = Math.abs(sum - Number(s.total));
  return off + (diff < 0.005 ? `Everything adds up to the receipt total (${s.total}).` : `The receipt total is ${s.total} but these add up to ${sum.toFixed(s.total.includes(".") ? s.total.split(".")[1].length : 0)}. A line may be missing or misread: check each one.`);
}
