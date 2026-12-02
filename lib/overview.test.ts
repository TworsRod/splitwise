import { test } from "node:test";
import assert from "node:assert/strict";
import { overview } from "./overview.ts";

const m = (id: string, trip_id: string, user_id: string, name: string, is_placeholder = false) => ({ id, trip_id, user_id, name, is_placeholder });
const trips = [{ id: "t1", name: "Bali", currency: "SGD" }, { id: "t2", name: "Tokyo", currency: "SGD" }];
const members = [
  m("a1", "t1", "ua", "Ana"), m("b1", "t1", "ub", "Ben"),
  m("a2", "t2", "ua", "Ana"), m("b2", "t2", "ub", "Ben"),
];

test("balances with the same friend add up across trips", () => {
  const expenses = [
    { trip_id: "t1", paid_by: "a1", shares: [{ member_id: "a1", cents: 500 }, { member_id: "b1", cents: 500 }] }, // Ben owes Ana 5.00
    { trip_id: "t2", paid_by: "b2", shares: [{ member_id: "a2", cents: 200 }, { member_id: "b2", cents: 200 }] }, // Ana owes Ben 2.00
  ];
  const o = overview("ua", trips, members, expenses, []);
  assert.deepEqual(o.SGD.friends, [{ key: "u:ub", name: "Ben", cents: 300 }]);
  assert.equal(o.SGD.owedToMe, 300);
  assert.equal(o.SGD.iOwe, 0);
});

test("a payment reduces what they owe", () => {
  const expenses = [{ trip_id: "t1", paid_by: "a1", shares: [{ member_id: "b1", cents: 1000 }] }];
  const pay = [{ trip_id: "t1", from_member: "b1", to_member: "a1", cents: 400 }];
  assert.equal(overview("ua", trips, members, expenses, pay).SGD.owedToMe, 600);
});

test("currencies stay separate and trips you are not in are skipped", () => {
  const t = [...trips, { id: "t3", name: "NYC", currency: "USD" }];
  const ms = [...members, m("c3", "t3", "uc", "Cy"), m("d3", "t3", "ud", "Di")];
  const e = [{ trip_id: "t3", paid_by: "c3", shares: [{ member_id: "d3", cents: 900 }] }];
  const o = overview("ua", t, ms, e, []);
  assert.equal(o.USD, undefined);
});
