import { test } from "node:test";
import assert from "node:assert/strict";
import { inviteCode } from "./invite.ts";

test("a pasted link or code gives the invite code", () => {
  for (const s of ["https://x.app/join#0a1b2c3d4e5f", " https://x.app/join/0a1b2c3d4e5f ", "Join our trip! https://x.app/join#0a1b2c3d4e5f see you", "0a1b2c3d4e5f"])
    assert.equal(inviteCode(s), "0a1b2c3d4e5f", s);
});
test("anything else is refused", () => {
  for (const s of ["", "hello", "https://x.app/trip/123", "https://x.app/join#access_token=abc", "two words here"]) assert.equal(inviteCode(s), null, s);
});

test("a kept code lasts a day", async () => {
  const { keepInvite, keptInvite, dropInvite } = await import("./invite.ts");
  const m = new Map<string, string>();
  const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  keepInvite(s, "abc123", 1000);
  assert.equal(keptInvite(s, 1000 + 3600_000), "abc123");
  assert.equal(keptInvite(s, 1000 + 864e5), null);
  dropInvite(s); assert.equal(keptInvite(s, 1000), null);
});
