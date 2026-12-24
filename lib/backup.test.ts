import test from "node:test";
import assert from "node:assert/strict";
import { backupJson, expensesCsv, type Everything } from "./backup.ts";

const d: Everything = {
  trips: [{ id: "t1", name: "Hanoi", currency: "SGD" }],
  members: [{ id: "m1", name: "Rod" }, { id: "m2", name: "Ana" }],
  expenses: [
    { trip_id: "t1", spent_on: "2026-12-01", description: "Pho", category: "food", paid_by: "m1", amount_cents: 500000, currency: "VND", amount_trip_cents: 2500, note: null, deleted_at: null,
      expense_shares: [{ member_id: "m1", cents: 1250 }, { member_id: "m2", cents: 1250 }] },
    { trip_id: "t1", spent_on: "2026-12-01", description: "Old version", category: "food", paid_by: "m1", amount_cents: 100, currency: "SGD", amount_trip_cents: 100, note: null, deleted_at: "2026-12-02", expense_shares: [] },
  ],
  settlements: [], comments: [], recurring: [],
};

test("the CSV lists live expenses with names, not ids", () => {
  const lines = expensesCsv(d).split("\r\n");
  assert.equal(lines.length, 2);
  assert.equal(lines[1], 'Hanoi,2026-12-01,Pho,Food,Rod,500000,VND,25.00,SGD,"Rod 12.50; Ana 12.50",');
});
test("the JSON keeps everything, including deleted versions, but not invite codes", () => {
  const j = JSON.parse(backupJson({ ...d, trips: [{ ...d.trips[0], invite_code: "secret123" }] }));
  assert.equal(j.expenses.length, 2);
  assert.equal(j.trips[0].name, "Hanoi"); assert.ok(!("invite_code" in j.trips[0]));
  assert.ok(j.exported_at);
});
test("the CSV names every payer and the trip's own categories", () => {
  const e = { trip_id: "t", spent_on: "2026-12-02", description: "Gift", category: "c_gifts", paid_by: "m1", amount_cents: 300, currency: "SGD", amount_trip_cents: 300,
    expense_shares: [{ member_id: "m1", cents: 300 }], expense_payers: [{ member_id: "m1", cents: 200 }, { member_id: "m2", cents: 100 }] };
  const csv = expensesCsv({ ...d, trips: [{ id: "t", name: "T", currency: "SGD", custom_categories: [{ k: "c_gifts", l: "🎁 Gifts" }] }], expenses: [e] });
  assert.equal(csv.split("\r\n")[1], 'T,2026-12-02,Gift,Gifts,"Rod 2.00; Ana 1.00",3.00,SGD,3.00,SGD,Rod 3.00,');
});
