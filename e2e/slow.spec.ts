import { test, expect, type Browser } from "@playwright/test";
import { installFake, newFake, type Fake } from "./fake";

// Slow connections: nothing may blink out, double up or be sent twice while the phone waits.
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

test("a new expense stays on screen the whole time it is being sent", async ({ browser }) => {
  const f = seed(); const p = await open(browser, f);
  f.delay = 1200;
  await p.getByRole("button", { name: "Add expense" }).click();
  for (const d of "12") await p.getByRole("button", { name: `Digit ${d}` }).click();
  await p.getByRole("button", { name: /^Save now/ }).click();
  await expect(p.getByRole("dialog")).toHaveCount(0);
  await expect(p.getByText("across 3 expenses")).toBeVisible();
  // watched in the page every frame, so a blink can't slip between two checks
  const gone = await p.evaluate(() => new Promise<boolean>((done) => {
    let missed = false; const end = performance.now() + 6000;
    const look = () => { if (!document.querySelector("main")!.innerText.includes("across 3 expenses")) missed = true; if (performance.now() < end) requestAnimationFrame(look); else done(missed); };
    look();
  }));
  expect(gone).toBe(false);
  expect(f.tables.expenses).toHaveLength(3);
});

test("tapping Add twice on a slow connection adds one person", async ({ browser }) => {
  const f = seed(); const p = await open(browser, f);
  await p.getByRole("button", { name: "More", exact: true }).click();
  await p.getByRole("button", { name: /^Add someone who hasn/ }).click();
  await p.getByPlaceholder(/name/i).fill("Cal");
  f.delay = 800;
  await p.getByRole("button", { name: "Add", exact: true }).dblclick();
  await p.waitForTimeout(2500);
  expect(f.tables.members.filter((m) => m.name === "Cal")).toHaveLength(1);
});

test("an expense the server saved but never answered for is counted once", async ({ browser }) => {
  const f = seed(); const p = await open(browser, f);
  await p.getByRole("button", { name: "Add expense" }).click();
  for (const d of "12") await p.getByRole("button", { name: `Digit ${d}` }).click();
  f.lose = "save_expense_v4"; // saved on the server, the reply is lost, so it also stays waiting on the phone
  await p.getByRole("button", { name: /^Save now/ }).click();
  await expect.poll(() => f.tables.expenses.length).toBe(3);
  await p.reload();
  await expect(p.getByText("across 3 expenses")).toBeVisible();
});

test("going back to the trip list on a slow connection never says there are no trips", async ({ browser }) => {
  const f = seed(); const p = await open(browser, f);
  f.delay = 1500;
  await p.getByRole("link", { name: "Back to my trips" }).click();
  await expect(p.getByRole("heading", { name: "Trips", exact: true })).toBeVisible();
  await p.waitForTimeout(600); // before the list has answered
  // counted once, not retried: it must be right at this moment
  expect(await p.getByText("No trips yet").count()).toBe(0);
  expect(await p.getByRole("button", { name: "Try a sample trip" }).count()).toBe(0);
  await expect(p.getByRole("link", { name: /Hanoi/ })).toBeVisible();
});

test("with a saved list, going back shows it at once", async ({ browser }) => {
  const f = seed(); const p = await open(browser, f);
  await p.getByRole("link", { name: "Back to my trips" }).click();
  await p.getByRole("link", { name: /Hanoi/ }).click();
  await expect(p.getByRole("heading", { name: "Hanoi" })).toBeVisible();
  f.delay = 3000;
  await p.getByRole("link", { name: "Back to my trips" }).click();
  await expect(p.getByRole("link", { name: /Hanoi/ })).toBeVisible({ timeout: 2000 });
});

test("the trip summary with no signal says so and offers a way back", async ({ browser }) => {
  const f = seed(); const p = await open(browser, f);
  await p.getByRole("button", { name: "More", exact: true }).click();
  await p.getByText("Export, photos and archive").click();
  f.offline = true;
  await p.getByRole("link", { name: /^Trip summary/ }).click();
  await expect(p.getByText("No connection")).toBeVisible({ timeout: 15_000 }); // the database library retries first
  await p.getByRole("link", { name: "← Back" }).click();
  await expect(p.getByRole("heading", { name: "Hanoi" })).toBeVisible();
});

test("a receipt that can't be opened says why", async ({ browser }) => {
  const f = seed(); f.tables.expenses[1].receipt_paths = ["t1/a.jpg"];
  const p = await open(browser, f);
  await p.getByRole("button", { name: "Expenses", exact: true }).click();
  await p.getByText("Meal 1").click();
  f.offline = true;
  await p.getByRole("button", { name: "Receipt", exact: true }).click();
  await expect(p.getByText("Couldn't open the receipt")).toBeVisible();
});
