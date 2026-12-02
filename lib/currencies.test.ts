import test from "node:test";
import assert from "node:assert/strict";
import { allCurrencies, flagOf, searchCurrencies } from "./currencies.ts";

test("flags come from the first two letters of the code", () => {
  assert.equal(flagOf("VND"), "🇻🇳");
  assert.equal(flagOf("SGD"), "🇸🇬");
  assert.equal(flagOf("XAF"), "🏳️");
});
test("search matches code or name, exact code first", () => {
  const all = allCurrencies();
  assert.ok(all.some((c) => c.code === "VND"));
  assert.equal(searchCurrencies("vnd")[0].code, "VND");
  assert.ok(searchCurrencies("dong").some((c) => c.code === "VND"));
  assert.equal(searchCurrencies("sgd")[0].code, "SGD");
  assert.deepEqual(searchCurrencies("zzzz"), []);
});
