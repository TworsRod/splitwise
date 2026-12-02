import { test, expect } from "@playwright/test";
import { installFake, newFake } from "./fake";

test("the app opens with no signal once it has been visited (service worker keeps the start page and its files)", async ({ browser }) => {
  const ctx = await browser.newContext(); // service workers allowed here, unlike the other tests
  await installFake(ctx, newFake(), { id: "u-rod" });
  const page = await ctx.newPage();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  // wait for the worker to take over and for the page and its files to be saved
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(async () => { const ks = await caches.keys(); return ks.length ? (await (await caches.open(ks[0])).keys()).length : 0; })).toBeGreaterThan(5);
  await ctx.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
});
