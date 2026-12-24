import test from "node:test";
import assert from "node:assert/strict";
import { hueFor, initial } from "./avatar.ts";

test("a person's colour is stable and within the wheel", () => {
  assert.equal(hueFor("abc"), hueFor("abc"));
  for (const id of ["a", "b", "c-123", "ca0224d4-67ac"]) assert.ok(hueFor(id) >= 0 && hueFor(id) < 360);
});
test("different people usually get different colours", () => {
  assert.notEqual(hueFor("b03d1cb3"), hueFor("c4c6693a"));
});
test("initial copes with spaces and empty names", () => {
  assert.equal(initial("  rod"), "R");
  assert.equal(initial(""), "?");
  assert.equal(initial("🏝️ Bali"), "🏝️");
});
