import { test } from "node:test";
import assert from "node:assert/strict";
import { splitEqual, splitByWeights, splitToWeights, convert, balances, breakdown, directDebts, settleUp, settleUpGreedy, itemSubtotals, type Expense } from "./money.ts";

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

test("itemised bill: shared items split, tax and tip follow each person's subtotal", () => {
  const sub = itemSubtotals([
    { cents: 2000, people: ["A"] },
    { cents: 1000, people: ["A", "B"] },
    { cents: 1500, people: ["B"] },
  ], ["A", "B", "C"]);
  assert.deepEqual(sub, { A: 2500, B: 2000, C: 0 });
  // 45.00 of items + 5.00 tax + 4.50 tip = 54.50 shared in proportion 2500:2000 (C pays nothing)
  const [a, b, c] = splitByWeights(5450, [sub.A, sub.B, sub.C]);
  assert.equal(a + b + c, 5450);
  assert.equal(c, 0);
});

// independent brute force: fewest payments = people with a balance minus the most zero-sum groups they can form
function bruteMinPayments(vals: number[]): number {
  const v = vals.filter((x) => x !== 0);
  let best = 0;
  const groups: number[] = [];
  (function place(i: number) {
    if (i === v.length) {
      if (groups.every((g) => g === 0)) best = Math.max(best, groups.length);
      return;
    }
    for (let g = 0; g < groups.length; g++) { groups[g] += v[i]; place(i + 1); groups[g] -= v[i]; }
    groups.push(v[i]); place(i + 1); groups.pop();
  })(0);
  return v.length - best;
}

test("settle-up uses the fewest payments, beating the quick method", () => {
  const bal = { p0: 600, p1: -500, p2: 100, p3: -400, p4: -600, p5: 800 };
  const pay = settleUp(bal);
  assert.equal(pay.length, 4);
  assert.equal(settleUpGreedy(bal).length, 5);
  const left: Record<string, number> = { ...bal };
  for (const p of pay) { left[p.from] += p.cents; left[p.to] -= p.cents; }
  assert.deepEqual(Object.values(left).filter((x) => x !== 0), []);
});

test("settle-up matches the brute-force minimum on random groups", () => {
  let seed = 42;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let t = 0; t < 300; t++) {
    const n = 2 + Math.floor(rnd() * 6);
    const v: number[] = [];
    for (let i = 0; i < n - 1; i++) v.push(Math.round((rnd() - 0.5) * 20));
    v.push(-v.reduce((a, b) => a + b, 0));
    const bal = Object.fromEntries(v.map((x, i) => ["p" + i, x]));
    const pay = settleUp(bal);
    const left: Record<string, number> = { ...bal };
    for (const p of pay) { assert.ok(p.cents > 0); left[p.from] += p.cents; left[p.to] -= p.cents; }
    assert.ok(Object.values(left).every((x) => x === 0), "everyone ends at zero");
    assert.equal(pay.length, bruteMinPayments(v), JSON.stringify(v));
  }
});

test("direct debts: each pair settles only what they shared", async () => {
  const { directDebts } = await import("./money.ts");
  const exp: Expense[] = [
    { paidBy: "a", shares: { a: 1000, b: 1000, c: 1000 } },
    { paidBy: "b", shares: { b: 1000, c: 1000, d: 1000 } },
  ];
  const d = directDebts(exp);
  const get = (f: string, t: string) => d.find((x) => x.from === f && x.to === t)?.cents ?? 0;
  assert.equal(get("b", "a"), 1000); assert.equal(get("c", "a"), 1000);
  assert.equal(get("c", "b"), 1000); assert.equal(get("d", "b"), 1000);
  assert.equal(d.length, 4);
  // a payment between a pair reduces just that pair
  const after = directDebts(exp, [{ from: "b", to: "a", cents: 400 }]);
  assert.equal(after.find((x) => x.from === "b" && x.to === "a")?.cents, 600);
  // opposite debts cancel
  assert.deepEqual(directDebts([{ paidBy: "a", shares: { b: 500 } }, { paidBy: "b", shares: { a: 800 } }]), [{ from: "a", to: "b", cents: 300 }]);
});

test("several payers: balances and direct debts follow what each put in", async () => {
  const { directDebts } = await import("./money.ts");
  const e: Expense = { paidBy: "a", payers: { a: 6000, b: 4000 }, shares: { a: 2500, b: 2500, c: 2500, d: 2500 } };
  const bal = balances(["a", "b", "c", "d"], [e]);
  assert.deepEqual(bal, { a: 3500, b: 1500, c: -2500, d: -2500 });
  const d = directDebts([e]);
  assert.equal(d.find((x) => x.from === "b" && x.to === "a")?.cents, 500); // a's and b's own shares partly cancel
  assert.equal(d.reduce((s, x) => s + x.cents, 0), 5500); // plus c and d owing 2500 each, split 60/40 across the payers
  assert.ok(d.every((x) => x.to === "a" || x.to === "b"));
});

test("service charge then GST on top: each person pays their dish x 1.10 x 1.08", () => {
  const sub = itemSubtotals([{ cents: 1000, people: ["a"] }, { cents: 1200, people: ["b"] }], ["a", "b"]);
  const total = 2200, sc = Math.round(total * 0.1), gst = Math.round((total + sc) * 0.08);
  const parts = splitByWeights(sc + gst, [sub.a, sub.b]);
  assert.deepEqual([sub.a + parts[0], sub.b + parts[1]], [1189, 1425]); // about 10.00 and 12.00 x 1.188; the odd cent goes to the first person
});

test("balances still add to 0 when the member list is behind, and settle-up never hangs", () => {
  const bal = balances(["A"], [{ paidBy: "A", shares: { A: 50, B: 50 } }]);
  assert.deepEqual(bal, { A: 50, B: -50 });
  assert.deepEqual(settleUp({ a: 100, b: -99 }), [{ from: "b", to: "a", cents: 99 }]);
  assert.deepEqual(settleUp({ a: NaN, b: -99 }), []);
});

test("who owes whom clears everyone exactly, with several payers", () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const ids = ["A", "B", "C", "D"];
  for (let round = 0; round < 300; round++) {
    const expenses: Expense[] = Array.from({ length: 1 + rnd(4) }, () => {
      const total = 100 + rnd(100000);
      const shares = splitByWeights(total, ids.map(() => 1 + rnd(5)));
      const paid = splitByWeights(total, [1 + rnd(9), 1 + rnd(9), 1 + rnd(9)]);
      return { paidBy: "A", shares: Object.fromEntries(ids.map((m, i) => [m, shares[i]])), payers: { A: paid[0], B: paid[1], C: paid[2] } };
    });
    const after = balances(ids, expenses, directDebts(expenses));
    assert.deepEqual(after, { A: 0, B: 0, C: 0, D: 0 });
  }
});

test("editing a split: the boxes give the same shares back", () => {
  assert.deepEqual(splitToWeights("exact", [3334, 3333, 3333], 10000, 2), [33.34, 33.33, 33.33]);
  assert.deepEqual(splitToWeights("percent", [500, 300, 200], 1000, 2), [50, 30, 20]);
  assert.deepEqual(splitToWeights("shares", [667, 333], 1000, 2), [2, 1]);
  const cents = splitByWeights(12345, [3, 3, 1]);
  assert.deepEqual(splitByWeights(12345, splitToWeights("shares", cents, 12345, 2)), cents);
  assert.equal(splitToWeights("percent", cents, 12345, 2).reduce((a, b) => a + b, 0).toFixed(2), "100.00");
});

test("a balance breaks down into the expenses and payments behind it", () => {
  const exp: Expense[] = [
    { paidBy: "A", shares: { A: 3000, B: 3000, C: 3000 } },
    { paidBy: "B", shares: { B: 1500, C: 1500 } },
    { paidBy: "A", shares: { A: 500, C: 500 }, payers: { B: 600, C: 400 } },
    { paidBy: "C", shares: { C: 200 } },
  ];
  const paid = [{ from: "C", to: "A", cents: 1000 }];
  const bal = balances(["A", "B", "C"], exp, paid);
  for (const m of ["A", "B", "C"]) assert.equal(breakdown(m, exp, paid).reduce((a, x) => a + x.cents, 0), bal[m]);
  assert.deepEqual(breakdown("B", exp, paid).map((x) => x.cents), [-3000, 1500, 600]);
});
