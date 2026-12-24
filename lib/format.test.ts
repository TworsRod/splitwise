import test from "node:test";
import assert from "node:assert/strict";
import { rateSources, toMinor } from "./format.ts";

test("rate sources: today's rate uses 'latest', past dates are pinned, and VND is looked up outside Frankfurter first", () => {
  const today = "2026-12-02";
  const now = rateSources("VND", "SGD", undefined, today);
  assert.match(now[0].url, /currency-api@latest\/v1\/currencies\/vnd\.json$/);
  assert.match(rateSources("VND", "SGD", "2026-11-20", today)[0].url, /currency-api@2026-11-20\//);
  assert.match(rateSources("VND", "SGD", "2027-01-05", today)[0].url, /@latest/); // a future date can't have a rate yet
  assert.equal(now[0].pick({ vnd: { sgd: 0.0000497 } } as never), 0.0000497);
  assert.equal(now[2].pick({ rates: { SGD: 1.3 } } as never), 1.3);
  assert.match(now[2].url, /frankfurter/);
});

test("with no signal, the last rate for that pair is reused and labelled", async () => {
  const { fetchRateCached } = await import("./format.ts");
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  const real = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response(JSON.stringify({ vnd: { sgd: 0.000053 } }))) as typeof fetch;
    const online = await fetchRateCached("VND", "SGD", undefined, store);
    // whichever source answered, offline must now reuse its answer
    globalThis.fetch = (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch;
    const offline = await fetchRateCached("VND", "SGD", undefined, store);
    assert.deepEqual(online, { rate: 0.000053 });
    assert.equal(offline?.rate, 0.000053);
    assert.ok(offline?.cachedOn);
    assert.equal(await fetchRateCached("USD", "SGD", undefined, store), null); // nothing remembered for another pair
    globalThis.fetch = (async () => new Response(JSON.stringify({ eur: { sgd: 1.4 } }))) as typeof fetch;
    await fetchRateCached("EUR", "SGD", "2020-01-01", store);
    assert.equal(mem.has("rate:EUR>SGD"), false); // a past day's rate isn't kept as if it were current
  } finally { globalThis.fetch = real; }
});

test("moneyParts splits currency and number, with a real minus", async () => {
  const { moneyParts } = await import("./format.ts");
  assert.deepEqual(moneyParts(9000, "SGD"), { cur: "SGD", num: "90.00" });
  assert.deepEqual(moneyParts(-123456, "SGD", true), { cur: "SGD", num: "−1,234.56" });
  assert.deepEqual(moneyParts(-123456, "SGD"), { cur: "SGD", num: "1,234.56" });
  assert.deepEqual(moneyParts(5000, "JPY"), { cur: "JPY", num: "5,000" });
});

import { roundPlan, roundTo, roundUnit } from "./format.ts";
test("payments round to a sensible step per currency", () => {
  assert.equal(roundTo(1337, roundUnit("SGD")), 1335);
  assert.equal(roundTo(1338, roundUnit("SGD")), 1340);
  assert.equal(roundTo(123456, roundUnit("VND")), 123000);
  assert.equal(roundTo(12, roundUnit("SGD")), 10);
});
test("one person's rounded payments add up to their rounded total", () => {
  const plan = [{ from: "a", to: "b", cents: 133300 }, { from: "a", to: "c", cents: 133300 }, { from: "d", to: "b", cents: 20000 }];
  assert.deepEqual(roundPlan(plan, 100000).map((p) => p.cents), [100000, 200000]);
});

test("currency decimals match the database's currency_digits(), whatever the browser's own data says", async () => {
  const { digits } = await import("./format.ts");
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../supabase/migrations/0020_trip_look_tags_payers_checks.sql", import.meta.url), "utf8");
  const lists = [...sql.slice(sql.indexOf("function public.currency_digits")).matchAll(/in \(([^)]*)\) then (\d)/g)].slice(0, 2);
  assert.equal(lists.length, 2);
  for (const [, codes, d] of lists) for (const [, c] of codes.matchAll(/'([A-Z]{3})'/g)) assert.equal(digits(c), Number(d), c);
  for (const c of ["SGD", "IDR", "HUF", "COP", "PKR", "LBP", "THB", "MYR", "USD"]) assert.equal(digits(c), 2, c);
});

test("rupiah is stored in sen but typed, shown and rounded as whole rupiah", async () => {
  const { fmt, moneyParts, toMinor, convertMinor, cashDigits, roundUnit } = await import("./format.ts");
  assert.equal(toMinor("50,000", "IDR"), 5000000);
  assert.equal(convertMinor(5000000, "IDR", "SGD", 0.000083), 415); // the database computes the same figure
  assert.match(fmt(5000000, "IDR"), /^IDR\s50,000$/);
  assert.match(fmt(1666667, "IDR"), /^IDR\s16,666\.67$/); // a real fraction is never hidden
  assert.equal(moneyParts(5000000, "IDR").num, "50,000");
  assert.equal(cashDigits("IDR"), 0);
  assert.equal(cashDigits("SGD"), 2);
  assert.equal(cashDigits("KWD"), 3);
  assert.equal(roundUnit("IDR"), 100000);
  assert.equal(roundUnit("VND"), 1000);
  assert.equal(roundUnit("JPY"), 10);
  assert.equal(roundUnit("KWD"), 50);
});

test("the push function uses the same currency table", async () => {
  const { digits } = await import("./format.ts");
  const { readFileSync } = await import("node:fs");
  const fn = readFileSync(new URL("../supabase/functions/notify/index.ts", import.meta.url), "utf8");
  const [none, three] = [...fn.matchAll(/"((?:[A-Z]{3} )+[A-Z]{3})"\.split/g)].map((m) => m[1].split(" "));
  for (const c of none) assert.equal(digits(c), 0, c);
  for (const c of three) assert.equal(digits(c), 3, c);
  assert.equal(none.length + three.length, 24);
});

test("amounts typed with a decimal comma are not read as thousands", () => {
  assert.equal(toMinor("12,50", "SGD"), 1250);
  assert.equal(toMinor("1.000,50", "EUR"), 100050);
  assert.equal(toMinor("1,000", "SGD"), 100000);
  assert.equal(toMinor("1,234.5", "SGD"), 123450);
  assert.equal(toMinor("", "SGD"), null);
});

test("a thousands dot is read as one only where there are no cents", async () => {
  assert.equal(toMinor("500.000", "VND"), 500000);
  assert.equal(toMinor("1.500.000", "IDR"), 150000000);
  assert.equal(toMinor("1.500000", "VND"), 1500000); // what the amount box makes of "1.500.000"
  assert.equal(toMinor("1666666.67", "IDR"), 166666667);
  assert.equal(toMinor("333.333", "IQD"), 333333);
  assert.equal(toMinor("12.50", "SGD"), 1250);
});
