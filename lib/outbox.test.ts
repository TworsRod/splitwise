import test from "node:test";
import assert from "node:assert/strict";
import { addToOutbox, flushOutbox, isNetworkError, plain, loadOutbox, pendingToExpense, setOutboxError, type Pending } from "./outbox.ts";

const fake = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const item = (ref: string): Pending => ({ ref, tripId: "t", queuedAt: "2026-01-01T00:00:00Z",
  args: { p_description: ref, p_paid_by: "a", p_amount_cents: 500, p_currency: "SGD", p_rate: 1, p_amount_trip_cents: 500, p_mode: "equal",
    p_date: "2026-01-01", p_shares: { a: 250, b: 250 }, p_category: "food", p_note: null, p_items: null } });

test("flush sends in order and empties the queue", async () => {
  const s = fake(); addToOutbox(s, item("1")); addToOutbox(s, item("2"));
  const seen: string[] = [];
  const r = await flushOutbox(s, "t", async (p) => { seen.push(p.ref); return { error: null }; });
  assert.deepEqual(seen, ["1", "2"]); assert.equal(r.sent, 2); assert.equal(loadOutbox(s, "t").length, 0);
});
test("a network failure keeps the rest queued", async () => {
  const s = fake(); addToOutbox(s, item("1")); addToOutbox(s, item("2"));
  const r = await flushOutbox(s, "t", async () => { throw new TypeError("Failed to fetch"); });
  assert.equal(r.offline, true); assert.equal(loadOutbox(s, "t").length, 2);
});
test("a refused save is kept with the reason, not sent again until retried; the rest still go", async () => {
  const s = fake(); addToOutbox(s, item("1")); addToOutbox(s, item("2"));
  const send = async (p: Pending) => ({ error: p.ref === "1" ? { message: "not a member" } : null });
  const r = await flushOutbox(s, "t", send);
  assert.equal(r.sent, 1); assert.equal(r.rejected.length, 0);
  assert.deepEqual(loadOutbox(s, "t").map((p) => [p.ref, p.error]), [["1", "not a member"]]);
  assert.equal((await flushOutbox(s, "t", send)).sent, 0); // left alone
  setOutboxError(s, "t", "1", undefined);
  assert.equal((await flushOutbox(s, "t", async () => ({ error: null }))).sent, 1); assert.equal(loadOutbox(s, "t").length, 0);
});
test("a refused delete is dropped and reported", async () => {
  const s = fake(); addToOutbox(s, { ...item("1"), op: "delete" });
  const r = await flushOutbox(s, "t", async () => ({ error: { message: "this trip is locked" } }));
  assert.deepEqual(r.rejected, ["1: this trip is locked"]); assert.equal(loadOutbox(s, "t").length, 0);
});
test("a server that is down or busy keeps the item; an already-saved one counts as sent", async () => {
  const s = fake(); addToOutbox(s, item("1"));
  for (const status of [0, 429, 503]) await flushOutbox(s, "t", async () => ({ error: { message: "Service Unavailable" }, status }));
  assert.equal(loadOutbox(s, "t").length, 1);
  const r = await flushOutbox(s, "t", async () => ({ error: { message: 'duplicate key value violates unique constraint "expenses_client_ref_idx"' }, status: 409 }));
  assert.equal(r.rejected.length, 0); assert.equal(loadOutbox(s, "t").length, 0);
});
test("two flushes at once send each item once, and pick up one added meanwhile", async () => {
  const s = fake(); addToOutbox(s, item("1"));
  const seen: string[] = [];
  const send = async (p: Pending) => { seen.push(p.ref); if (p.ref === "1") addToOutbox(s, item("2")); await new Promise((r) => setTimeout(r, 5)); return { error: null }; };
  await Promise.all([flushOutbox(s, "t", send), flushOutbox(s, "t", send)]);
  assert.deepEqual(seen, ["1", "2"]);
});
test("error detection and pending rows", () => {
  assert.ok(isNetworkError("TypeError: Failed to fetch")); assert.ok(!isNetworkError("Not a member"));
  const e = pendingToExpense(item("9")); assert.equal(e.id, "pending:9"); assert.equal(e.expense_shares.length, 2);
});
test("not signed in keeps the whole queue", async () => {
  const s = fake(); addToOutbox(s, item("1")); addToOutbox(s, item("2"));
  const r = await flushOutbox(s, "t", async () => ({ error: { message: "Sign in with your email to do this" } }));
  assert.equal(r.needsSignIn, true); assert.equal(loadOutbox(s, "t").length, 2);
});
test("a full phone drops saved trip copies to keep an unsent expense, and says so if it still can't", () => {
  const m = new Map([["snap:a", "x".repeat(2000)], ["myName", "Rod"]]);
  const store = { getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; },
    setItem: (k: string, v: string) => { const others = [...m].reduce((n, [key, val]) => n + (key === k ? 0 : val.length), 0); if (others + v.length > JSON.stringify([item("1")]).length + 100) throw new Error("QuotaExceededError"); m.set(k, v); } };
  assert.equal(addToOutbox(store, item("1")), true);
  assert.deepEqual([...m.keys()], ["myName", "outbox:t"]);
  assert.equal(addToOutbox(store, item("2")), false); // nothing left to drop
  assert.equal(loadOutbox(store, "t").length, 1);
});

test("network errors are put in plain words, others are left alone", () => {
  for (const raw of ["TypeError: Failed to fetch", "TypeError: Load failed"]) assert.match(plain(raw), /^No connection/);
  assert.equal(plain("the amount must be more than zero"), "the amount must be more than zero");
});
