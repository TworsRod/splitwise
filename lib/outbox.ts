// Expenses added while offline wait here (in the phone's storage) and are sent when the connection is back.
// Each one carries its own ref, and save_expense_v3 returns the existing expense for a ref it has seen,
// so a flush that gets cut off half-way can safely run again without creating duplicates.
import type { ExpenseRow } from "./types.ts";

// op is "settle" for a payment marked offline (args are record_settlement's), "delete" for a queued delete (args.p_id is the expense, args.p_description is for messages); anything else is a save (new or an edit when args.p_id is set).
// `error` is set when the server refused it: it then stays on the phone, out of the totals, until it is retried, edited or discarded.
export type Pending = { ref: string; tripId: string; queuedAt: string; args: Record<string, unknown>; op?: "delete" | "settle"; error?: string };
type Store = Pick<Storage, "getItem" | "setItem"> & Partial<Pick<Storage, "length" | "key" | "removeItem">>;
const key = (tripId: string) => `outbox:${tripId}`;

export function loadOutbox(store: Store, tripId: string): Pending[] {
  try { return JSON.parse(store.getItem(key(tripId)) ?? "[]"); } catch { return []; }
}
function save(store: Store, tripId: string, list: Pending[]) { store.setItem(key(tripId), JSON.stringify(list)); }

// false when the phone won't store it (storage full or blocked): the caller has to save it another way, or say it didn't.
export function addToOutbox(store: Store, p: Pending): boolean {
  const list = [...loadOutbox(store, p.tripId), p];
  try { save(store, p.tripId, list); return true; } catch { /* full */ }
  try {
    // the saved copies of trips can be fetched again, an unsent expense can't, so they make room
    for (const k of Array.from({ length: store.length ?? 0 }, (_, i) => store.key!(i)!)) if (k.startsWith("snap:")) store.removeItem!(k);
    save(store, p.tripId, list);
    return true;
  } catch { return false; }
}
export function removeFromOutbox(store: Store, tripId: string, ref: string) {
  save(store, tripId, loadOutbox(store, tripId).filter((p) => p.ref !== ref));
}
/** Marks an item as refused (with why), or clears the mark so the next send tries it again. */
export function setOutboxError(store: Store, tripId: string, ref: string, error: string | undefined) {
  save(store, tripId, loadOutbox(store, tripId).map((p) => (p.ref === ref ? { ...p, error } : p)));
}

export function isNetworkError(message: string | undefined) {
  return !!message && /failed to fetch|network|load failed|fetch failed|offline/i.test(message);
}

// "TypeError: Failed to fetch" means nothing to a person: say what happened instead
export const plain = (message: string) => (isNetworkError(message) ? "No connection. Try again when you're back online." : message);

type Flushed = { sent: number; rejected: string[]; offline: boolean; needsSignIn?: boolean };
type Send = (p: Pending) => Promise<{ error: { message: string } | null; status?: number }>;
const flushing = new Map<string, Promise<Flushed>>();

// Sends the queue in order. Stops when the server can't be reached or is in trouble (keep the rest for later);
// an item the server rejects for another reason is set aside with the reason (a refused delete is dropped and reported), so it can't block the queue.
// One send at a time per trip: two refreshes at once would otherwise send the same waiting item twice.
export function flushOutbox(store: Store, tripId: string, send: Send): Promise<Flushed> {
  let run = flushing.get(tripId);
  if (!run) { run = flush(store, tripId, send).finally(() => flushing.delete(tripId)); flushing.set(tripId, run); }
  return run;
}

async function flush(store: Store, tripId: string, send: Send): Promise<Flushed> {
  let sent = 0; const rejected: string[] = [];
  const tried = new Set<string>();
  // re-read every time: something may have been added or discarded while the last one was sending
  for (let p; (p = loadOutbox(store, tripId).find((x) => !tried.has(x.ref) && !x.error)); ) {
    tried.add(p.ref);
    let res;
    try { res = await send(p); } catch { return { sent, rejected, offline: true }; }
    const status = res.status ?? 400;
    if (res.error && (isNetworkError(res.error.message) || [0, 401, 408, 429].includes(status) || status >= 500)) return { sent, rejected, offline: true };
    // not signed in with an email: keep everything, nothing is lost
    if (res.error && /sign in with your email/i.test(res.error.message)) return { sent, rejected, offline: false, needsSignIn: true };
    // a duplicate of our own ref means it was already saved
    const refused = res.error && !/duplicate key.*client_ref/i.test(res.error.message) ? res.error.message : null;
    // what was typed is worth keeping; a refused delete has nothing to fix
    if (refused && p.op !== "delete") setOutboxError(store, tripId, p.ref, refused);
    else removeFromOutbox(store, tripId, p.ref);
    if (refused && p.op === "delete") rejected.push(`${String(p.args.p_description)}: ${refused}`);
    if (!refused) sent++;
  }
  return { sent, rejected, offline: false };
}

// Expenses a queued edit or delete is about to replace: hide them now so the list and balances already show the change.
export const hiddenByQueue = (list: Pending[]) => new Set(list.map((p) => p.args.p_id).filter((x): x is string => typeof x === "string"));

// How a waiting expense looks in the list and in the balances until it is really saved.
export function pendingToExpense(p: Pending): ExpenseRow {
  const a = p.args as Record<string, never>;
  const shares = a.p_shares as Record<string, number>;
  return {
    id: `pending:${p.ref}`, description: a.p_description, paid_by: a.p_paid_by, amount_cents: a.p_amount_cents,
    currency: a.p_currency, rate: a.p_rate, amount_trip_cents: a.p_amount_trip_cents, split_mode: a.p_mode,
    spent_on: a.p_date, created_at: p.queuedAt, category: a.p_category, note: a.p_note, items: a.p_items,
    root_id: null, recurring_id: null, created_by: "", deleted_at: null, receipt_path: null, receipt_paths: null, tags: (a.p_tags as string[] | undefined) ?? [],
    expense_shares: Object.entries(shares).map(([member_id, cents]) => ({ member_id, cents })),
    expense_payers: a.p_payers ? Object.entries(a.p_payers as Record<string, number>).map(([member_id, cents]) => ({ member_id, cents })) : undefined,
  };
}
