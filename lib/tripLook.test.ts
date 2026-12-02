import { test } from "node:test";
import assert from "node:assert/strict";
import { clampDay, coverColour, dateRange, parseTag, tripDay } from "./tripLook.ts";

test("a new expense's date stays inside the trip", () => {
  assert.equal(clampDay("2026-12-02", null, null), "2026-12-02");
  assert.equal(clampDay("2026-12-02", "2026-12-10", "2026-12-15"), "2026-12-10");
  assert.equal(clampDay("2026-12-20", "2026-12-10", "2026-12-15"), "2026-12-15");
  assert.equal(clampDay("2026-12-12", "2026-12-10", "2026-12-15"), "2026-12-12");
});
test("day of the trip counts from 1", () => {
  assert.equal(tripDay("2026-12-10", "2026-12-10"), 1);
  assert.equal(tripDay("2026-12-12", "2026-12-10"), 3);
  assert.equal(tripDay("2026-12-09", "2026-12-10"), null);
  assert.equal(tripDay("2026-12-12", null), null);
});
test("date ranges read naturally", () => {
  assert.equal(dateRange("2026-12-03", "2026-12-09"), "3–9 Dec 2026");
  assert.equal(dateRange("2026-11-30", "2026-12-04"), "30 Nov – 4 Dec 2026");
  assert.equal(dateRange("2026-12-28", "2027-01-03"), "28 Dec 2026 – 3 Jan 2027");
  assert.equal(dateRange("2026-12-03", null), "3 Dec 2026");
  assert.equal(dateRange(null, null), "");
});
test("tags are trimmed, capped and not repeated", () => {
  assert.deepEqual(parseTag("  Day trip ", []), ["Day trip"]);
  assert.deepEqual(parseTag("day TRIP", ["Day trip"]), ["Day trip"]);
  assert.deepEqual(parseTag("", ["a"]), ["a"]);
  assert.equal(parseTag("x".repeat(40), [])[0].length, 30);
  assert.equal(parseTag("sixth", ["1", "2", "3", "4", "5"]).length, 5);
});
test("cover colour", () => {
  assert.equal(coverColour(null), undefined);
  assert.equal(coverColour(200), "hsl(200 55% 36%)");
});
