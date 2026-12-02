// All money is whole cents (integers). Nothing here touches floating point money,
// so totals always tie exactly.

/** Split `total` cents in proportion to `weights`; leftover cents go to the first people. */
export function splitByWeights(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!Number.isInteger(total) || total < 0) throw new Error("total must be whole cents");
  if (weights.length === 0 || sum <= 0 || weights.some((w) => w < 0)) throw new Error("invalid weights");
  const base = weights.map((w) => Math.floor((total * w) / sum));
  let left = total - base.reduce((a, b) => a + b, 0);
  for (let i = 0; left > 0; i = (i + 1) % base.length) {
    if (weights[i] > 0) { base[i]++; left--; }
  }
  return base;
}

export const splitEqual = (total: number, people: number) => splitByWeights(total, Array(people).fill(1));

/** Money moves in a trip's currency; convert with a rate and round once. */
export const convert = (cents: number, rate: number) => Math.round(cents * rate);

export type Expense = { paidBy: string; shares: Record<string, number> }; // shares in trip-currency cents
export type Settlement = { from: string; to: string; cents: number };

/** Positive = is owed money, negative = owes money. Always sums to 0. */
export function balances(members: string[], expenses: Expense[], settlements: Settlement[] = []) {
  const bal: Record<string, number> = Object.fromEntries(members.map((m) => [m, 0]));
  for (const e of expenses) {
    for (const [m, c] of Object.entries(e.shares)) {
      bal[m] -= c;
      bal[e.paidBy] += c;
    }
  }
  for (const s of settlements) {
    bal[s.from] += s.cents;
    bal[s.to] -= s.cents;
  }
  return bal;
}

/** Few payments to clear everyone: repeatedly match the biggest debtor with the biggest creditor. */
export function settleUp(bal: Record<string, number>): Settlement[] {
  const b = { ...bal };
  const out: Settlement[] = [];
  for (;;) {
    const ids = Object.keys(b);
    const debtor = ids.reduce((a, c) => (b[c] < b[a] ? c : a), ids[0]);
    const creditor = ids.reduce((a, c) => (b[c] > b[a] ? c : a), ids[0]);
    const cents = Math.min(-b[debtor], b[creditor]);
    if (!(cents > 0)) return out;
    out.push({ from: debtor, to: creditor, cents });
    b[debtor] += cents;
    b[creditor] -= cents;
  }
}

export type Item = { cents: number; people: string[] };

/** Itemised bill: each item is split equally among the people who had it. Returns each person's item subtotal. */
export function itemSubtotals(items: Item[], members: string[]): Record<string, number> {
  const sub: Record<string, number> = Object.fromEntries(members.map((m) => [m, 0]));
  for (const it of items) {
    const parts = splitEqual(it.cents, it.people.length);
    it.people.forEach((p, i) => (sub[p] += parts[i]));
  }
  return sub;
}
