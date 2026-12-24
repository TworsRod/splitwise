// Small pure helpers behind the expense list, the summary strip and the person list.
type Sh = { member_id: string; cents: number }[];
type Ex = { paid_by: string; amount_trip_cents: number; expense_shares: Sh; expense_payers?: { member_id: string; cents: number }[]; spent_on: string };
type Pay = { from: string; to: string; cents: number };

type Pays = { member_id: string; cents: number }[];
type Payable = { paid_by: string; amount_trip_cents: number; expense_payers?: Pays };

/** Who paid how much (trip-currency cents). One person unless the expense was paid by several. */
export const payersOf = (e: Payable): Record<string, number> =>
  e.expense_payers && e.expense_payers.length > 1 ? Object.fromEntries(e.expense_payers.map((p) => [p.member_id, p.cents])) : { [e.paid_by]: e.amount_trip_cents };

/** The shape the balance maths wants. */
export const toMoney = (e: Payable & { expense_shares: Sh }) =>
  ({ paidBy: e.paid_by, shares: Object.fromEntries(e.expense_shares.map((s) => [s.member_id, s.cents])), payers: payersOf(e) });

/** "Alex paid", or "Alex and Sam paid" when several did. */
export const paidLabel = (e: Payable, name: (id: string) => string) => {
  const ids = Object.keys(payersOf(e));
  return ids.length > 2 ? `${name(ids[0])} and ${ids.length - 1} others` : ids.map(name).join(" and ");
};

/** For exports, where "Alex and 2 others" loses information: every payer, with amounts when several paid. */
export const paidByText = (e: Payable, name: (id: string) => string, money: (cents: number) => string) => {
  const p = Object.entries(payersOf(e));
  return p.length > 1 ? p.map(([id, c]) => `${name(id)} ${money(c)}`).join("; ") : name(p[0][0]);
};

/** What this expense means for me: I lent (paid, others owe me), I borrowed (someone paid for me), or I'm not involved. */
export function myPosition(e: Ex, me: string): { kind: "lent" | "borrowed" | "none"; cents: number } {
  const mine = e.expense_shares.find((s) => s.member_id === me)?.cents ?? 0;
  const net = (payersOf(e)[me] ?? 0) - mine;
  return net > 0 ? { kind: "lent", cents: net } : net < 0 ? { kind: "borrowed", cents: -net } : { kind: "none", cents: 0 };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Newest first, grouped by month of the expense date ("2026-12-02" → "December 2026"). Reads the text, so no time zone surprises. */
export function groupByMonth<T extends { spent_on: string }>(rows: T[]): { key: string; label: string; items: T[] }[] {
  const out: { key: string; label: string; items: T[] }[] = [];
  for (const r of [...rows].sort((a, b) => b.spent_on.localeCompare(a.spent_on))) {
    const key = r.spent_on.slice(0, 7);
    let g = out.find((x) => x.key === key);
    if (!g) { g = { key, label: `${MONTHS[Number(key.slice(5, 7)) - 1] ?? ""} ${key.slice(0, 4)}`, items: [] }; out.push(g); }
    g.items.push(r);
  }
  return out;
}
/** Rows grouped by the day they were spent, with that day's total. newest=false lists the earliest day first. */
export function groupByDay<T extends { spent_on: string; amount_trip_cents: number; id: string }>(rows: T[], newest = true): { key: string; items: T[]; total: number }[] {
  const out: { key: string; items: T[]; total: number }[] = [];
  const sorted = [...rows].sort((a, b) => newest ? b.spent_on.localeCompare(a.spent_on) : a.spent_on.localeCompare(b.spent_on));
  for (const r of sorted) {
    let g = out.find((x) => x.key === r.spent_on);
    if (!g) { g = { key: r.spent_on, items: [], total: 0 }; out.push(g); }
    g.items.push(r);
    if (!r.id.startsWith("pending:")) g.total += r.amount_trip_cents; // a waiting expense isn't counted until it's saved
  }
  return out;
}
export const dayLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
export const dayBlock = (spentOn: string) => ({ month: (MONTHS[Number(spentOn.slice(5, 7)) - 1] ?? "").slice(0, 3), day: String(Number(spentOn.slice(8, 10))) });

/** "You owe", "you are owed" and the net, from the settle-up plan. */
export function summary(plan: Pay[], me: string) {
  const owe = plan.filter((p) => p.from === me).reduce((a, p) => a + p.cents, 0);
  const owed = plan.filter((p) => p.to === me).reduce((a, p) => a + p.cents, 0);
  return { owe, owed, net: owed - owe };
}

/** Between me and one person: they owe me, I owe them, or nothing direct. */
export function between(plan: Pay[], me: string, other: string) {
  const toMe = plan.filter((p) => p.from === other && p.to === me).reduce((a, p) => a + p.cents, 0);
  const fromMe = plan.filter((p) => p.from === me && p.to === other).reduce((a, p) => a + p.cents, 0);
  return toMe - fromMe;
}

/** When everything is square and payments were made, expenses entered up to the last payment count as settled. */
export function settledBefore(planLength: number, expenseCount: number, settlementDates: string[]): string | null {
  if (planLength > 0 || expenseCount === 0 || settlementDates.length === 0) return null;
  return [...settlementDates].sort().at(-1)!;
}

/** Someone else's expense for the same money on the same day: probably one bill logged twice. */
export function sameBill<T extends { amount_cents: number; currency: string; spent_on: string; created_by: string; deleted_at: string | null }>(
  rows: T[], x: { amount_cents: number; currency: string; spent_on: string }, myUid: string,
): T | undefined {
  return rows.find((r) => !r.deleted_at && r.created_by !== myUid && r.amount_cents === x.amount_cents && r.currency === x.currency && r.spent_on === x.spent_on);
}

/** Who should pay next: the lowest balance (owes most); level balances go to whoever has put in least. */
export function nextToPay(ids: string[], bal: Record<string, number>, rows: Payable[]): string {
  const put = (id: string) => rows.reduce((a, e) => a + (payersOf(e)[id] ?? 0), 0);
  return [...ids].sort((a, b) => (bal[a] ?? 0) - (bal[b] ?? 0) || put(a) - put(b))[0];
}
