import { test } from "node:test";
import assert from "node:assert/strict";
import { worthReporting } from "./errorReport.ts";

test("real errors are reported once each", () => {
  const seen = new Set<string>();
  assert.equal(worthReporting("Cannot read properties of undefined", seen), true);
  assert.equal(worthReporting("Cannot read properties of undefined", seen), false);
});
test("connection noise and blanks are skipped", () => {
  const seen = new Set<string>();
  for (const m of ["Failed to fetch", "Load failed", "ResizeObserver loop completed", "Script error.", "", undefined]) assert.equal(worthReporting(m, seen), false);
});
test("at most a few per visit", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 5; i++) worthReporting(`bug ${i}`, seen);
  assert.equal(worthReporting("bug 6", seen), false);
});
