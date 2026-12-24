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

const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
/** Whole days from a to b, counting both ends (same day = 1). */
export const daysBetween = (a: string, b: string) => Math.max(1, Math.round((dayMs(b) - dayMs(a)) / 864e5) + 1);

/**
 * How many days the trip has run so far, for "per day" figures. Starts on the trip's start date once it has begun (flights
 * booked weeks earlier don't stretch it), else the first expense, and ends today, the trip's end date or the last expense,
 * whichever fits: a trip with no end date that went quiet stops counting.
 */
export function daysSoFar(dates: string[], start: string | null, end: string | null, today: string): number {
  const earliest = dates.reduce((a, b) => (a < b ? a : b));
  const lastSpend = dates.reduce((a, b) => (a > b ? a : b));
  const from = start && start <= today ? start : earliest;
  const latest = lastSpend > from ? lastSpend : from;
  let to = end ? (today < end ? today : end) : daysBetween(latest, today) <= 3 ? today : latest;
  if (to < latest) to = latest;
  return daysBetween(from, to);
}

/** Days still to go, counting today; 0 when there is no end date or the trip is over. */
export const daysLeft = (end: string | null, today: string) => (end && today <= end ? daysBetween(today, end) : 0);
