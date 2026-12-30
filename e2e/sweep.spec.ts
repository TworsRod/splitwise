import { test, expect, type Browser } from "@playwright/test";
import { installFake, newFake, type Fake } from "./fake";

// The 13 fixes from the second sweep of 30 December.
function seed(): Fake {
  const f = newFake(); const T = f.tables;
  T.trips.push({ id: "t1", name: "Hanoi", currency: "SGD", invite_code: "codehanoi", archived_at: null, budget_cents: null, local_currency: null, local_rate: null, owner_user: "u-rod", locked_at: null, start_on: "2026-12-20", end_on: "2026-12-27", emoji: null, hue: null, custom_categories: [] });
  [["Rod", "u-rod"], ["Ana", "u-ana"], ["Ben", "u-ben"], ["Dee", "u-dee"]].forEach(([name, u], i) => T.members.push({ id: `m${i}`, trip_id: "t1", user_id: u, name, is_placeholder: false, removed_at: i === 3 ? "2026-12-10T00:00:00Z" : null, paynow: null, created_at: `2026-12-0${i + 1}T00:00:00Z` }));
  ["2026-12-20", "2026-12-22"].forEach((d, i) => T.expenses.push({ id: `e${i}`, trip_id: "t1", description: `Meal ${i}`, paid_by: "m0", amount_cents: 9000, currency: "SGD", rate: 1, amount_trip_cents: 9000, split_mode: "equal", spent_on: d, created_at: `${d}T10:00:00Z`, category: "food", note: null, items: null, root_id: null, recurring_id: null, created_by: "u-rod", deleted_at: null, receipt_path: null, receipt_paths: [], tags: [], expense_payers: [], expense_shares: [0, 1, 2].map((n) => ({ member_id: `m${n}`, cents: 3000 })) }));
  return f;
}
async function open(browser: Browser, f: Fake, uid = "u-ana") {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => localStorage.setItem("tour:done", "1"));
  await installFake(ctx, f, { id: uid });
  const p = await ctx.newPage(); await p.goto("/trip/t1");
  await expect(p.getByRole("heading", { name: "Hanoi" })).toBeVisible();
  return p;
}

test("the other-currency list closes when you tap outside it", async ({ browser }) => {
  const p = await open(browser, seed());
  await p.getByText("Options").click();
  await p.getByRole("button", { name: /^Other currency/ }).click();
  await p.mouse.click(195, 20);
  await expect(p.getByRole("dialog", { name: "Other currency" })).toHaveCount(0);
});

test("payments: a zero amount says why, edit cancels, undo asks first", async ({ browser }) => {
  const f = seed(); const p = await open(browser, f);
  await p.getByRole("button", { name: "Mark paid" }).first().click();
  await p.getByLabel("Amount paid").fill("0");
  await p.getByRole("button", { name: "Confirm" }).click();
  await expect(p.getByText("Enter an amount above zero.")).toBeVisible();
  await p.getByLabel("Amount paid").fill("30");
  await p.getByRole("button", { name: "Confirm" }).click();
  await p.getByRole("button", { name: "Edit" }).click();
  await p.getByRole("button", { name: "Cancel" }).click();
  await expect(p.getByLabel("Amount", { exact: true })).toHaveCount(0);
  await p.getByRole("button", { name: "Undo" }).click();
  await expect(p.getByRole("dialog")).toContainText("goes back to being owed");
  expect(f.rpcCalls).not.toContain("undo_settlement");
  await p.getByRole("button", { name: "Undo payment" }).click();
  await expect.poll(() => f.rpcCalls).toContain("undo_settlement");
});

test("a typed expense isn't thrown away without asking", async ({ browser }) => {
  const p = await open(browser, seed());
  const add = p.getByRole("button", { name: "Add expense" });
  const sheet = p.getByRole("dialog", { name: "Add expense" });
  await add.click(); await p.mouse.click(195, 15);
  await expect(sheet).toHaveCount(0); // nothing typed: closes at once
  await add.click();
  await p.getByRole("button", { name: "Digit 5" }).click();
  await p.mouse.click(195, 15);
  await p.getByRole("button", { name: "Cancel" }).click();
  await expect(p.getByLabel("Amount", { exact: true })).toHaveValue("5");
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Discard" }).click();
  await expect(sheet).toHaveCount(0);
});

test("a locked trip can't be copied into, and only the creator sees creator buttons", async ({ browser }) => {
  const p = await open(browser, seed());
  await p.getByRole("button", { name: "More" }).click();
  await p.getByText(/^People \(/).click();
  await expect(p.getByRole("button", { name: "Remove", exact: true })).toHaveCount(0);
  await expect(p.getByRole("button", { name: "Leave" })).toBeVisible();
  await expect(p.getByRole("button", { name: "New invite link" })).toHaveCount(0);
  await p.getByText("Trip settings").click();
  await expect(p.getByRole("button", { name: "Lock trip" })).toHaveCount(0);
  await expect(p.getByRole("button", { name: "Save trip" })).toHaveCount(0);
  await p.getByText("Export, photos and archive").click();
  await expect(p.getByRole("button", { name: "Archive trip" })).toHaveCount(0);

  const f = seed(); f.tables.trips[0].locked_at = "2026-12-28T00:00:00Z";
  const rod = await open(browser, f, "u-rod");
  await rod.getByRole("button", { name: "Expenses" }).click();
  await rod.getByText("Meal 1").click();
  await expect(rod.getByRole("button", { name: "Duplicate" })).toBeDisabled();
  await rod.getByRole("button", { name: "More" }).click();
  await rod.getByText("Trip settings").click();
  await expect(rod.getByRole("button", { name: "Unlock trip" })).toBeVisible();
});

test("the printed summary and Insights agree, and people who left aren't listed at zero", async ({ browser }) => {
  const p = await open(browser, seed());
  await p.getByRole("button", { name: "Insights" }).click();
  await expect(p.getByText("Average over 8 days")).toBeVisible();
  await expect(p.locator("main")).not.toContainText("Dee");
  await p.goto("/trip/t1/summary");
  await expect(p.getByText("About SGD 22.50 a day, averaged over 8 days")).toBeVisible();
  await expect(p.getByText("20–27 Dec 2026")).toBeVisible();
});

test("quick split makes one trip however often the button is tapped", async ({ browser }) => {
  const f = newFake(); const ctx = await browser.newContext({ serviceWorkers: "block" });
  await installFake(ctx, f, { id: "u-rod" }); const p = await ctx.newPage(); await p.goto("/");
  await p.getByRole("button", { name: "New trip" }).click();
  await p.getByRole("button", { name: "Quick split with one friend" }).click();
  await p.getByLabel("Your name").last().fill("Rod"); await p.getByLabel("Friend's name").fill("Ana");
  f.delay = 400;
  const b = p.getByRole("button", { name: "Start tab" }); await b.click();
  await expect(b).toBeDisabled();
  await p.waitForURL(/\/trip\//);
  expect(f.tables.trips).toHaveLength(1);
});

test("PayNow, file names and older activity", async ({ browser }) => {
  const f = seed(); f.tables.trips[0].name = "Đà Nẵng";
  for (let i = 2; i < 70; i++) f.tables.expenses.push({ ...f.tables.expenses[0], id: `e${i}`, description: `Snack ${i}` });
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  await ctx.addInitScript(() => localStorage.setItem("tour:done", "1"));
  await installFake(ctx, f, { id: "u-ana" });
  const p = await ctx.newPage(); await p.goto("/trip/t1");
  await p.getByRole("button", { name: "Activity" }).click();
  const rows = p.locator("main li", { hasText: "added" });
  await expect(rows).toHaveCount(60);
  await p.getByRole("button", { name: "Show more" }).click();
  await expect(rows).toHaveCount(70);

  await p.getByRole("button", { name: "More", exact: true }).click();
  await p.getByText("Notifications and PayNow").click();
  const box = p.getByLabel("My PayNow mobile number");
  await box.fill("12345678");
  await p.getByRole("button", { name: "Save number" }).click();
  await expect(p.getByRole("alert").filter({ hasText: "Singapore mobile" })).toBeVisible();
  await box.fill("9123-4567");
  await p.getByRole("button", { name: "Save number" }).click();
  await expect.poll(() => f.args?.set_my_paynow?.p_value).toBe("91234567");

  await p.getByText("Export, photos and archive").click();
  const file = p.waitForEvent("download");
  await p.getByRole("button", { name: "Download as CSV" }).click();
  expect((await file).suggestedFilename().normalize()).toBe("Đà_Nẵng.csv");
});
