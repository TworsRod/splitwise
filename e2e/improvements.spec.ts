import { test, expect, type Browser } from "@playwright/test";
import { installFake, newFake } from "./fake";

async function person(browser: Browser, fake: ReturnType<typeof newFake>, uid: string) {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  await installFake(ctx, fake, { id: uid });
  return ctx.newPage();
}
async function newTrip(browser: Browser, fake: ReturnType<typeof newFake>, destination?: string) {
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  if (destination) {
    await rod.getByRole("button", { name: /^Destination currency/ }).click();
    await rod.getByLabel("Search currencies").fill(destination);
    await rod.getByRole("button", { name: new RegExp(destination) }).first().click();
  }
  await rod.getByRole("button", { name: "Create trip" }).click();
  await expect(rod.getByRole("heading", { name: /Bali/ })).toBeVisible();
  return rod;
}

test("a pasted invite link joins, one tap saves, and a balance explains itself", async ({ browser }) => {
  const fake = newFake();
  const rod = await newTrip(browser, fake);
  const trip = fake.tables.trips[0];

  const ana = await person(browser, fake, "u-ana");
  await ana.goto("/");
  await ana.getByRole("button", { name: "New trip" }).click();
  await ana.getByLabel("Have an invite link? Paste it here").fill(`Join us! https://x.app/join#${trip.invite_code} see you`);
  await ana.getByRole("button", { name: "Open" }).click();
  await ana.waitForURL(/\/join/); // the New trip sheet has a "Your name" box too
  await ana.getByLabel("Your name").fill("Ana");
  await ana.getByRole("button", { name: "Join trip" }).click();
  await expect(ana.getByRole("region", { name: "Add to Home Screen" })).toBeVisible();
  await expect(ana).toHaveURL(/\/trip\/[^?#]+$/);

  // the usual split is right, so the first screen saves
  await ana.getByRole("button", { name: "Add expense" }).click();
  await ana.getByLabel("Amount", { exact: true }).fill("30");
  await ana.getByRole("button", { name: "Save now · paid by you, split 2 ways" }).click();
  await expect.poll(() => fake.tables.expenses.length).toBe(1);

  await expect(ana.getByText("Who pays next?")).toContainText("Rod");
  await ana.getByRole("button", { name: "See why" }).click();
  await expect(ana.getByRole("dialog", { name: "Your balance" })).toContainText("you paid SGD 30.00, your share SGD 15.00");
  await ana.getByRole("button", { name: "Close" }).click();

  // Rod is warned before logging the same amount again that day
  await rod.reload();
  await rod.getByRole("button", { name: "Add expense" }).click();
  await rod.getByLabel("Amount", { exact: true }).fill("30");
  await rod.getByRole("button", { name: /^Save now/ }).click();
  await expect(rod.getByRole("dialog").getByRole("alert")).toContainText("Ana already added");
  await rod.getByRole("button", { name: "Next" }).click(); // "Who paid" has no Add anyway button, so no warning either
  await expect(rod.getByRole("dialog").getByRole("alert")).toHaveCount(0);
  await rod.getByRole("button", { name: "Back" }).click();
  await rod.getByLabel("Amount", { exact: true }).fill("31"); // a different bill now: no warning left over
  await expect(rod.getByRole("dialog").getByRole("alert")).toHaveCount(0);
  await expect(rod.getByRole("button", { name: /^Save now/ })).toBeVisible();
  await rod.getByLabel("Amount", { exact: true }).fill("30");
  await rod.getByRole("button", { name: /^Add anyway · paid by/ }).click();
  await expect.poll(() => fake.tables.expenses.length).toBe(2);

  // when only one person is ticked, the one-tap button says whose bill it is
  await rod.getByRole("button", { name: "Add expense" }).click();
  await rod.getByLabel("Amount", { exact: true }).fill("9");
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("checkbox", { name: "Rod" }).uncheck();
  await rod.getByRole("button", { name: "Back" }).click();
  await rod.getByRole("button", { name: "Back" }).click();
  await expect(rod.getByRole("button", { name: "Save now · paid by you, all on Ana" })).toBeVisible();
});

test("an expense the server refuses stays on the phone until it is fixed", async ({ browser }) => {
  const fake = newFake();
  const rod = await newTrip(browser, fake);
  fake.refuse = "save_expense_v4";
  await rod.getByRole("button", { name: "Add expense" }).click();
  await rod.getByLabel("Amount", { exact: true }).fill("12");
  await rod.getByRole("button", { name: /^Save now/ }).click();
  const box = rod.getByRole("region", { name: "Not saved" });
  await expect(box).toContainText("this trip is locked");
  await expect(rod.getByText("No spending yet")).toBeVisible();

  await rod.reload(); // still there
  await expect(box).toContainText("Food");

  await box.getByRole("button", { name: "Edit" }).click();
  await expect(rod.getByRole("dialog", { name: "Fix expense" })).toBeVisible();
  await expect(rod.getByLabel("Amount", { exact: true })).toHaveValue("12");
  fake.refuse = undefined;
  await rod.getByRole("button", { name: /^Save now/ }).click();
  await expect.poll(() => fake.tables.expenses.length).toBe(1);
  await expect(box).toHaveCount(0);

  // saved, but a later step fails: the "Not saved" copy must still go, or Retry would add it twice
  fake.refuse = "save_expense_v4";
  await rod.getByRole("button", { name: "Add expense" }).click();
  await rod.getByLabel("Amount", { exact: true }).fill("7");
  await rod.getByRole("button", { name: /^Save now/ }).click();
  await box.getByRole("button", { name: "Edit" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByText("Note, tags, photos, repeat").click();
  await rod.getByLabel("Repeat").selectOption("weekly");
  fake.refuse = "make_recurring";
  await rod.getByRole("dialog").getByRole("button", { name: /^Save / }).click();
  await expect(rod.getByRole("dialog").getByRole("alert")).toContainText("Expense saved, but repeating failed");
  await expect(box).toHaveCount(0);
  await expect.poll(() => fake.tables.expenses.length).toBe(2);
});

test("one rate for the trip, and editing a repeat changes the whole series", async ({ browser }) => {
  const fake = newFake();
  const rod = await newTrip(browser, fake, "VND");

  await rod.getByRole("button", { name: "More", exact: true }).click();
  await rod.locator("summary", { hasText: "Trip settings" }).click();
  await rod.getByLabel("I changed (SGD)").fill("100");
  await rod.getByLabel("and got (VND)").fill("0");
  await rod.getByRole("button", { name: "Use this rate" }).click();
  await expect(rod.getByRole("alert").filter({ hasText: "numbers above zero" })).toBeVisible();
  await rod.getByLabel("and got (VND)").fill("2.000.000"); // dong has no cents: the dots group thousands
  await rod.getByRole("button", { name: "Use this rate" }).click();
  await expect.poll(() => fake.tables.trips[0].local_rate).toBe(0.00005);
  await expect(rod.getByText("In use: SGD 1 = VND 20,000.")).toBeVisible();

  await rod.getByRole("button", { name: "Add expense" }).click();
  await rod.getByLabel("Amount", { exact: true }).fill("100.000");
  await expect(rod.getByText("The trip's own rate.")).toBeVisible();
  await rod.getByRole("button", { name: /^Save now/ }).click();
  await expect.poll(() => fake.tables.expenses.length).toBe(1);
  expect(fake.tables.expenses[0].amount_cents).toBe(100000);

  const e = fake.tables.expenses[0];
  e.recurring_id = "r1";
  fake.tables.recurring_expenses.push({ id: "r1", trip_id: e.trip_id, description: e.description, frequency: "weekly", next_on: "2099-01-01", ends_on: null, stopped_at: null, amount_cents: e.amount_cents, currency: e.currency });
  await rod.reload();
  await rod.getByRole("button", { name: "More", exact: true }).click();
  await rod.locator("summary", { hasText: "Trip settings" }).click();
  await rod.getByRole("button", { name: "Edit the repeating Food" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await expect(rod.getByLabel("Change future repeats too")).toBeChecked();
  await rod.getByLabel("How often").selectOption("daily");
  await rod.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(() => fake.args?.update_recurring?.p_frequency).toBe("daily");

  // the edit made a second version, and History fetches both
  await rod.getByRole("button", { name: "Expenses", exact: true }).click();
  await rod.getByRole("button", { name: /Food/ }).first().click();
  await rod.getByRole("button", { name: /^History/ }).click();
  await expect(rod.getByRole("button", { name: "History (2)" })).toBeVisible();
});
