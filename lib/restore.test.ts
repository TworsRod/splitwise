import test from "node:test";
import assert from "node:assert/strict";
import { planRestore, remapArgs, tripsIn } from "./restore.ts";

const b = {
  trips: [{ id: "t1", name: "Hanoi", currency: "SGD", local_currency: "VND", budget_cents: 50000, start_on: "2026-12-01", emoji: "🏝️", custom_categories: [{ k: "c_gifts", l: "🎁 Gifts" }] }, { id: "t2", name: "Other", currency: "SGD" }],
  members: [{ id: "a", trip_id: "t1", name: "Rod" }, { id: "b", trip_id: "t1", name: "Ana" }, { id: "c", trip_id: "t1", name: "Gone", removed_at: "2026-01-01" }, { id: "z", trip_id: "t2", name: "Zed" }],
  expenses: [
    { trip_id: "t1", description: "Pho", paid_by: "a", amount_cents: 500000, currency: "VND", rate: 0.00005, amount_trip_cents: 2500, split_mode: "equal", spent_on: "2026-12-01", category: "food", note: null, items: null, tags: ["Day 1"], deleted_at: null,
      expense_shares: [{ member_id: "a", cents: 1250 }, { member_id: "b", cents: 1250 }], expense_payers: [{ member_id: "a", cents: 1000 }, { member_id: "b", cents: 1500 }] },
    { trip_id: "t1", description: "Old", paid_by: "a", amount_cents: 1, currency: "SGD", rate: 1, amount_trip_cents: 1, split_mode: "equal", spent_on: "2026-12-01", category: "food", deleted_at: "x", expense_shares: [] },
    { trip_id: "t1", description: "Gone's lunch", paid_by: "c", amount_cents: 100, currency: "SGD", rate: 1, amount_trip_cents: 100, split_mode: "equal", spent_on: "2026-12-02", category: "food", deleted_at: null, expense_shares: [{ member_id: "c", cents: 100 }] },
  ],
  settlements: [{ trip_id: "t1", from_member: "b", to_member: "a", cents: 500, undone_at: null }, { trip_id: "t1", from_member: "a", to_member: "b", cents: 9, undone_at: "x" }],
};

test("lists trips with their live expense counts", () => assert.deepEqual(tripsIn(b), [{ id: "t1", name: "Hanoi", count: 2 }, { id: "t2", name: "Other", count: 0 }]));
test("plans one trip: live expenses, live payments, and removed people only if still used", () => {
  const p = planRestore(b, "t1")!;
  assert.equal(p.expenses.length, 2);
  assert.deepEqual(p.people.map((x) => x.name), ["Rod", "Ana", "Gone"]);
  assert.equal(p.settlements.length, 1);
  assert.equal(p.local, "VND");
  assert.deepEqual([p.budget, p.start, p.end, p.emoji, p.hue], [50000, "2026-12-01", null, "🏝️", null]);
  assert.equal(p.categories.length, 1);
  assert.deepEqual(p.expenses[0].p_payers, { a: 1000, b: 1500 });
  assert.equal(planRestore(b, "nope"), null);
});
test("a removed person nobody used is left out", () => {
  const p = planRestore({ ...b, expenses: b.expenses.slice(0, 1) }, "t1")!;
  assert.deepEqual(p.people.map((x) => x.name), ["Rod", "Ana"]);
});
test("old ids are swapped for new ones everywhere", () => {
  const a = remapArgs({ p_paid_by: "a", p_shares: { a: 1, b: 2 }, p_payers: { a: 3 }, p_items: { items: [{ people: ["a", "b"] }], tax: 0, tip: 0 } }, { a: "A", b: "B" });
  assert.deepEqual(a, { p_paid_by: "A", p_shares: { A: 1, B: 2 }, p_payers: { A: 3 }, p_items: { items: [{ people: ["A", "B"] }], tax: 0, tip: 0 } });
});
