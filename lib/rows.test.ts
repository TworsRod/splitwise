import test from "node:test";
import assert from "node:assert/strict";
import { allRows } from "./rows.ts";

const server = (n: number, max = 1000) => {
  const calls: number[] = [];
  const data = Array.from({ length: n }, (_, i) => ({ id: `r${i}` }));
  return { calls, page: async (from: number, to: number) => { calls.push(from); return { data: data.slice(from, Math.min(to + 1, from + max)), error: null, count: n }; } };
};

test("reads every page, even when the server caps below the page size", async () => {
  for (const [n, max, pages] of [[0, 1000, 1], [3, 1000, 1], [1000, 1000, 1], [2350, 1000, 3], [120, 50, 3]]) {
    const s = server(n, max);
    assert.equal((await allRows(s.page)).data!.length, n);
    assert.equal(s.calls.length, pages);
  }
});
test("a row that arrives twice is counted once, and errors come through", async () => {
  let k = 0;
  const r = await allRows(async () => ({ data: k++ ? [{ id: "b" }, { id: "c" }] : [{ id: "a" }, { id: "b" }], error: null, count: 4 }));
  assert.deepEqual(r.data!.map((x) => x.id), ["a", "b", "c"]);
  assert.equal((await allRows(async () => ({ data: null, error: { message: "no" } }))).error!.message, "no");
});
