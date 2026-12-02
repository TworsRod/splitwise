// What changed between two saved versions of the same expense, in plain words for the History list.
import { digits } from "./format.ts";

type V = {
  description: string; amount_cents: number; currency: string; paid_by: string; spent_on: string; category: string; note: string | null; split_mode: string;
  expense_shares: { member_id: string; cents: number }[];
};

const money = (c: number, cur: string) => (c / 10 ** digits(cur)).toFixed(digits(cur)) + " " + cur;

export function changes(prev: V, next: V, name: (id: string) => string): string[] {
  const out: string[] = [];
  if (prev.description !== next.description) out.push(`Title: ${prev.description} → ${next.description}`);
  if (prev.amount_cents !== next.amount_cents || prev.currency !== next.currency) out.push(`Amount: ${money(prev.amount_cents, prev.currency)} → ${money(next.amount_cents, next.currency)}`);
  if (prev.paid_by !== next.paid_by) out.push(`Paid by: ${name(prev.paid_by)} → ${name(next.paid_by)}`);
  if (prev.spent_on !== next.spent_on) out.push(`Date: ${prev.spent_on} → ${next.spent_on}`);
  if (prev.category !== next.category) out.push(`Category: ${prev.category} → ${next.category}`);
  if ((prev.note ?? "") !== (next.note ?? "")) out.push(next.note ? "Note changed" : "Note removed");
  const sig = (v: V) => v.expense_shares.map((s) => `${s.member_id}:${s.cents}`).sort().join(",");
  if (sig(prev) !== sig(next) || prev.split_mode !== next.split_mode) {
    const a = new Set(prev.expense_shares.map((s) => s.member_id)), b = new Set(next.expense_shares.map((s) => s.member_id));
    const added = [...b].filter((x) => !a.has(x)).map(name), removed = [...a].filter((x) => !b.has(x)).map(name);
    out.push(added.length || removed.length ? `Split: ${[added.length && `added ${added.join(", ")}`, removed.length && `removed ${removed.join(", ")}`].filter(Boolean).join("; ")}` : "Split amounts changed");
  }
  return out;
}
