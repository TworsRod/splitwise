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

test("a receipt shared into the app is attached to a new expense", async ({ browser }) => {
  const fake = newFake();
  const ctx = await browser.newContext();
  await installFake(ctx, fake, { id: "u-rod" });
  const page = await ctx.newPage();
  await page.goto("/");
  await page.getByRole("button", { name: "New trip" }).click();
  await page.getByLabel("Trip name").fill("Bali");
  await page.getByLabel("Your name").fill("Rod");
  await page.getByRole("button", { name: "Create trip" }).click();
  await expect(page.getByRole("heading", { name: /Bali/ })).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // what Android does when you pick this app in the Share menu: a POST with the photo
  await page.evaluate(async () => {
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const body = new FormData();
    body.append("receipt", new File([png], "receipt.png", { type: "image/png" }));
    await fetch("/share-target", { method: "POST", body });
  });
  expect(await page.evaluate(async () => (await (await caches.open("shared-receipt")).keys()).length)).toBe(1);
  await page.goto("/?go=add");
  await expect(page.getByLabel("What for?")).toBeVisible();
  await page.getByLabel("Amount", { exact: true }).fill("12");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText(/photo attached/)).toBeVisible();
});
