// Turns a backup file (from "Download everything" or the daily Drive backup) back into a new trip, using only the calls the app already makes.
// Restored people become "not joined yet" names; everyone opens the new invite link and picks theirs. Comments and old versions are not restored.
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Backup = { trips?: Row[]; members?: Row[]; expenses?: Row[]; settlements?: Row[] };

export type Plan = {
  name: string; currency: string; local: string | null;
  budget: number | null; start: string | null; end: string | null; emoji: string | null; hue: number | null; categories: unknown[];
  people: { id: string; name: string }[];
  expenses: Record<string, unknown>[]; // arguments for save_expense_v4, still using the old member ids
  settlements: { from: string; to: string; cents: number }[];
};

export const tripsIn = (b: Backup) => (b.trips ?? []).map((t) => ({ id: t.id as string, name: t.name as string, count: (b.expenses ?? []).filter((e) => e.trip_id === t.id && !e.deleted_at).length }));

export function planRestore(b: Backup, tripId: string): Plan | null {
  const t = (b.trips ?? []).find((x) => x.id === tripId);
  if (!t) return null;
  const live = (b.expenses ?? []).filter((e) => e.trip_id === tripId && !e.deleted_at);
  const pays = (settle: Row[]) => settle.filter((s) => s.trip_id === tripId && !s.undone_at);
  const settlements = pays(b.settlements ?? []).map((s) => ({ from: s.from_member as string, to: s.to_member as string, cents: Number(s.cents) }));
  const used = new Set<string>();
  const expenses = live.map((e) => {
    const shares = Object.fromEntries((e.expense_shares ?? []).map((s: Row) => [s.member_id, Number(s.cents)]));
    const payers = (e.expense_payers ?? []).length > 1 ? Object.fromEntries(e.expense_payers.map((p: Row) => [p.member_id, Number(p.cents)])) : null;
    for (const id of [e.paid_by, ...Object.keys(shares), ...Object.keys(payers ?? {})]) used.add(id);
    return {
      p_description: e.description, p_paid_by: e.paid_by, p_amount_cents: Number(e.amount_cents), p_currency: e.currency, p_rate: Number(e.rate),
      p_amount_trip_cents: Number(e.amount_trip_cents), p_mode: e.split_mode, p_date: e.spent_on, p_shares: shares, p_category: e.category,
      p_note: e.note ?? "", p_items: e.items ?? null, p_tags: e.tags ?? [], p_payers: payers,
    };
  });
  for (const s of settlements) { used.add(s.from); used.add(s.to); }
  const people = (b.members ?? []).filter((m) => m.trip_id === tripId && (!m.removed_at || used.has(m.id))).map((m) => ({ id: m.id as string, name: m.name as string }));
  return {
    name: t.name, currency: t.currency, local: t.local_currency ?? null, budget: t.budget_cents ? Number(t.budget_cents) : null,
    start: t.start_on ?? null, end: t.end_on ?? null, emoji: t.emoji ?? null, hue: t.hue ?? null,
    categories: Array.isArray(t.custom_categories) ? t.custom_categories : [], people, expenses, settlements,
  };
}

/** Swaps old member ids for the new ones in one expense's arguments (paid by, shares, payers and who had each item). */
export function remapArgs(a: Record<string, unknown>, ids: Record<string, string>): Record<string, unknown> {
  const map = (o: unknown) => (o ? Object.fromEntries(Object.entries(o as Record<string, number>).map(([k, v]) => [ids[k] ?? k, v])) : o);
  const items = a.p_items as { items?: { people: string[] }[] } | null;
  return {
    ...a, p_paid_by: ids[a.p_paid_by as string] ?? a.p_paid_by, p_shares: map(a.p_shares), p_payers: map(a.p_payers),
    p_items: items?.items ? { ...items, items: items.items.map((i) => ({ ...i, people: i.people.map((p) => ids[p] ?? p) })) } : items,
  };
}
