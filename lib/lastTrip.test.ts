import { test } from "node:test";
import assert from "node:assert/strict";
import { resumeTarget } from "./lastTrip.ts";

const trips = [{ id: "a", archived_at: null }, { id: "b", archived_at: "2026-01-01" }];
test("resumes the last trip", () => assert.equal(resumeTarget("a", trips), "/trip/a"));
test("stays home after pressing back", () => assert.equal(resumeTarget("home", trips), null));
test("skips archived, left or deleted trips", () => {
  assert.equal(resumeTarget("b", trips), null);
  assert.equal(resumeTarget("gone", trips), null);
  assert.equal(resumeTarget(null, trips), null);
});
