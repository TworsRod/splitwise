// What changed between two saved versions of the same expense, in plain words for the History list.
import { digits } from "./format.ts";

type Cents = { member_id: string; cents: number }[];
type V = {
  description: string; amount_cents: number; currency: string; paid_by: string; spent_on: string; category: string; note: string | null; split_mode: string;
  rate?: number; expense_shares: Cents; expense_payers?: Cents; tags?: string[] | null; receipt_path?: string | null; receipt_paths?: string[] | null;
};

const money = (c: number, cur: string) => (c / 10 ** digits(cur)).toFixed(digits(cur)) + " " + cur;

export function changes(prev: V, next: V, name: (id: string) => string): string[] {
  const out: string[] = [];
  if (prev.description !== next.description) out.push(`Title: ${prev.description} → ${next.description}`);
  if (prev.amount_cents !== next.amount_cents || prev.currency !== next.currency) out.push(`Amount: ${money(prev.amount_cents, prev.currency)} → ${money(next.amount_cents, next.currency)}`);
  const rate = (v: V) => Number(v.rate ?? 1);
  if (prev.currency === next.currency && rate(prev) !== rate(next)) out.push(`Exchange rate: ${rate(prev)} → ${rate(next)}`);
  const payers = (v: V) => (v.expense_payers && v.expense_payers.length > 1 ? v.expense_payers.map((p) => p.member_id) : [v.paid_by]).sort();
  const sigOf = (c?: Cents) => (c ?? []).map((s) => `${s.member_id}:${s.cents}`).sort().join(",");
  if (payers(prev).join() !== payers(next).join()) out.push(`Paid by: ${payers(prev).map(name).join(" & ")} → ${payers(next).map(name).join(" & ")}`);
  else if (payers(next).length > 1 && prev.amount_cents === next.amount_cents && rate(prev) === rate(next) && sigOf(prev.expense_payers) !== sigOf(next.expense_payers)) out.push("Amounts paid changed");
  if (prev.spent_on !== next.spent_on) out.push(`Date: ${prev.spent_on} → ${next.spent_on}`);
  if (prev.category !== next.category) out.push(`Category: ${prev.category} → ${next.category}`);
  if ((prev.note ?? "") !== (next.note ?? "")) out.push(next.note ? "Note changed" : "Note removed");
  const a = new Set(prev.expense_shares.map((s) => s.member_id)), b = new Set(next.expense_shares.map((s) => s.member_id));
  const added = [...b].filter((x) => !a.has(x)).map(name), removed = [...a].filter((x) => !b.has(x)).map(name);
  if (added.length || removed.length) out.push(`Split: ${[added.length && `added ${added.join(", ")}`, removed.length && `removed ${removed.join(", ")}`].filter(Boolean).join("; ")}`);
  else {
    // compare each person's fraction, so a new total or rate alone doesn't read as a new split (allowing a cent of rounding)
    const total = (v: V) => v.expense_shares.reduce((n, s) => n + s.cents, 0) || 1;
    const ta = total(prev), tb = total(next), was = new Map(prev.expense_shares.map((s) => [s.member_id, s.cents / ta]));
    if (prev.split_mode !== next.split_mode || next.expense_shares.some((s) => Math.abs(s.cents / tb - was.get(s.member_id)!) > 1 / ta + 1 / tb)) out.push("Split amounts changed");
  }
  const tags = (v: V) => [...(v.tags ?? [])].sort().join();
  if (tags(prev) !== tags(next)) out.push("Tags changed");
  const photos = (v: V) => (v.receipt_paths?.length ? [...v.receipt_paths] : v.receipt_path ? [v.receipt_path] : []).sort().join();
  if (photos(prev) !== photos(next)) out.push("Receipt photos changed");
  return out;
}
