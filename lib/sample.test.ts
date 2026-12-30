import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleBackup } from "./sample.ts";
import { planRestore } from "./restore.ts";

test("the sample trip passes the database's own checks", () => {
  const p = planRestore(sampleBackup("Ana"), "sample")!;
  assert.deepEqual(p.people.map((x) => x.name), ["Me", "Ana", "Ben", "Chloe", "Dev"]);
  assert.equal(p.expenses.length, 24);
  assert.equal(p.settlements.length, 3);
  for (const e of p.expenses) {
    const trip = e.p_amount_trip_cents as number;
    const expected = (e.p_amount_cents as number) / (e.p_currency === "VND" ? 1 : 100) * (e.p_rate as number) * 100;
    assert.ok(Math.abs(trip - expected) <= Math.max(2, expected * 0.01), `${e.p_description}: ${trip} vs ${expected}`);
  }
});
