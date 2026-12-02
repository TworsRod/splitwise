import test from "node:test";
import assert from "node:assert/strict";
import { activeCount, filterExpenses, noFilters } from "./filter.ts";

const row = (description: string, paid_by: string, cents: number, spent_on: string, category = "food", shares = ["a", "b"]) =>
  ({ description, note: null, category, paid_by, currency: "SGD", spent_on, amount_trip_cents: cents, expense_shares: shares.map((member_id) => ({ member_id })) });
const rows = [row("Lunch", "a", 1500, "2026-12-01"), row("Taxi", "b", 4000, "2026-12-03", "transport"), row("Hotel", "a", 30000, "2026-12-05", "stay", ["a"])];
const ctx = { meId: "a", cur: "SGD", name: (id: string) => id };

test("no filters returns everything in order", () => assert.deepEqual(filterExpenses(rows, noFilters, ctx).map((r) => r.description), ["Lunch", "Taxi", "Hotel"]));
test("date range includes both ends", () => assert.deepEqual(filterExpenses(rows, { ...noFilters, from: "2026-12-03", to: "2026-12-05" }, ctx).map((r) => r.description), ["Taxi", "Hotel"]));
test("amount range is in the trip currency", () => assert.deepEqual(filterExpenses(rows, { ...noFilters, min: "20", max: "100" }, ctx).map((r) => r.description), ["Taxi"]));
test("paid by me", () => assert.deepEqual(filterExpenses(rows, { ...noFilters, mine: true }, ctx).map((r) => r.description), ["Lunch", "Hotel"]));
test("sort by biggest and oldest", () => {
  assert.deepEqual(filterExpenses(rows, { ...noFilters, sort: "big" }, ctx).map((r) => r.description), ["Hotel", "Taxi", "Lunch"]);
  assert.deepEqual(filterExpenses([...rows].reverse(), { ...noFilters, sort: "old" }, ctx).map((r) => r.description), ["Lunch", "Taxi", "Hotel"]);
});
test("filters combine and are counted", () => {
  const f = { ...noFilters, cat: "stay", mine: true, sort: "big" as const };
  assert.deepEqual(filterExpenses(rows, f, ctx).map((r) => r.description), ["Hotel"]);
  assert.equal(activeCount(f), 2);
});
test("a person filter matches payer or participant", () => assert.deepEqual(filterExpenses(rows, { ...noFilters, who: "b" }, ctx).map((r) => r.description), ["Lunch", "Taxi"]));
test("tag filter and paid-by-me with several payers", () => {
  const r = [{ description: "A", note: null, category: "food", paid_by: "x", currency: "SGD", spent_on: "2026-12-01", amount_trip_cents: 100, expense_shares: [], tags: ["Day trip"], expense_payers: [{ member_id: "a" }, { member_id: "x" }] },
    { description: "B", note: null, category: "food", paid_by: "x", currency: "SGD", spent_on: "2026-12-01", amount_trip_cents: 100, expense_shares: [], tags: [] }];
  assert.deepEqual(filterExpenses(r, { ...noFilters, tag: "Day trip" }, ctx).map((x) => x.description), ["A"]);
  assert.deepEqual(filterExpenses(r, { ...noFilters, mine: true }, ctx).map((x) => x.description), ["A"]);
});
