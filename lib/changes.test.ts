import test from "node:test";
import assert from "node:assert/strict";
import { changes } from "./changes.ts";

const base = { description: "Dinner", amount_cents: 2500, currency: "SGD", paid_by: "a", spent_on: "2026-12-01", category: "food", note: null, split_mode: "equal",
  expense_shares: [{ member_id: "a", cents: 1250 }, { member_id: "b", cents: 1250 }] };
const name = (id: string) => ({ a: "Ana", b: "Ben", c: "Cy" })[id] ?? "?";

test("nothing changed means nothing listed", () => assert.deepEqual(changes(base, { ...base }, name), []));
test("amount and payer changes are spelled out", () => {
  const out = changes(base, { ...base, amount_cents: 3000, paid_by: "b" }, name);
  assert.deepEqual(out, ["Amount: 25.00 SGD → 30.00 SGD", "Paid by: Ana → Ben"]);
});
test("who was added to or removed from the split", () => {
  const next = { ...base, expense_shares: [{ member_id: "a", cents: 1250 }, { member_id: "c", cents: 1250 }] };
  assert.deepEqual(changes(base, next, name), ["Split: added Cy; removed Ben"]);
});
test("same people with different amounts", () => {
  const next = { ...base, split_mode: "exact", expense_shares: [{ member_id: "a", cents: 1000 }, { member_id: "b", cents: 1500 }] };
  assert.deepEqual(changes(base, next, name), ["Split amounts changed"]);
});
test("whole-number currencies have no decimals", () => {
  assert.deepEqual(changes({ ...base, currency: "VND", amount_cents: 500000 }, { ...base, currency: "VND", amount_cents: 600000 }, name), ["Amount: 500000 VND → 600000 VND"]);
});
