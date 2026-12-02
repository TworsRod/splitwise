import { test } from "node:test";
import assert from "node:assert/strict";
import { stats } from "./stats.ts";

test("totals by category, day and person", () => {
  const s = stats([
    { paid_by: "a", amount_trip_cents: 3000, category: "food", spent_on: "2027-01-01", expense_shares: [{ member_id: "a", cents: 1500 }, { member_id: "b", cents: 1500 }] },
    { paid_by: "b", amount_trip_cents: 1000, category: "transport", spent_on: "2027-01-02", expense_shares: [{ member_id: "a", cents: 400 }, { member_id: "b", cents: 600 }] },
  ]);
  assert.equal(s.total, 4000);
  assert.deepEqual(s.byCategory, { food: 3000, transport: 1000 });
  assert.deepEqual(s.byDay, { "2027-01-01": 3000, "2027-01-02": 1000 });
  assert.deepEqual(s.paid, { a: 3000, b: 1000 });
  assert.deepEqual(s.share, { a: 1900, b: 2100 });
});
test("several payers each get credit for what they put in", () => {
  const s = stats([{ paid_by: "a", amount_trip_cents: 3000, category: "food", spent_on: "2026-12-01", expense_shares: [], expense_payers: [{ member_id: "a", cents: 1000 }, { member_id: "b", cents: 2000 }] }]);
  assert.deepEqual(s.paid, { a: 1000, b: 2000 });
});
