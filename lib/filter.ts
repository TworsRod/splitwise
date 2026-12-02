import { toMinor } from "./format.ts";

export type Filters = { q: string; cat: string; tag: string; who: string; from: string; to: string; min: string; max: string; mine: boolean; sort: "new" | "old" | "big" };
export const noFilters: Filters = { q: "", cat: "", tag: "", who: "", from: "", to: "", min: "", max: "", mine: false, sort: "new" };

// how many of the narrowing filters are on (sorting doesn't hide anything, so it isn't counted)
export const activeCount = (f: Filters) => [f.q.trim(), f.cat, f.tag, f.who, f.from, f.to, f.min, f.max, f.mine].filter(Boolean).length;

type Row = { description: string; note: string | null; category: string; paid_by: string; currency: string; spent_on: string; amount_trip_cents: number; expense_shares: { member_id: string }[]; expense_payers?: { member_id: string }[]; tags?: string[] | null };

export function filterExpenses<T extends Row>(rows: T[], f: Filters, ctx: { meId: string; cur: string; name: (id: string) => string }): T[] {
  const s = f.q.trim().toLowerCase();
  const min = f.min ? toMinor(f.min, ctx.cur) : null, max = f.max ? toMinor(f.max, ctx.cur) : null;
  const out = rows.filter((e) =>
    (!f.cat || e.category === f.cat) &&
    (!f.tag || (e.tags ?? []).includes(f.tag)) &&
    (!f.who || e.paid_by === f.who || e.expense_payers?.some((x) => x.member_id === f.who) || e.expense_shares.some((x) => x.member_id === f.who)) &&
    (!f.mine || e.paid_by === ctx.meId || !!e.expense_payers?.some((x) => x.member_id === ctx.meId)) &&
    (!f.from || e.spent_on >= f.from) && (!f.to || e.spent_on <= f.to) &&
    (min === null || e.amount_trip_cents >= min) && (max === null || e.amount_trip_cents <= max) &&
    (!s || `${e.description} ${e.note ?? ""} ${(e.tags ?? []).join(" ")} ${ctx.name(e.paid_by)} ${e.currency}`.toLowerCase().includes(s)));
  if (f.sort === "big") return [...out].sort((a, b) => b.amount_trip_cents - a.amount_trip_cents);
  if (f.sort === "old") return [...out].sort((a, b) => a.spent_on.localeCompare(b.spent_on));
  return out;
}
