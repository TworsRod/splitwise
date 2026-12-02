import { test } from "node:test";
import assert from "node:assert/strict";
import { splitEqual, splitByWeights, convert, balances, settleUp, type Expense } from "./money.ts";

test("10.00 three ways = 334/333/333", () => {
  assert.deepEqual(splitEqual(1000, 3), [334, 333, 333]);
});

test("weights (shares, percent, exact) always sum to the total", () => {
  assert.deepEqual(splitByWeights(1000, [2, 1]), [667, 333]);
  assert.deepEqual(splitByWeights(999, [50, 30, 20]), [500, 300, 199]);
  for (const total of [1, 7, 100, 12345]) {
    assert.equal(splitByWeights(total, [1, 1, 1, 3, 5]).reduce((a, b) => a + b), total);
  }
});

test("zero-weight people pay nothing", () => {
  assert.deepEqual(splitByWeights(100, [1, 0, 1]), [50, 0, 50]);
});

test("convert rounds once", () => {
  assert.equal(convert(1000, 0.0094), 9);
  assert.equal(convert(10000, 1.35), 13500);
});

test("hand-worked example: balances sum to 0 and settle-up clears everyone", () => {
  // A pays 90 for A,B,C. B pays 30 for B,C.
  const exp: Expense[] = [
    { paidBy: "A", shares: { A: 3000, B: 3000, C: 3000 } },
    { paidBy: "B", shares: { B: 1500, C: 1500 } },
  ];
  const bal = balances(["A", "B", "C"], exp);
  assert.deepEqual(bal, { A: 6000, B: -1500, C: -4500 });
  assert.equal(Object.values(bal).reduce((a, b) => a + b), 0);
  const pay = settleUp(bal);
  assert.equal(pay.length, 2);
  const after = balances(["A", "B", "C"], exp, pay);
  assert.deepEqual(after, { A: 0, B: 0, C: 0 });
});
