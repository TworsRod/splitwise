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

/**
 * What to put back in the split boxes when an exact, percent or shares split is edited (only the cents are saved).
 * `cents` are the saved shares, `amountMinor` and `digits` the expense's own total and decimals.
 */
export function splitToWeights(mode: "exact" | "percent" | "shares", cents: number[], amountMinor: number, digits: number): number[] {
  const total = cents.reduce((a, b) => a + b, 0);
  if (total <= 0) return cents.map(() => 0);
  if (mode === "exact") return splitByWeights(amountMinor, cents).map((c) => c / 10 ** digits);
  if (mode === "percent") return splitByWeights(10000, cents).map((p) => p / 100);
  const min = Math.min(...cents.filter((c) => c > 0));
  for (let k = 1; k <= 20; k++) { // shares: the smallest numbers that give the same shares back
    const w = cents.map((c) => Math.round((c / min) * k));
    if (splitByWeights(total, w).every((x, i) => x === cents[i])) return w;
  }
  return cents;
}

/** Money moves in a trip's currency; convert with a rate and round once. */
export const convert = (cents: number, rate: number) => Math.round(cents * rate);

// shares in trip-currency cents. `payers` (who put in how much) is only set when several people paid; it overrides paidBy.
export type Expense = { paidBy: string; shares: Record<string, number>; payers?: Record<string, number> };
export type Settlement = { from: string; to: string; cents: number };

/** Positive = is owed money, negative = owes money. Always sums to 0. */
export function balances(members: string[], expenses: Expense[], settlements: Settlement[] = []) {
  const bal: Record<string, number> = Object.fromEntries(members.map((m) => [m, 0]));
  // someone the member list hasn't caught up with yet still counts, so balances keep adding up to 0
  const add = (m: string, c: number) => { bal[m] = (bal[m] ?? 0) + c; };
  for (const e of expenses) {
    for (const [m, c] of Object.entries(e.shares)) add(m, -c);
    for (const [m, c] of Object.entries(e.payers ?? { [e.paidBy]: Object.values(e.shares).reduce((a, b) => a + b, 0) })) add(m, c);
  }
  for (const s of settlements) {
    add(s.from, s.cents);
    add(s.to, -s.cents);
  }
  return bal;
}

/** What makes up one person's balance: each expense and payment that moves it, with the signed amount. Adds up to balances()[m]. */
export function breakdown<E extends Expense, S extends Settlement>(m: string, expenses: E[], settlements: S[] = []) {
  const out: ({ cents: number; expense: E; paid: number; share: number; payment?: undefined } | { cents: number; payment: S; expense?: undefined })[] = [];
  for (const e of expenses) {
    const paid = e.payers ? e.payers[m] ?? 0 : e.paidBy === m ? Object.values(e.shares).reduce((a, b) => a + b, 0) : 0;
    const share = e.shares[m] ?? 0;
    if (paid || share) out.push({ expense: e, paid, share, cents: paid - share });
  }
  for (const s of settlements) if (s.from === m || s.to === m) out.push({ payment: s, cents: s.from === m ? s.cents : -s.cents });
  return out;
}

/** Quick fallback: match the biggest debtor with the biggest creditor. Not always the fewest payments. */
export function settleUpGreedy(bal: Record<string, number>): Settlement[] {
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

/**
 * The fewest payments that clear everyone. A group of k people whose balances add to zero among
 * themselves can settle in k-1 payments, so the fewest payments means splitting everyone into as
 * many such independent groups as possible. We find that split exactly (bitmask search), which is
 * fast for the group sizes of a holiday (up to 16 people with a non-zero balance); bigger groups
 * fall back to the quick greedy method.
 */
export function settleUp(bal: Record<string, number>): Settlement[] {
  const ids = Object.keys(bal).filter((id) => bal[id] !== 0);
  const n = ids.length;
  if (n === 0) return [];
  if (n > 16) return settleUpGreedy(bal);

  const full = (1 << n) - 1;
  const sum = new Array<number>(full + 1).fill(0); // sum[mask] = total balance of the people in mask
  for (let m = 1; m <= full; m++) {
    const low = 31 - Math.clz32(m & -m);
    sum[m] = sum[m & (m - 1)] + bal[ids[low]];
  }
  if (sum[full] !== 0) return settleUpGreedy(bal); // bad data: the exact search below would never finish
  // best[m] = most zero-sum groups the people in m can be split into (-1 = impossible, i.e. m doesn't sum to 0)
  const best = new Array<number>(full + 1).fill(-1);
  const pick = new Array<number>(full + 1).fill(0); // the group containing m's lowest person, in the best split
  best[0] = 0;
  for (let m = 1; m <= full; m++) {
    if (sum[m] !== 0) continue;
    const lowBit = m & -m;
    const rest = m ^ lowBit;
    // choose the group that contains the lowest person: lowBit plus any subset of the rest
    for (let sub = rest; ; sub = (sub - 1) & rest) {
      const group = sub | lowBit;
      if (sum[group] === 0 && best[m ^ group] >= 0 && best[m ^ group] + 1 > best[m]) {
        best[m] = best[m ^ group] + 1;
        pick[m] = group;
      }
      if (sub === 0) break;
    }
  }

  const out: Settlement[] = [];
  for (let m = full; m > 0; m ^= pick[m]) {
    const group = pick[m];
    const part: Record<string, number> = {};
    ids.forEach((id, i) => { if (group & (1 << i)) part[id] = bal[id]; });
    out.push(...settleUpGreedy(part)); // within a group greedy always needs exactly (size - 1) payments
  }
  return out;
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

/**
 * "Who owes whom" without any shortcuts: for each pair of people, what they owe each other from the
 * expenses they actually shared, minus payments already made. Nobody is asked to pay someone they never dealt with.
 */
export function directDebts(expenses: Expense[], settlements: Settlement[] = []): Settlement[] {
  const owes: Record<string, Record<string, number>> = {}; // owes[a][b] = what a owes b
  const add = (a: string, b: string, c: number) => { if (a !== b && c) { (owes[a] ??= {})[b] = (owes[a][b] ?? 0) + c; } };
  for (const e of expenses) {
    const payers = Object.entries(e.payers ?? { [e.paidBy]: 1 }).filter(([, c]) => c > 0);
    const paid = payers.reduce((a, [, c]) => a + c, 0);
    // a share is covered by the payers in proportion to what each put in. The odd cents go to whoever is still
    // short, so every payer gets back exactly what they paid and settling leaves nothing over.
    const short = payers.map(([, c]) => c);
    const split = Object.entries(e.shares).map(([m, c]) => {
      const parts = payers.length === 1 ? [c] : payers.map(([, w]) => Math.floor((c * w) / paid));
      parts.forEach((x, i) => (short[i] -= x));
      return { m, c, parts };
    });
    for (const { m, c, parts } of split) {
      for (let left = c - parts.reduce((a, b) => a + b, 0); left > 0; left--) {
        const i = short.indexOf(Math.max(...short));
        parts[i]++;
        short[i]--;
      }
      payers.forEach(([p], i) => add(m, p, parts[i]));
    }
  }
  for (const s of settlements) add(s.to, s.from, s.cents); // paying someone reduces what you owe them (as a negative debt the other way)
  const out: Settlement[] = [];
  const seen = new Set<string>();
  for (const a of Object.keys(owes)) for (const b of Object.keys(owes[a])) {
    const key = [a, b].sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    const net = (owes[a][b] ?? 0) - (owes[b]?.[a] ?? 0);
    if (net > 0) out.push({ from: a, to: b, cents: net }); else if (net < 0) out.push({ from: b, to: a, cents: -net });
  }
  return out.sort((x, y) => y.cents - x.cents);
}
