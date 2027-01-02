import { test } from "node:test";
import assert from "node:assert/strict";
import { forgetPhoneData, resumeTarget } from "./lastTrip.ts";

const trips = [{ id: "a", archived_at: null }, { id: "b", archived_at: "2026-01-01" }];
test("resumes the last trip", () => assert.equal(resumeTarget("a", trips), "/trip/a"));
test("stays home after pressing back", () => assert.equal(resumeTarget("home", trips), null));
test("skips archived, left or deleted trips", () => {
  assert.equal(resumeTarget("b", trips), null);
  assert.equal(resumeTarget("gone", trips), null);
  assert.equal(resumeTarget(null, trips), null);
});

test("signing out forgets saved trips but keeps the theme", () => {
  const m = new Map(["snap:1", "outbox:1", "homeTrips", "openedTrip", "myName", "theme", "tour:done"].map((k) => [k, "x"]));
  forgetPhoneData({ get length() { return m.size; }, key: (i: number) => [...m.keys()][i], removeItem: (k: string) => void m.delete(k) });
  assert.deepEqual([...m.keys()], ["theme", "tour:done"]);
});
