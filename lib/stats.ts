import { payersOf } from "./expenseView.ts";
type E = {
  paid_by: string; amount_trip_cents: number; category: string; spent_on: string;
  expense_shares: { member_id: string; cents: number }[]; expense_payers?: { member_id: string; cents: number }[];
};

/** Trip totals in the trip's currency: overall, by category, by day, and per person (paid vs own share). */
export function stats(expenses: E[]) {
  const total = expenses.reduce((a, e) => a + e.amount_trip_cents, 0);
  const byCategory: Record<string, number> = {};
  const byDay: Record<string, number> = {};
  const paid: Record<string, number> = {};
  const share: Record<string, number> = {};
  for (const e of expenses) {
    byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount_trip_cents;
    byDay[e.spent_on] = (byDay[e.spent_on] ?? 0) + e.amount_trip_cents;
    for (const [m, c] of Object.entries(payersOf(e))) paid[m] = (paid[m] ?? 0) + c;
    for (const s of e.expense_shares) share[s.member_id] = (share[s.member_id] ?? 0) + s.cents;
  }
  return { total, byCategory, byDay, paid, share };
}
