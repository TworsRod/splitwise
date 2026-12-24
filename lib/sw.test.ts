import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Runs the service worker's page handler against a pretend network and cache.
function load(net: () => Promise<Response>, stored: Record<string, Response>, path = "/trip/1", mode = "navigate") {
  const listeners: Record<string, (e: unknown) => void> = {};
  const timers: (() => void)[] = [];
  const put: string[] = [];
  const cache = { put: async (r: { url: string }) => void put.push(r.url), match: async (r: { url: string } | string) => stored[typeof r === "string" ? r : r.url] };
  new Function("self", "caches", "fetch", "setTimeout", readFileSync("sw/sw.template.js", "utf8"))(
    { addEventListener: (n: string, f: (e: unknown) => void) => (listeners[n] = f), location: { origin: "https://app.test" } },
    { open: async () => cache, match: cache.match }, net, (f: () => void) => timers.push(f));
  let answer!: Promise<Response>, saving!: Promise<unknown>;
  listeners.fetch({ request: { url: `https://app.test${path}`, method: "GET", mode, headers: new Headers() },
    respondWith: (p: Promise<Response>) => (answer = p), waitUntil: (p: Promise<unknown>) => (saving = p) });
  return { answer, saving, timers, put };
}
const text = async (r: Promise<Response>) => (await r).text();

test("a quick network answer is used and saved", async () => {
  const w = load(async () => new Response("fresh"), { "https://app.test/trip/1": new Response("old") });
  assert.equal(await text(w.answer), "fresh");
  await w.saving;
  assert.deepEqual(w.put, ["https://app.test/trip/1"]);
});
test("a network that hangs gives way to the saved page", async () => {
  const w = load(() => new Promise(() => {}), { "https://app.test/trip/1": new Response("old") });
  w.timers.forEach((f) => f());
  assert.equal(await text(w.answer), "old");
});
test("a slow network with nothing saved is still waited for, not swapped for the start page", async () => {
  let arrive!: (r: Response) => void;
  const w = load(() => new Promise((r) => (arrive = r)), { "/": new Response("home") });
  w.timers.forEach((f) => f());
  setImmediate(() => arrive(new Response("late")));
  assert.equal(await text(w.answer), "late");
});
test("no signal falls back to the saved page, then the start page", async () => {
  const off = () => Promise.reject(new TypeError("Failed to fetch"));
  assert.equal(await text(load(off, { "https://app.test/trip/1": new Response("old") }).answer), "old");
  assert.equal(await text(load(off, { "/": new Response("home") }).answer), "home");
});
test("the receipt scanner's files are fetched once, then served from the phone", async () => {
  const off = () => Promise.reject(new TypeError("Failed to fetch"));
  const saved = { "https://app.test/tesseract/worker.min.js": new Response("engine") };
  assert.equal(await text(load(off, saved, "/tesseract/worker.min.js", "same-origin").answer), "engine");
  const first = load(async () => new Response("engine"), {}, "/tesseract/worker.min.js", "same-origin");
  assert.equal(await text(first.answer), "engine");
  assert.deepEqual(first.put, ["https://app.test/tesseract/worker.min.js"]);
});
