import test from "node:test";
import assert from "node:assert/strict";
import { allCategories, categoryLabel, newCategoryKey, parseCustom, setCustomCategories } from "./categories.ts";

test("own categories sit before Other and are named by their label", () => {
  setCustomCategories([{ k: "c_gifts", l: "🎁 Gifts" }]);
  const keys = allCategories().map(([k]) => k);
  assert.equal(keys.at(-1), "other");
  assert.equal(keys.at(-2), "c_gifts");
  assert.equal(categoryLabel("c_gifts"), "🎁 Gifts");
  setCustomCategories([]);
  assert.equal(categoryLabel("c_gifts"), "📦 Other"); // a removed category falls back to Other
});

test("junk in the saved list is ignored", () => {
  assert.deepEqual(parseCustom([{ k: "bad key", l: "x" }, { k: "c_ok", l: "  " }, null, { k: "c_ok", l: "A" }]), [{ k: "c_ok", l: "A" }]);
  assert.deepEqual(parseCustom("nope"), []);
});

test("new keys fit what the database accepts", () => {
  for (let i = 0; i < 50; i++) assert.match(newCategoryKey(), /^c_[a-z0-9]{1,12}$/);
});
