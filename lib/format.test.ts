import test from "node:test";
import assert from "node:assert/strict";
import { rateSources } from "./format.ts";

test("rate sources: today's rate uses 'latest', past dates are pinned, and VND is looked up outside Frankfurter first", () => {
  const today = "2026-12-02";
  const now = rateSources("VND", "SGD", undefined, today);
  assert.match(now[0].url, /currency-api@latest\/v1\/currencies\/vnd\.json$/);
  assert.match(rateSources("VND", "SGD", "2026-11-20", today)[0].url, /currency-api@2026-11-20\//);
  assert.match(rateSources("VND", "SGD", "2027-01-05", today)[0].url, /@latest/); // a future date can't have a rate yet
  assert.equal(now[0].pick({ vnd: { sgd: 0.0000497 } } as never), 0.0000497);
  assert.equal(now[2].pick({ rates: { SGD: 1.3 } } as never), 1.3);
  assert.match(now[2].url, /frankfurter/);
});
