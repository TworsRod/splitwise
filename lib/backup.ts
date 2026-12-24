import { CATEGORIES, parseCustom } from "./categories.ts";
import { toCsv } from "./csv.ts";
import { paidByText } from "./expenseView.ts";
import { digits } from "./format.ts";

type Row = Record<string, unknown>;
export type Everything = { trips: Row[]; members: Row[]; expenses: Row[]; settlements: Row[]; comments: Row[]; recurring: Row[] };

// One spreadsheet-friendly list of every expense across every trip (live ones only; the JSON keeps history too).
export function expensesCsv(d: Everything): string {
  const trip = new Map(d.trips.map((t) => [t.id as string, t]));
  const who = new Map(d.members.map((m) => [m.id as string, m.name as string]));
  const minor = (c: number, cur: string) => (c / 10 ** digits(cur)).toFixed(digits(cur));
  // the category's name without its emoji, from the built-ins or that trip's own list
  const category = (k: string, custom: unknown) => {
    const l = [...CATEGORIES.map(([key, label]) => ({ k: key as string, l: label as string })), ...parseCustom(custom)].find((c) => c.k === k)?.l ?? "📦 Other";
    return l.slice(l.indexOf(" ") + 1);
  };
  const rows: (string | number)[][] = [["Trip", "Date", "Description", "Category", "Paid by", "Amount", "Currency", "Amount in trip currency", "Trip currency", "Split between", "Note"]];
  for (const e of d.expenses.filter((x) => !x.deleted_at)) {
    const t = trip.get(e.trip_id as string); const tc = (t?.currency as string) ?? "SGD";
    const shares = ((e.expense_shares as { member_id: string; cents: number }[]) ?? []).map((s) => `${who.get(s.member_id) ?? "?"} ${minor(s.cents, tc)}`).join("; ");
    const paid = paidByText(e as never, (id) => who.get(id) ?? "?", (c) => minor(c, tc));
    rows.push([(t?.name as string) ?? "?", e.spent_on as string, e.description as string, category(e.category as string, t?.custom_categories), paid,
      minor(e.amount_cents as number, e.currency as string), e.currency as string, minor(e.amount_trip_cents as number, tc), tc, shares, (e.note as string) ?? ""]);
  }
  return toCsv(rows);
}

// invite codes are left out: a backup file gets shared around, and the code lets anyone into the trip
export const backupJson = (d: Everything) => JSON.stringify({ exported_at: new Date().toISOString(), app: "trip-expenses", ...d, trips: d.trips.map((t) => ({ ...t, invite_code: undefined })) }, null, 2);
