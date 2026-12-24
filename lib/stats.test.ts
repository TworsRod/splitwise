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

import { daysSoFar, daysLeft } from "./stats.ts";
test("days so far: runs to today while the trip is on, to the end date when it is over, and stops when a dateless trip goes quiet", () => {
  assert.equal(daysSoFar(["2027-01-02", "2027-01-03"], "2027-01-01", "2027-01-10", "2027-01-05"), 5);
  assert.equal(daysSoFar(["2027-01-02"], "2027-01-01", "2027-01-10", "2027-03-01"), 10);
  assert.equal(daysSoFar(["2027-01-02", "2027-01-04"], null, null, "2027-06-01"), 3);
  assert.equal(daysSoFar(["2027-01-02", "2027-01-04"], null, null, "2027-01-05"), 4);
  assert.equal(daysSoFar(["2027-01-04"], "2027-01-08", "2027-01-10", "2027-01-05"), 2); // before the trip starts, bookings count from the first one
  assert.equal(daysSoFar(["2026-11-01"], "2027-01-01", null, "2027-01-03"), 3); // once it has started, early bookings don't stretch it
});
test("days left counts today and is 0 without an end date", () => {
  assert.equal(daysLeft("2027-01-10", "2027-01-05"), 6);
  assert.equal(daysLeft(null, "2027-01-05"), 0);
  assert.equal(daysLeft("2027-01-10", "2027-01-11"), 0);
});
