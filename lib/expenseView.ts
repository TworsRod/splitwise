// Small pure helpers behind the expense list, the summary strip and the person list.
type Sh = { member_id: string; cents: number }[];
type Ex = { paid_by: string; amount_trip_cents: number; expense_shares: Sh; spent_on: string };
type Pay = { from: string; to: string; cents: number };

/** What this expense means for me: I lent (paid, others owe me), I borrowed (someone paid for me), or I'm not involved. */
export function myPosition(e: Ex, me: string): { kind: "lent" | "borrowed" | "none"; cents: number } {
  const mine = e.expense_shares.find((s) => s.member_id === me)?.cents ?? 0;
  if (e.paid_by === me) { const lent = e.amount_trip_cents - mine; return lent > 0 ? { kind: "lent", cents: lent } : { kind: "none", cents: 0 }; }
  return mine > 0 ? { kind: "borrowed", cents: mine } : { kind: "none", cents: 0 };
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
