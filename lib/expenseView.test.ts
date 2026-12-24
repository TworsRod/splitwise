import { test } from "node:test";
import assert from "node:assert/strict";
import { between, dayBlock, groupByMonth, myPosition, paidLabel, payersOf, settledBefore, summary } from "./expenseView.ts";

const e = (paid_by: string, total: number, shares: Record<string, number>, spent_on = "2026-12-02") =>
  ({ paid_by, amount_trip_cents: total, spent_on, expense_shares: Object.entries(shares).map(([member_id, cents]) => ({ member_id, cents })) });

test("lent, borrowed, not involved", () => {
  assert.deepEqual(myPosition(e("me", 3000, { me: 1000, a: 2000 }), "me"), { kind: "lent", cents: 2000 });
  assert.deepEqual(myPosition(e("a", 3000, { me: 1000, a: 2000 }), "me"), { kind: "borrowed", cents: 1000 });
  assert.equal(myPosition(e("a", 3000, { a: 1500, b: 1500 }), "me").kind, "none");
  assert.equal(myPosition(e("me", 3000, { me: 3000 }), "me").kind, "none");
});
test("groups newest month first and labels the day block", () => {
  const g = groupByMonth([e("a", 1, {}, "2026-11-30"), e("a", 1, {}, "2026-12-02"), e("a", 1, {}, "2026-12-05")]);
  assert.deepEqual(g.map((x) => [x.label, x.items.length]), [["December 2026", 2], ["November 2026", 1]]);
  assert.equal(g[0].items[0].spent_on, "2026-12-05");
  assert.deepEqual(dayBlock("2026-12-02"), { month: "Dec", day: "2" });
});
test("summary and per-person balance", () => {
  const plan = [{ from: "me", to: "a", cents: 500 }, { from: "b", to: "me", cents: 1200 }];
  assert.deepEqual(summary(plan, "me"), { owe: 500, owed: 1200, net: 700 });
  assert.equal(between(plan, "me", "a"), -500);
  assert.equal(between(plan, "me", "b"), 1200);
  assert.equal(between(plan, "me", "c"), 0);
});
test("settled-up cutoff only when square after payments", () => {
  assert.equal(settledBefore(0, 3, ["2026-12-01T10:00", "2026-12-03T09:00"]), "2026-12-03T09:00");
  assert.equal(settledBefore(1, 3, ["2026-12-01"]), null);
  assert.equal(settledBefore(0, 3, []), null);
});
test("several payers: who lent and who borrowed", () => {
  const x = { ...e("a", 3000, { me: 1000, a: 1000, b: 1000 }), expense_payers: [{ member_id: "a", cents: 1000 }, { member_id: "me", cents: 2000 }] };
  assert.deepEqual(myPosition(x, "me"), { kind: "lent", cents: 1000 });
  assert.deepEqual(myPosition(x, "b"), { kind: "borrowed", cents: 1000 });
  assert.deepEqual(payersOf(x), { a: 1000, me: 2000 });
  assert.deepEqual(payersOf(e("a", 3000, {})), { a: 3000 });
  assert.equal(paidLabel(x, (id) => id), "a and me");
});

test("groupByDay groups by date with a total, and leaves unsaved expenses out of the total", async () => {
  const { groupByDay } = await import("./expenseView.ts");
  const rows = [
    { id: "a", spent_on: "2026-12-02", amount_trip_cents: 500 }, { id: "b", spent_on: "2026-12-03", amount_trip_cents: 100 },
    { id: "pending:c", spent_on: "2026-12-02", amount_trip_cents: 900 }, { id: "d", spent_on: "2026-12-02", amount_trip_cents: 250 },
  ];
  const g = groupByDay(rows);
  assert.deepEqual(g.map((x) => [x.key, x.items.length, x.total]), [["2026-12-03", 1, 100], ["2026-12-02", 3, 750]]);
  assert.deepEqual(groupByDay(rows, false).map((x) => x.key), ["2026-12-02", "2026-12-03"]);
});

test("the same bill logged by someone else that day is spotted", async () => {
  const { sameBill } = await import("./expenseView.ts");
  const row = { amount_cents: 1200, currency: "SGD", spent_on: "2026-12-02", created_by: "ana", deleted_at: null as string | null };
  const me = { amount_cents: 1200, currency: "SGD", spent_on: "2026-12-02" };
  assert.equal(sameBill([row], me, "rod"), row);
  assert.equal(sameBill([row], me, "ana"), undefined); // my own entries are the other warning
  assert.equal(sameBill([{ ...row, deleted_at: "x" }], me, "rod"), undefined);
  assert.equal(sameBill([row], { ...me, currency: "VND" }, "rod"), undefined);
  assert.equal(sameBill([row], { ...me, spent_on: "2026-12-03" }, "rod"), undefined);
});

test("next to pay: the one who owes most, then whoever has put in least", async () => {
  const { nextToPay } = await import("./expenseView.ts");
  const rows = [e("a", 3000, {}), e("b", 1000, {})];
  assert.equal(nextToPay(["a", "b", "c"], { a: 2000, b: -500, c: -1500 }, rows), "c");
  assert.equal(nextToPay(["a", "b", "c"], { a: 0, b: 0, c: 0 }, rows), "c");
  assert.equal(nextToPay(["a", "b"], {}, rows), "b");
});
