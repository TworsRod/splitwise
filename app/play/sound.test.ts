import test from "node:test";
import assert from "node:assert/strict";
import { hz, MELODY, PROGRESSION } from "./sound.ts";

const TRIADS: Record<string, number[]> = { F: [5, 9, 0], Dm: [2, 5, 9], Bb: [10, 2, 5], C: [0, 4, 7] }; // pitch classes: F A C, D F A, Bb D F, C E G
const pc = (m: number) => m % 12;

test("note frequencies follow equal temperament", () => {
  assert.equal(hz(69), 440);
  assert.ok(Math.abs(hz(60) - 261.626) < 0.01); // middle C
  assert.ok(Math.abs(hz(53) - 174.614) < 0.01); // F3
});

test("every pad, bass, arpeggio and melody note belongs to its chord", () => {
  PROGRESSION.forEach((c, i) => {
    const ok = new Set(TRIADS[c.name]);
    assert.ok(c.pad.every((m) => ok.has(pc(m))), `${c.name} pad`);
    assert.ok(ok.has(pc(c.bass)), `${c.name} bass`);
    assert.ok(c.arp.every((m) => ok.has(pc(m))), `${c.name} arpeggio`);
    assert.equal(new Set(c.pad.map(pc)).size, 3, `${c.name} pad has all three notes of the triad`);
    [i, i + 4].forEach((bar) => assert.ok(MELODY[bar].every((m) => ok.has(pc(m))), `${c.name} melody bar ${bar + 1}`));
  });
});
