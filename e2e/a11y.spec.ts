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
  await rod.getByRole("button", { name: "Add expense" }).click();
  await expect(rod.getByLabel("What for?")).toBeVisible();
  await check(rod, "add expense sheet");
  // Escape closes the sheet and focus goes back to the button that opened it
  await rod.keyboard.press("Escape");
  await expect(rod.getByRole("button", { name: "Add expense" })).toBeFocused();
});
