import test from "node:test";
import assert from "node:assert/strict";
import { buildEvents, myRefs, rememberMine } from "./activity.ts";

const base = { meId: "m1", myUid: "u1", byUid: (u: string) => (u === "u1" ? "Ana" : "Ben"), byMember: (m: string) => (m === "m1" ? "Ana" : "Ben"), money: (c: number) => `$${c / 100}` };
const x = (o: object) => ({ id: "e1", root_id: null, created_at: "2026-01-01T10:00:00Z", created_by: "u1", deleted_at: null, description: "Dinner", ...o });

test("adds, edits, removals, payments and comments all show, newest first", () => {
  const ev = buildEvents({
    ...base,
    expenses: [
      x({ deleted_at: "2026-01-02T10:00:00Z" }), x({ id: "e2", root_id: "e1", created_at: "2026-01-02T10:00:00Z", created_by: "u2" }), // edited by Ben
      x({ id: "e3", description: "Taxi", created_at: "2026-01-03T10:00:00Z", deleted_at: "2026-01-04T10:00:00Z" }), // removed
    ],
    settlements: [{ from_member: "m2", to_member: "m1", cents: 500, created_at: "2026-01-05T10:00:00Z" }],
    comments: [{ member_id: "m1", body: "thanks", created_at: "2026-01-06T10:00:00Z" }],
  });
  assert.equal(ev[0].text, 'Ana commented: "thanks"');
  assert.equal(ev[0].mine, true);
  assert.equal(ev[1].text, "Ben paid Ana $5");
  assert.ok(ev.some((e) => e.text === 'Ben edited "Dinner"' && !e.mine));
  assert.ok(ev.some((e) => e.text === '"Taxi" was removed' && !e.mine));
  assert.deepEqual(ev.map((e) => e.at), [...ev.map((e) => e.at)].sort().reverse());
});

test("a payment this phone recorded is mine even when the other person paid", () => {
  const pay = { from_member: "m2", to_member: "m1", cents: 500, created_at: "2026-01-05T10:00:00Z", client_ref: "r1" };
  const mineOf = (refs: string[]) => buildEvents({ ...base, expenses: [], comments: [], settlements: [pay], myRefs: refs })[0].mine;
  assert.equal(mineOf(["r1"]), true);
  assert.equal(mineOf([]), false);
});

test("an expense this phone removed isn't reported back to it, and the saved list stays short", () => {
  const gone = x({ deleted_at: "2026-01-02T10:00:00Z" });
  const kept = new Map<string, string>();
  const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  for (let i = 0; i < 60; i++) rememberMine(store, "t1", `r${i}`);
  rememberMine(store, "t1", "e1");
  assert.equal(myRefs(store, "t1").length, 50);
  assert.equal(buildEvents({ ...base, expenses: [gone], settlements: [], comments: [], myRefs: myRefs(store, "t1") }).find((e) => e.text === '"Dinner" was removed')!.mine, true);
  assert.deepEqual(myRefs({ ...store, getItem: () => "not json" }, "t1"), []);
});

test("removed comments stay hidden, undone payments say so, and an edit is added only once", () => {
  const ev = buildEvents({
    ...base,
    expenses: [x({ deleted_at: "2026-01-02T10:00:00Z" }), x({ id: "e2", root_id: "e1", created_at: "2026-01-02T10:00:00Z" })],
    settlements: [{ from_member: "m2", to_member: "m1", cents: 500, created_at: "2026-01-05T10:00:00Z", undone_at: "2026-01-06T10:00:00Z" }],
    comments: [{ member_id: "m1", body: "oops", created_at: "2026-01-03T10:00:00Z", removed_at: "2026-01-04T10:00:00Z" }],
  });
  assert.deepEqual(ev.map((e) => e.text), ['Undone: Ben paid Ana $5', 'Ben paid Ana $5', 'Ana edited "Dinner"', 'Ana added "Dinner"']);
});

test("a removal names who did it, and an edited expense whose first version isn't loaded isn't 'added' again", () => {
  const ev = buildEvents({ ...base, settlements: [], comments: [], expenses: [
    x({ id: "e3", description: "Taxi", deleted_at: "2026-01-04T10:00:00Z", deleted_by: "u2" }),
    x({ id: "e2", root_id: "gone", created_at: "2026-01-02T10:00:00Z" }),
  ] });
  assert.deepEqual(ev.map((e) => [e.text, e.mine]), [['Ben removed "Taxi"', false], ['Ana added "Taxi"', true]]);
});
