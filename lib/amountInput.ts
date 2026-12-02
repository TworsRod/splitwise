// Typing amounts: live thousands commas, and an extra zeros key for currencies with big numbers.

/** "1234567.5" → "1,234,567.5" (what you see while typing). */
export function groupDigits(raw: string): string {
  const [i, ...rest] = raw.split(".");
  return [i.replace(/\B(?=(\d{3})+(?!\d))/g, ","), ...rest].join(".");
}

/** What was typed or pasted → a clean number string: digits and at most one dot. */
export function cleanTyped(s: string): string {
  const t = s.replace(/[^\d.]/g, "");
  const dot = t.indexOf(".");
  return dot < 0 ? t : t.slice(0, dot + 1) + t.slice(dot + 1).replace(/\./g, "");
}

/** The extra key: "000" for currencies worth very little (VND, IDR), "00" for other whole-number ones (JPY, THB); none where cents exist. */
export function zerosKey(decimals: number, rateToHome: number): "000" | "00" | null {
  if (decimals > 0) return null;
  return rateToHome > 0 && rateToHome < 0.002 ? "000" : "00";
}

/** Press a zeros key: nothing on an empty amount (no leading zeros), otherwise append. */
export function addZeros(amount: string, zeros: string, max = 12): string {
  if (amount === "" || amount === "0" || amount.replace(".", "").length + zeros.length > max) return amount;
  return amount + zeros;
}
