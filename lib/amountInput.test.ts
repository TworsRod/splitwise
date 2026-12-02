import { test } from "node:test";
import assert from "node:assert/strict";
import { addZeros, cleanTyped, groupDigits, zerosKey } from "./amountInput.ts";
import { buildHistory, quickPicks, suggest } from "./suggest.ts";

test("thousands commas while typing", () => {
  assert.equal(groupDigits("500000"), "500,000");
  assert.equal(groupDigits("1234567.5"), "1,234,567.5");
  assert.equal(groupDigits("12."), "12.");
  assert.equal(groupDigits(""), "");
  assert.equal(cleanTyped("1,2.3.4x"), "12.34");
});
test("zeros key fits the currency", () => {
  assert.equal(zerosKey(0, 0.00005), "000"); // VND
  assert.equal(zerosKey(0, 0.0087), "00");   // JPY
  assert.equal(zerosKey(2, 1), null);
  assert.equal(addZeros("", "000"), "");
  assert.equal(addZeros("25", "000"), "25000");
});
test("suggestions rank the chosen category then use", () => {
  const h = buildHistory([{ description: "Pho", category: "food" }, { description: "pho", category: "food" }, { description: "Phone top-up", category: "other" }, { description: "Coffee", category: "drinks" }]);
  assert.deepEqual(suggest("ph", "food", h).map((x) => x.d), ["Pho", "Phone top-up"]);
  assert.deepEqual(suggest("pho", "food", h).map((x) => x.d), ["Phone top-up"]); // exact match is not suggested again
  assert.deepEqual(suggest("", "food", h), []);
});
test("quick picks put this group's own words first, no repeats", () => {
  const h = buildHistory([{ description: "Banh mi", category: "food" }, { description: "Banh mi", category: "food" }, { description: "dinner", category: "food" }]);
  assert.deepEqual(quickPicks("food", h, ["Breakfast", "Dinner", "Lunch"], 4), ["Banh mi", "dinner", "Breakfast", "Lunch"]);
});
