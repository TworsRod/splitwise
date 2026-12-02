import test from "node:test";
import assert from "node:assert/strict";
import { addToOutbox, flushOutbox, isNetworkError, loadOutbox, pendingToExpense, type Pending } from "./outbox.ts";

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
test("a server rejection is dropped and reported, the rest still go", async () => {
  const s = fake(); addToOutbox(s, item("1")); addToOutbox(s, item("2"));
  const r = await flushOutbox(s, "t", async (p) => ({ error: p.ref === "1" ? { message: "not a member" } : null }));
  assert.equal(r.sent, 1); assert.equal(r.rejected.length, 1); assert.equal(loadOutbox(s, "t").length, 0);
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
