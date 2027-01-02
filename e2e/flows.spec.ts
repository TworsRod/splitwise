import { test, expect, type Browser } from "@playwright/test";
import { installFake, newFake } from "./fake";

async function person(browser: Browser, fake: ReturnType<typeof newFake>, uid: string, anon = false) {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  await installFake(ctx, fake, { id: uid, anon });
  return ctx.newPage();
}

test("create a trip, add a foreign-currency expense, a friend joins and everything settles", async ({ browser }) => {
  const fake = newFake();

  // Rod starts a trip with a destination currency
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Hanoi");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: /^Destination currency/ }).click();
  await rod.getByLabel("Search currencies").fill("dong");
  await rod.getByRole("button", { name: /VND/ }).first().click();
  await rod.getByRole("button", { name: "Create trip" }).click();
  await expect(rod.getByRole("heading", { name: /Hanoi/ })).toBeVisible();
  expect(fake.tables.trips[0].local_currency).toBe("VND");

  // the form opens in VND, with the rate filled in automatically
  await rod.getByRole("button", { name: "Add expense" }).click();
  await expect(rod.getByRole("button", { name: /^Currency: VND/ })).toBeVisible();
  await rod.getByLabel("What for?").fill("Pho dinner");
  await rod.getByLabel("Amount", { exact: true }).fill("500000");
  await expect(rod.getByLabel("Exchange rate")).toHaveValue("20000");
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: /^Save /  }).click();
  await rod.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(rod.getByText("Pho dinner").first()).toBeVisible();
  expect(fake.tables.expenses[0]).toMatchObject({ currency: "VND", amount_cents: 500000, amount_trip_cents: 2500 }); // S$25.00 at the test rate

  // a friend joins by invite link
  const code = fake.tables.trips[0].invite_code;
  const ana = await person(browser, fake, "u-ana");
  await ana.goto(`/join/${code}`);
  await ana.getByLabel("Your name").fill("Ana");
  await ana.getByRole("button", { name: "Join trip" }).click();
  await expect(ana.getByRole("heading", { name: /Hanoi/ })).toBeVisible();
  await ana.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(ana.getByText("Pho dinner").first()).toBeVisible();

  // Rod's expense is not yet split with Ana (she joined later), so add one she pays for both
  await ana.getByRole("button", { name: "Add expense" }).click();
  await ana.getByLabel("What for?").fill("Taxi");
  await ana.getByLabel("Amount", { exact: true }).fill("200000");
  await ana.getByRole("button", { name: "Next" }).click();
  await ana.getByRole("button", { name: "Next" }).click();
  await ana.getByRole("button", { name: /^Save /  }).click();
  await ana.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(ana.getByText("Taxi").first()).toBeVisible();
  expect(fake.tables.expenses).toHaveLength(2);

  // Rod reloads: he owes Ana S$5.00 (half of her S$10.00 taxi), and marks it paid
  await rod.reload();
  await rod.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(rod.getByText("Taxi").first()).toBeVisible();
  await rod.getByRole("button", { name: "Balances", exact: true }).click();
  await rod.getByRole("button", { name: "Mark paid" }).click(); // on his own payment card, nothing to open first
  await rod.getByRole("button", { name: "Confirm" }).click();
  await expect.poll(() => fake.tables.settlements.map((s) => s.cents)).toEqual([500]);
});

test("a visitor with only a temporary account can look but must sign in to add expenses", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await expect(rod.getByRole("heading", { name: /Bali/ })).toBeVisible();

  // in a phone browser there's no sign-in form, only how to add the app, and the link to paste there
  const browsing = await person(browser, fake, "u-browsing", true);
  await browsing.goto(`/join/${fake.tables.trips[0].invite_code}`);
  await expect(browsing.getByRole("region", { name: "Add the app to your Home Screen to sign in" })).toBeVisible();
  await expect(browsing.getByRole("button", { name: "Copy the invite link" })).toBeVisible();
  await expect(browsing.getByPlaceholder("you@example.com")).toHaveCount(0);
  await browsing.goto("/");
  await expect(browsing.getByRole("region", { name: "Add the app to your Home Screen to sign in" })).toBeVisible();
  await expect(browsing.getByPlaceholder("you@example.com")).toHaveCount(0);

  const visitor = await person(browser, fake, "u-visitor", true);
  await visitor.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true })); // opened from the Home Screen
  await visitor.goto(`/join/${fake.tables.trips[0].invite_code}`);
  await expect(visitor.getByText("First, sign in with your email")).toBeVisible();
  await expect(visitor.getByRole("button", { name: "Join trip" })).toHaveCount(0);

  // the Home Screen app can't use an emailed link, so a typed code signs it in
  await visitor.getByPlaceholder("you@example.com").fill("ana@example.com");
  await visitor.getByRole("button", { name: "Email me a code" }).click();
  await visitor.getByLabel("Code from your email").fill("000000");
  await visitor.getByRole("button", { name: "Sign in with code" }).click();
  await expect(visitor.getByText("That code didn't work")).toBeVisible();
  await visitor.getByLabel("Code from your email").fill("123456");
  await visitor.getByRole("button", { name: "Sign in with code" }).click();
  await expect(visitor.getByRole("button", { name: "Join trip" })).toBeVisible();
});

test("pulling down from the top shows the refresh hint and then reloads the trip", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await expect(rod.getByRole("heading", { name: /Bali/ })).toBeVisible();

  // a friend adds an expense behind Rod's back; Rod only sees it after pulling to refresh
  fake.tables.expenses.push({ id: "x1", trip_id: fake.tables.trips[0].id, description: "Surprise lunch", paid_by: fake.tables.members[0].id, amount_cents: 1000, currency: "SGD", rate: 1,
    amount_trip_cents: 1000, split_mode: "equal", spent_on: "2026-12-02", created_at: new Date().toISOString(), category: "food", note: null, items: null, root_id: null,
    recurring_id: null, created_by: "someone", deleted_at: null, receipt_path: null, expense_shares: [{ member_id: fake.tables.members[0].id, cents: 1000 }] });
  // a plain event carrying the finger position: WebKit won't let a test build a real Touch
  const touch = (type: string, y: number) => rod.evaluate(([t, yy]) => window.dispatchEvent(Object.assign(new Event(t as string), { touches: t === "touchend" ? [] : [{ clientY: yy }] })), [type, y]);
  await touch("touchstart", 100);
  await touch("touchmove", 260);
  await expect(rod.getByText("Release to refresh")).toBeVisible();
  await touch("touchend", 260);
  await rod.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(rod.getByText("Surprise lunch").first()).toBeVisible();
});

test("the on-screen number pad types the amount and a new expense shows up straight away", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await rod.getByRole("button", { name: "Add expense" }).click();
  for (const k of ["1", "2", "Decimal point", "5", "Delete last digit", "5", "0"]) await rod.getByRole("button", { name: k.length === 1 ? `Digit ${k}` : k }).click();
  await expect(rod.getByLabel("Amount", { exact: true })).toHaveValue("12.50");
  await rod.getByLabel("What for?").fill("Coffee");
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: /^Save /  }).click();
  await rod.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(rod.getByText("Coffee").first()).toBeVisible();
  await expect.poll(() => fake.tables.expenses.map((x) => x.amount_cents)).toEqual([1250]);
});

test("opening the app lands back in the last trip, or on home if you left it", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await expect(rod.getByRole("heading", { name: /Bali/ })).toBeVisible();

  // a fresh launch of the app goes straight back into the trip
  const relaunch = await rod.context().newPage();
  await relaunch.goto("/");
  await expect(relaunch).toHaveURL(/\/trip\//);

  // pressing back to the home list means the next launch opens home
  await relaunch.getByRole("link", { name: /back/i }).click();
  await expect(relaunch.getByRole("heading", { name: "Trips" })).toBeVisible();
  const again = await rod.context().newPage();
  await again.goto("/");
  await expect(again.getByRole("heading", { name: "Trips" })).toBeVisible();
  await expect(again).toHaveURL(/\/$/);
});

test("logging is quick: zeros key and commas for big currencies, category fills the title, quick picks, date shortcuts", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Hue");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await rod.getByRole("button", { name: "Add expense" }).click();

  // a category tap fills the title, a quick pick replaces it
  await rod.getByRole("button", { name: "Drinks" }).click();
  await expect(rod.getByLabel("What for?")).toHaveValue("Drinks");
  await rod.getByRole("button", { name: "Coffee", exact: true }).click();
  await expect(rod.getByLabel("What for?")).toHaveValue("Coffee");

  // a tap on the dim area above the currency list closes the list only, not the whole form
  await rod.getByRole("button", { name: /^Currency:/ }).click();
  await expect(rod.getByLabel("Search currencies")).toBeVisible();
  await rod.mouse.click(10, 10);
  await expect(rod.getByLabel("Search currencies")).toBeHidden();
  await expect(rod.getByLabel("What for?")).toHaveValue("Coffee");

  // a whole-number currency gets a zeros key, and the amount shows commas as you type
  await rod.getByRole("button", { name: /^Currency:/ }).click();
  await rod.getByLabel("Search currencies").fill("dong");
  await rod.getByRole("button", { name: /VND/ }).first().click();
  await rod.getByRole("button", { name: "Digit 4" }).click();
  await rod.getByRole("button", { name: "Add 000" }).click();
  await rod.getByRole("button", { name: "Add 000" }).click();
  await expect(rod.getByLabel("Amount", { exact: true })).toHaveValue("4,000,000");
  await expect(rod.getByText(/^≈ SGD/)).toBeVisible();

  // date shortcuts, then save; a blank title would fall back to the category
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Yesterday" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: /^Save / }).click();
  await expect.poll(() => fake.tables.expenses.map((x) => [x.description, x.amount_cents, x.currency])).toEqual([["Coffee", 4000000, "VND"]]);
  expect(fake.tables.expenses[0].spent_on).toBe(new Date(Date.now() - 864e5).toLocaleDateString("en-CA"));
});

test("the theme picker overrides the phone, and a Home Screen shortcut opens the add form", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  const errors: string[] = [];
  rod.on("pageerror", (e) => errors.push(e.message));
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await expect(rod.getByRole("heading", { name: /Bali/ })).toBeVisible();

  const thereAndBack = async () => {
    await rod.getByRole("link", { name: "Back to my trips" }).click();
    await expect(rod.getByRole("heading", { name: "Trips" })).toBeVisible();
    await rod.getByRole("link", { name: /Bali/ }).click();
    await expect(rod.getByRole("heading", { name: /Bali/ })).toBeVisible();
  };
  await rod.getByRole("button", { name: "More", exact: true }).click();
  await rod.locator("summary", { hasText: "Account" }).click();
  // WebKit on CI sometimes loses this first tap (likely the page still settling), so tap until it takes
  await expect(async () => {
    await rod.getByRole("radio", { name: "Dark" }).click();
    await expect(rod.locator("html")).toHaveAttribute("data-theme", "dark", { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
  // changing page after picking a theme used to crash: the app had removed a tag Next.js looks after
  await thereAndBack();
  await rod.reload();
  await expect(rod.locator("html")).toHaveAttribute("data-theme", "dark"); // remembered
  // the tag added before the page loads has to stay ours too: React took it over and removed it on the next page
  await thereAndBack();
  await expect(rod.locator("meta#theme-colour")).toHaveAttribute("content", "#060a08");
  await rod.reload();
  await rod.getByRole("button", { name: "More", exact: true }).click();
  await rod.locator("summary", { hasText: "Account" }).click();
  await rod.getByRole("radio", { name: "Light" }).click();
  await thereAndBack();
  await rod.getByRole("button", { name: "More", exact: true }).click();
  await rod.locator("summary", { hasText: "Account" }).click();
  await rod.getByRole("radio", { name: "Auto" }).click();
  await expect(rod.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  expect(errors).toEqual([]);

  // the "Add expense" shortcut lands on the form, and clears itself from the address
  const shortcut = await rod.context().newPage();
  await shortcut.goto("/?go=add");
  await expect(shortcut.getByLabel("What for?")).toBeVisible();
  await expect(shortcut).not.toHaveURL(/go=/);
  // ...also when the app was last left on the trip list
  await shortcut.goto("/");
  await expect(shortcut.getByRole("heading", { name: "Trips", exact: true })).toBeVisible();
  await expect.poll(() => shortcut.evaluate(() => localStorage.getItem("lastTrip"))).toBe("home");
  await shortcut.goto("/?go=add");
  await expect(shortcut.getByLabel("What for?")).toBeVisible();
});

test("duplicate an expense, filter the list, and see what an edit changed", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  for (const [what, amount] of [["Lunch", "15"], ["Taxi", "40"], ["Hotel", "300"], ["Snacks", "5"]]) {
    await rod.getByRole("button", { name: "Add expense" }).click();
    await rod.getByLabel("What for?").fill(what);
    await rod.getByLabel("Amount", { exact: true }).fill(amount);
    await rod.getByRole("button", { name: "Next" }).click();
    await rod.getByRole("button", { name: "Next" }).click();
    await rod.getByRole("button", { name: /^Save / }).click();
    await expect.poll(() => fake.tables.expenses.length).toBeGreaterThan(["Lunch", "Taxi", "Hotel", "Snacks"].indexOf(what));
  }
  await rod.getByRole("button", { name: "Expenses", exact: true }).click();

  // duplicate: opens a copy that saves as a new expense
  await rod.getByText("Taxi").first().click();
  await rod.getByRole("button", { name: "Duplicate" }).click();
  await expect(rod.getByRole("heading", { name: "Duplicate expense" })).toBeVisible();
  await expect(rod.getByLabel("What for?")).toHaveValue("Taxi");
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: /^Save / }).click();
  await expect.poll(() => fake.tables.expenses.filter((x) => x.description === "Taxi").length).toBe(2);

  // filters: an amount range, then sort by biggest
  await rod.getByRole("button", { name: /^Filters/ }).click();
  await rod.getByLabel(/Smallest/).fill("20");
  await expect(rod.getByText("Lunch", { exact: true })).toHaveCount(0);
  await expect(rod.getByText("Hotel").first()).toBeVisible();
  await rod.getByLabel("Sort").selectOption("big");
  await expect(rod.getByText("Hotel").first()).toBeVisible();
  await rod.getByRole("button", { name: "Clear all filters" }).click();
  await expect(rod.getByText("Lunch", { exact: true })).toBeVisible();

  // edit the lunch amount; History spells out the change
  await rod.getByText("Lunch", { exact: true }).click();
  await rod.getByRole("button", { name: "Edit" }).click();
  await rod.getByLabel("Amount", { exact: true }).fill("18");
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: /^Save / }).click();
  await rod.getByText("Lunch", { exact: true }).click();
  await rod.getByRole("button", { name: /^History/ }).click();
  await expect(rod.getByText(/Amount: 15\.00 SGD → 18\.00 SGD/)).toBeVisible();
});

test("who owes whom can be switched on, and everything can be downloaded as a backup", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await rod.getByRole("button", { name: "Add expense" }).click();
  await rod.getByLabel("What for?").fill("Dinner");
  await rod.getByLabel("Amount", { exact: true }).fill("30");
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: /^Save / }).click();
  await expect.poll(() => fake.tables.expenses.length).toBe(1);
  // nobody owes anyone with a single person, so the toggle only shows once there is a debt: put one in directly
  fake.tables.members.push({ id: "m-ana", trip_id: fake.tables.trips[0].id, user_id: "u-ana", name: "Ana", is_placeholder: false, created_at: new Date().toISOString(), removed_at: null, paynow: null });
  fake.tables.expenses[0].expense_shares.push({ member_id: "m-ana", cents: 1500 });
  fake.tables.expenses[0].expense_shares[0].cents = 1500;
  await rod.reload();
  await rod.locator("summary", { hasText: "Options" }).click();
  await rod.getByRole("radio", { name: "Who owes whom" }).click();
  await expect(rod.getByText(/each between people who shared costs/)).toBeVisible();
  await rod.getByRole("radio", { name: "Fewest payments" }).click();
  await expect(rod.getByText(/clears? everyone.s balance/)).toBeVisible();

  await rod.getByRole("button", { name: "More", exact: true }).click();
  await rod.locator("summary", { hasText: "Account" }).click();
  const [json] = await Promise.all([rod.waitForEvent("download"), rod.getByRole("button", { name: "Download everything (backup)" }).click()]);
  expect(json.suggestedFilename()).toMatch(/^trip-expenses-backup-.*\.json$/);
  await expect(rod.getByText(/Saved 1 trip and 1 expenses/)).toBeVisible();
  // Excel export downloads a real zip (xlsx) named after the trip
  await rod.locator("summary", { hasText: "Export, photos" }).click();
  const [xl] = await Promise.all([rod.waitForEvent("download"), rod.getByRole("button", { name: "Download as Excel (.xlsx)" }).click()]);
  expect(xl.suggestedFilename()).toMatch(/\.xlsx$/);
});

test("with no signal, an edit and a delete wait on the phone and are sent when it's back online", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  for (const [what, amount] of [["Lunch", "15"], ["Taxi", "40"]]) {
    await rod.getByRole("button", { name: "Add expense" }).click();
    await rod.getByLabel("What for?").fill(what);
    await rod.getByLabel("Amount", { exact: true }).fill(amount);
    await rod.getByRole("button", { name: "Next" }).click();
    await rod.getByRole("button", { name: "Next" }).click();
    await rod.getByRole("button", { name: /^Save / }).click();
    await expect.poll(() => fake.tables.expenses.length).toBe(what === "Lunch" ? 1 : 2);
  }
  await rod.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(rod.getByText("Taxi", { exact: true })).toBeVisible();

  fake.offline = true;
  // delete Taxi: it disappears straight away and the toast says it will sync later
  await rod.getByText("Taxi", { exact: true }).click();
  await rod.getByRole("button", { name: "Delete" }).click();
  await expect(rod.getByText(/will sync when you're back online/)).toBeVisible();
  await expect(rod.getByText("Taxi", { exact: true })).toHaveCount(0);
  // edit Lunch: the new amount shows as waiting to sync
  await rod.getByText("Lunch", { exact: true }).click();
  await rod.getByRole("button", { name: "Edit" }).click();
  await rod.getByLabel("Amount", { exact: true }).fill("18");
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: /^Save / }).click();
  await expect(rod.getByText(/waiting to sync/)).toBeVisible();
  expect(fake.tables.expenses.filter((x) => !x.deleted_at)).toHaveLength(2); // nothing reached the server yet

  fake.offline = false;
  await rod.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => fake.tables.expenses.filter((x) => !x.deleted_at).map((x) => [x.description, x.amount_cents])).toEqual([["Lunch", 1800]]);
  await expect(rod.getByText(/waiting to sync/)).toHaveCount(0);
});

test("two people pay one bill, with a tag and trip dates", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await expect(rod.getByRole("heading", { name: /Bali/ })).toBeVisible();
  const tid = fake.tables.trips[0].id;
  fake.tables.trips[0].start_on = "2026-12-01";
  fake.tables.trips[0].end_on = "2026-12-09";
  fake.tables.members.push({ id: "m-ana", trip_id: tid, user_id: "u-ana", name: "Ana", is_placeholder: false, created_at: new Date().toISOString(), removed_at: null, paynow: null });
  await rod.reload();
  await expect(rod.getByText(/1–9 Dec 2026/)).toBeVisible();

  await rod.getByRole("button", { name: "Add expense" }).click();
  await rod.getByLabel("What for?").fill("Dinner");
  await rod.getByLabel("Amount", { exact: true }).fill("30");
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Paid by more than one person" }).click();
  await rod.getByLabel("Rod paid").fill("10");
  await rod.getByLabel("Ana paid").fill("20");
  await expect(rod.getByText("Adds up to the total ✓")).toBeVisible();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByText(/^Note, tags, photos, repeat/).click();
  await rod.getByLabel("New tag").fill("Day trip");
  await rod.getByLabel("New tag").press("Enter");
  await rod.getByRole("button", { name: /^Save / }).click();
  await expect.poll(() => fake.tables.expenses.length).toBe(1);
  expect(fake.tables.expenses[0].tags).toEqual(["Day trip"]);
  expect(fake.tables.expenses[0].expense_payers.map((p: { cents: number }) => p.cents).sort()).toEqual([1000, 2000]);

  // Rod put in 10 and owes 15, so he owes Ana 5
  await expect(rod.getByText(/You pay Ana/)).toBeVisible();
  await rod.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(rod.getByText("Day trip").first()).toBeVisible();
});

test("a backup file restores as a new trip with its expenses and payments", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Temp");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await expect(rod.getByRole("heading", { name: /Temp/ })).toBeVisible();
  await rod.getByRole("button", { name: "More", exact: true }).click();
  const backup = {
    trips: [{ id: "t-old", name: "Hanoi", currency: "SGD", local_currency: null }],
    members: [{ id: "m-rod", trip_id: "t-old", name: "Rod" }, { id: "m-ana", trip_id: "t-old", name: "Ana" }],
    expenses: [{ trip_id: "t-old", description: "Pho", paid_by: "m-ana", amount_cents: 3000, currency: "SGD", rate: 1, amount_trip_cents: 3000, split_mode: "equal", spent_on: "2026-12-01", category: "food", note: null, items: null, tags: ["Day 1"], deleted_at: null,
      expense_shares: [{ member_id: "m-rod", cents: 1500 }, { member_id: "m-ana", cents: 1500 }] }],
    settlements: [{ trip_id: "t-old", from_member: "m-rod", to_member: "m-ana", cents: 500, undone_at: null }],
  };
  await rod.locator("summary", { hasText: "Account" }).click();
  await rod.getByText("Restore a trip from a backup file").click();
  await rod.getByLabel("Backup file").setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await rod.getByLabel("Which of these is you?").selectOption({ label: "Rod" });
  await rod.getByRole("button", { name: "Restore as a new trip" }).click();
  await expect.poll(() => fake.tables.expenses.length).toBe(1);
  const t = fake.tables.trips.find((x) => x.name === "Hanoi (restored)")!;
  expect(t).toBeTruthy();
  expect(fake.tables.expenses[0]).toMatchObject({ trip_id: t.id, description: "Pho", amount_cents: 3000, tags: ["Day 1"] });
  expect(fake.tables.settlements).toHaveLength(1);
  const names = fake.tables.members.filter((m) => m.trip_id === t.id).map((m) => m.name);
  expect(names.sort()).toEqual(["Ana", "Rod"]);
});

test("your own category shows up in the add form, a confirm sheet replaces the browser pop-up, and activity can be searched", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Kyoto");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await expect(rod.getByRole("heading", { name: /Kyoto/ })).toBeVisible();

  await rod.getByRole("button", { name: "More", exact: true }).click();
  await rod.locator("summary", { hasText: "Trip settings" }).click();
  await rod.getByLabel("Emoji", { exact: true }).last().fill("🎁");
  await rod.getByLabel("Category name").fill("Gifts");
  await rod.getByRole("button", { name: "Add", exact: true }).click();
  await expect.poll(() => fake.tables.trips[0].custom_categories.length).toBe(1);
  expect(fake.tables.trips[0].custom_categories[0].l).toBe("🎁 Gifts");

  // our in-app sheet, not window.confirm: cancel leaves the invite link alone
  let browserDialog = false;
  rod.on("dialog", (d) => { browserDialog = true; d.dismiss(); });
  await rod.locator("summary", { hasText: "People (" }).click();
  await rod.getByRole("button", { name: "New invite link" }).click();
  await expect(rod.getByRole("dialog", { name: "Are you sure?" })).toBeVisible();
  await rod.getByRole("button", { name: "Cancel" }).click();
  await expect(rod.getByRole("dialog", { name: "Are you sure?" })).toBeHidden();
  expect(browserDialog).toBe(false);
  expect(fake.rpcCalls).not.toContain("regenerate_invite");

  await rod.getByRole("button", { name: "Balances", exact: true }).click();
  await rod.getByRole("button", { name: "Add expense" }).click();
  await rod.getByLabel("What for?").fill("Omiyage");
  await rod.getByLabel("Amount", { exact: true }).fill("20");
  await rod.getByRole("button", { name: "Gifts", exact: true }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: /^Save / }).click();
  await expect.poll(() => fake.tables.expenses.length).toBe(1);
  expect(fake.tables.expenses[0].category).toMatch(/^c_[a-z0-9]+$/);

  await rod.getByRole("button", { name: "Activity", exact: true }).click();
  await rod.getByLabel("Search activity").fill("zzz");
  await expect(rod.getByText(/Nothing matches/)).toBeVisible();
  await rod.getByLabel("Search activity").fill("omiyage");
  await rod.getByRole("button", { name: /added "Omiyage"/ }).click(); // opens that expense
  await expect(rod.getByText("Split between 1")).toBeVisible();
});

test("exact split shows what is left and Rest fills it in", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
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
  await rod.getByLabel("What for?").fill("Lunch");
  await rod.getByLabel("Amount", { exact: true }).fill("30");
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Exact" }).click();
  await rod.getByLabel("Rod amount").fill("12");
  await expect(rod.getByText(/left to split/)).toBeVisible();
  await rod.getByRole("button", { name: "Put the rest on Ana" }).click();
  await expect(rod.getByLabel("Ana amount")).toHaveValue("18");
  await expect(rod.getByText("Adds up ✓")).toBeVisible();
});

test("by item with service charge and GST: each person pays their dish plus their share of both", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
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
  await rod.getByLabel("Item price").fill("10");
  await rod.getByRole("button", { name: "Ana" }).click(); // Rod only
  await rod.getByRole("button", { name: "Add item" }).click();
  await rod.getByLabel("Item price").nth(1).fill("12");
  await rod.getByRole("button", { name: "Rod" }).nth(1).click(); // Ana only
  await expect(rod.getByText(/SC\/GST\/extras SGD\s?4\.14/)).toBeVisible();
  await rod.getByLabel("Service charge percent").fill("10");
  await rod.getByLabel("GST percent").fill("8");
  await expect(rod.getByText(/would be/)).toBeHidden(); // 4.14 matches 10% then 8%
  await rod.getByLabel("Item price").first().fill("30"); // items now more than the 26.14 total
  await rod.getByRole("button", { name: /^Save / }).click();
  await expect(rod.getByText(/add up to more than the total/)).toBeVisible();
  expect(fake.tables.expenses.length).toBe(0);
  await rod.getByLabel("Item price").first().fill("10");
  await rod.getByRole("button", { name: /^Save / }).click();
  await expect.poll(() => fake.tables.expenses.length).toBe(1);
  expect(fake.tables.expenses[0].amount_cents).toBe(2614);
});

test("a quick tour shows once, payments can be rounded, and Insights shows per-day figures", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await expect(rod.getByRole("heading", { name: /Bali/ })).toBeVisible();
  await expect(rod.getByRole("region", { name: "Quick tour" })).toBeVisible();
  await rod.getByRole("button", { name: "Skip" }).click();
  await expect(rod.getByRole("region", { name: "Quick tour" })).toBeHidden();
  await rod.reload();
  await expect(rod.getByRole("heading", { name: /Bali/ })).toBeVisible();
  await expect(rod.getByRole("region", { name: "Quick tour" })).toBeHidden(); // never comes back

  const tid = fake.tables.trips[0].id;
  fake.tables.members.push({ id: "m-ana", trip_id: tid, user_id: "u-ana", name: "Ana", is_placeholder: false, created_at: new Date().toISOString(), removed_at: null, paynow: null });
  await rod.reload();
  await rod.getByRole("button", { name: "Add expense" }).click();
  await rod.getByLabel("What for?").fill("Lunch");
  await rod.getByLabel("Amount", { exact: true }).fill("26.77");
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: /^Save / }).click();
  await expect.poll(() => fake.tables.expenses.length).toBe(1);

  await expect(rod.getByText(/13\.38|13\.39/).first()).toBeVisible();
  await rod.locator("summary", { hasText: "Options" }).click();
  await rod.getByLabel(/Round payments to the nearest/).check();
  await expect(rod.getByRole("listitem").filter({ hasText: "13.40" }).first()).toBeVisible(); // the payment card is now 13.40
  await rod.reload();
  await expect(rod.getByLabel(/Round payments to the nearest/)).toBeChecked(); // remembered on this phone

  await rod.getByRole("button", { name: "Insights", exact: true }).click();
  await expect(rod.getByRole("heading", { name: "Per day" })).toBeVisible();
  await expect(rod.getByText(/a day/).first()).toBeVisible();
});

test("Horn Hop opens from More, starts on tap and ends with a score", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/play");
  await expect(rod.getByRole("heading", { name: "Horn Hop" })).toBeVisible();
  await expect(rod.getByText("Tap to hop")).toBeVisible();
  await rod.getByRole("button", { name: "Sound on" }).click();
  await rod.reload();
  await expect(rod.getByRole("button", { name: "Sound off" })).toBeVisible(); // the mute choice is remembered
  await rod.getByRole("img", { name: "Horn Hop game" }).click();
  await expect(rod.getByText("Tap to hop")).toBeHidden();
  await expect(rod.getByText("Splat!")).toBeVisible({ timeout: 8000 }); // never flapping again, the unicorn falls
  await rod.getByRole("img", { name: "Horn Hop game" }).click();
  await expect(rod.getByText("Tap to hop")).toBeVisible();
});

test("Sky Skip: tap starts it, swipes and keys move, it ends, and the card sits under Horn Hop's", async ({ browser, browserName }) => {
  // the game moves a step per drawn frame, and headless WebKit draws it slowly, so it takes longer to end there
  test.slow(browserName === "webkit");
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/skip");
  await expect(rod.getByRole("heading", { name: "Sky Skip" })).toBeVisible();
  await expect(rod.getByText("Tap to hop")).toBeVisible();
  await rod.getByRole("img", { name: "Sky Skip game" }).click();
  await expect(rod.getByText("Tap to hop")).toBeHidden();
  await rod.keyboard.press("ArrowLeft");
  await expect(rod.getByText(/You reached \d+\. Tap to go again\./)).toBeVisible({ timeout: browserName === "webkit" ? 80_000 : 25_000 }); // standing still, the sky scrolls past
  await rod.getByRole("img", { name: "Sky Skip game" }).click();
  await expect(rod.getByText("Tap to hop")).toBeVisible();
});

test("a payment marked with no signal is sent when it's back, and a trip past 1,000 expenses still adds up", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  const at = "2026-12-01T00:00:00Z";
  fake.tables.trips.push({ id: "t1", name: "Long", currency: "SGD", invite_code: "codelong", archived_at: null, budget_cents: null, local_currency: null, locked_at: null, start_on: null, end_on: null, emoji: null, hue: null, custom_categories: [] });
  fake.tables.members.push(...["rod", "ana"].map((n) => ({ id: `m-${n}`, trip_id: "t1", user_id: `u-${n}`, name: n === "rod" ? "Rod" : "Ana", is_placeholder: false, removed_at: null, paynow: null, created_at: at })));
  // Ana paid 1,001 times 2.00, split equally: Rod owes 1,001.00, the last dollar coming from the second page
  for (let i = 0; i < 1001; i++) fake.tables.expenses.push({ id: `e${String(i).padStart(4, "0")}`, trip_id: "t1", description: `Item ${i}`, paid_by: "m-ana", amount_cents: 200, currency: "SGD", rate: 1, amount_trip_cents: 200, split_mode: "equal",
    spent_on: "2026-12-01", created_at: at, category: "food", note: null, items: null, root_id: null, recurring_id: null, created_by: "u-ana", deleted_at: null, receipt_path: null, receipt_paths: [], tags: [],
    expense_shares: [{ member_id: "m-rod", cents: 100 }, { member_id: "m-ana", cents: 100 }], expense_payers: [] });
  await rod.goto("/trip/t1");
  await expect(rod.getByText(/1,001\.00/).first()).toBeVisible();

  fake.offline = true;
  await rod.getByRole("button", { name: "Mark paid" }).click();
  await rod.getByRole("button", { name: "Confirm" }).click();
  await expect(rod.getByText("You're all settled up")).toBeVisible(); // counted straight away
  expect(fake.tables.settlements).toHaveLength(0);
  fake.offline = false;
  await rod.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => fake.tables.settlements.map((x) => x.cents)).toEqual([100100]);
});

test("a repeating expense whose reply gets lost isn't added twice when it's saved again", async ({ browser }) => {
  const fake = newFake();
  const rod = await person(browser, fake, "u-rod");
  await rod.goto("/");
  await rod.getByRole("button", { name: "New trip" }).click();
  await rod.getByLabel("Trip name").fill("Bali");
  await rod.getByLabel("Your name").fill("Rod");
  await rod.getByRole("button", { name: "Create trip" }).click();
  await rod.getByRole("button", { name: "Add expense" }).click();
  await rod.getByLabel("Amount", { exact: true }).fill("12");
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByRole("button", { name: "Next" }).click();
  await rod.getByText("Note, tags, photos, repeat").click();
  await rod.getByLabel("Repeat").selectOption("weekly");
  fake.lose = "save_expense_v4";
  await rod.getByRole("button", { name: /^Save / }).click();
  await expect(rod.getByText("changing photos or repeating needs a connection")).toBeVisible();
  await rod.getByRole("button", { name: /^Save / }).click();
  await expect(rod.getByRole("dialog")).toHaveCount(0);
  expect(fake.tables.expenses.filter((e) => !e.deleted_at)).toHaveLength(1);
});

test("the admin sees a trip they are not in, and nobody else gets the link", async ({ browser }) => {
  const fake = newFake();
  fake.admin = "u-boss";
  fake.tables.trips.push({ id: "t1", name: "Seoul", currency: "SGD", invite_code: "x", archived_at: null });
  fake.tables.members.push({ id: "m1", trip_id: "t1", user_id: "u-ana", name: "Ana" });

  const boss = await person(browser, fake, "u-boss");
  await boss.goto("/");
  await boss.getByRole("button", { name: "Account and settings" }).click();
  await boss.getByRole("link", { name: "All trips (admin)" }).click();
  await boss.getByRole("button", { name: /Seoul/ }).click();
  await expect(boss.getByText("All square.")).toBeVisible();

  const ana = await person(browser, fake, "u-ana");
  await ana.goto("/");
  await ana.getByRole("button", { name: "Account and settings" }).click();
  await expect(ana.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(ana.getByRole("link", { name: "All trips (admin)" })).toHaveCount(0);
});

test("a new user can try a sample trip in their own copy", async ({ browser }) => {
  const fake = newFake();
  const page = await person(browser, fake, "u-new");
  await page.goto("/");
  await page.getByRole("button", { name: "Try a sample trip" }).click();
  await expect(page.getByRole("heading", { name: /Sample trip/ })).toBeVisible();
  expect(fake.tables.expenses).toHaveLength(24);
  expect(fake.tables.members).toHaveLength(5);
  expect(fake.tables.settlements).toHaveLength(3);
});
