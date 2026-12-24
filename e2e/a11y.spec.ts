import { test, expect, type Browser } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { installFake, newFake } from "./fake";

async function person(browser: Browser, fake: ReturnType<typeof newFake>) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 } }); // phone-sized, the other tests run wide
  await installFake(ctx, fake, { id: "u-rod", anon: false });
  return ctx.newPage();
}
// only the problems that block people (serious/critical), in light and dark
async function check(page: import("@playwright/test").Page, label: string) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`), `${label} (${scheme})`).toEqual([]);
  }
}

test("no serious accessibility problems on home, a trip, and the add-expense sheet", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake);
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await expect(rod.getByRole("heading", { name: /Bali/ })).toBeVisible();
  await check(rod, "trip balances");
  // opened from the keyboard: Safari doesn't focus a button that is only tapped
  // TEMPORARY: log where focus goes, to see why WebKit doesn't give it back
  await rod.evaluate(() => {
    const w = window as unknown as { log: string[] }; w.log = [];
    const name = (e: Element | null) => (e ? `${e.tagName.toLowerCase()}[${e.getAttribute("aria-label") ?? e.getAttribute("placeholder") ?? (e.textContent ?? "").slice(0, 16)}]${e.isConnected ? "" : " gone"}` : "null");
    addEventListener("focusin", (e) => w.log.push(`in ${name(e.target as Element)}${(e.target as Element).tagName === "INPUT" ? ` :: ${(new Error().stack ?? "").split("\n").slice(1, 6).join(" < ")}` : ""}`), true);
    addEventListener("focusout", (e) => w.log.push(`out ${name(e.target as Element)}`), true);
    addEventListener("keydown", (e) => w.log.push(`key ${e.key} at ${name(document.activeElement)}`), true);
  });
  await rod.getByRole("button", { name: "Add expense" }).focus();
  await rod.keyboard.press("Enter");
  await expect(rod.getByLabel("What for?")).toBeVisible();
  await check(rod, "add expense sheet");
  // Escape closes the sheet and focus goes back to the button that opened it
  await rod.keyboard.press("Escape");
  await rod.waitForTimeout(500);
  console.log("focus log:", JSON.stringify(await rod.evaluate(() => ({ log: (window as unknown as { log: string[] }).log, dialogs: document.querySelectorAll('[role="dialog"]').length, now: document.activeElement?.tagName }))));
  await expect(rod.getByRole("button", { name: "Add expense" })).toBeFocused();
});

test("no serious accessibility problems with data: settle up, by-item form, insights, expenses, activity and More", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake);
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await expect(rod.getByRole("heading", { name: /Bali/ })).toBeVisible();
  const tid = fake.tables.trips[0].id;
  fake.tables.members.push({ id: "m-ana", trip_id: tid, user_id: "u-ana", name: "Ana", is_placeholder: false, created_at: new Date().toISOString(), removed_at: null, paynow: null });
  await rod.reload();
  await rod.getByRole("button", { name: "Add expense" }).click();
  await rod.getByLabel("What for?").fill("Dinner");
  await rod.getByLabel("Amount", { exact: true }).fill("26.14");
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: /By item/ }).click();
  await rod.getByLabel("Item price").fill("22");
  await check(rod, "by-item form");
  await rod.getByRole("button", { name: /^Save / }).click();
  await expect.poll(() => fake.tables.expenses.length).toBe(1);
  await check(rod, "balances with settle up");
  for (const tab of ["Expenses", "Insights", "Activity", "More"]) {
    await rod.getByRole("button", { name: tab, exact: true }).click();
    await check(rod, tab);
  }
});
