// The Activity list: who added, edited, removed, paid and commented, newest first.
export type Ev = { at: string; text: string; mine: boolean; open?: string }; // open: the live expense to show when tapped
type Exp = { id: string; root_id: string | null; created_at: string; created_by: string; deleted_at: string | null; deleted_by?: string | null; description: string; amount_trip_cents?: number };
type Pay = { from_member: string; to_member: string; cents: number; created_at: string; undone_at?: string | null; client_ref?: string | null };
type Com = { root_id?: string; member_id: string; body: string; created_at: string; removed_at?: string | null };

type Store = Pick<Storage, "getItem" | "setItem">;
// ids of payments this phone recorded and expenses it removed, so they aren't reported back as someone else's changes
export function myRefs(store: Store, tripId: string): string[] {
  try { return JSON.parse(store.getItem(`mine:${tripId}`) ?? "[]"); } catch { return []; }
}
export function rememberMine(store: Store, tripId: string, ref: string) {
  try { store.setItem(`mine:${tripId}`, JSON.stringify([...myRefs(store, tripId), ref].slice(-50))); } catch { /* optional */ }
}

export function buildEvents(o: {
  expenses: Exp[]; settlements: Pay[]; comments: Com[]; meId: string; myUid: string; myRefs?: string[]; // what rememberMine saved on this phone
  byUid: (uid: string) => string; byMember: (id: string) => string; money: (cents: number) => string;
}): Ev[] {
  const families = new Map<string, Exp[]>(); // versions of each expense, oldest first
  for (const y of [...o.expenses].sort((a, b) => a.created_at.localeCompare(b.created_at))) { const k = y.root_id ?? y.id; families.set(k, [...(families.get(k) ?? []), y]); }
  const live = new Set(o.expenses.filter((x) => !x.deleted_at).map((x) => x.root_id ?? x.id));
  const target = (k?: string) => (k && live.has(k) ? { open: k } : {});
  const amount = (x?: Exp) => (x?.amount_trip_cents === undefined ? "" : ` (${o.money(x.amount_trip_cents)})`);
  return [
    ...o.expenses.flatMap((x): Ev[] => [
      // only the first version was "added" (the others carry its id as root_id, and it may not be loaded); later ones show as edits below
      ...(!x.root_id ? [{ at: x.created_at, text: `${o.byUid(x.created_by)} added "${x.description}"${amount(x)}`, mine: x.created_by === o.myUid, ...target(x.id) }] : []),
      ...(x.deleted_at ? [(() => {
        // an edit leaves the old version deleted and a newer one in the same family; with no newer one it was deleted
        const next = (families.get(x.root_id ?? x.id) ?? []).find((y) => y.id !== x.id && y.created_at >= x.created_at);
        if (next) return { at: x.deleted_at, text: `${o.byUid(next.created_by)} edited "${x.description}"${amount(next)}`, mine: next.created_by === o.myUid, ...target(x.root_id ?? x.id) };
        // who removed it is recorded since 0030; older removals have no name
        return { at: x.deleted_at, text: x.deleted_by ? `${o.byUid(x.deleted_by)} removed "${x.description}"` : `"${x.description}" was removed`, mine: x.deleted_by === o.myUid || !!o.myRefs?.includes(x.id) };
      })()] : []),
    ]),
    ...o.settlements.flatMap((s): Ev[] => {
      const mine = s.from_member === o.meId || !!s.client_ref && !!o.myRefs?.includes(s.client_ref);
      const what = `${o.byMember(s.from_member)} paid ${o.byMember(s.to_member)} ${o.money(s.cents)}`;
      return [{ at: s.created_at, text: what, mine }, ...(s.undone_at ? [{ at: s.undone_at, text: `Undone: ${what}`, mine }] : [])];
    }),
    ...o.comments.filter((c) => !c.removed_at).map((c): Ev => ({ at: c.created_at, text: `${o.byMember(c.member_id)} commented: "${c.body}"`, mine: c.member_id === o.meId, ...target(c.root_id) })),
  ].sort((a, b) => b.at.localeCompare(a.at));
}
