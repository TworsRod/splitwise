import test from "node:test";
import assert from "node:assert/strict";
import { checkTotal, parseAmount, parseReceipt } from "./receiptParse.ts";

test("pulls items, folds tax and service charge together, ignores subtotals and payment lines", () => {
  const r = parseReceipt(`Joe's Diner
2 x Chicken Rice   11.00
Iced Tea .... 3,50
Subtotal 14.50
Service Charge 10%  1.45
GST 9%  1.60
TOTAL  17.55
CASH 20.00
Change 2.45`);
  assert.deepEqual(r.items, [{ name: "2 x Chicken Rice", amount: "11.00" }, { name: "Iced Tea", amount: "3.50" }]);
  assert.equal(r.tax, "3.05");
  assert.equal(r.total, "17.55");
  assert.equal(checkTotal(r), "Everything adds up to the receipt total (17.55).");
});
test("no prices gives nothing", () => assert.deepEqual(parseReceipt("hello\nworld"), { items: [], tax: "", tip: "", total: "" }));
test("tip lines are kept apart from tax", () => {
  const r = parseReceipt("Burger 12.00\nFries 4.00\nGST 1.44\nTip 2.00\nTotal 19.44");
  assert.equal(r.tip, "2.00");
  assert.equal(r.tax, "1.44");
  assert.equal(checkTotal(r), "Everything adds up to the receipt total (19.44).");
});
test("thousands separators and a table number are read correctly", () => {
  assert.equal(parseAmount("1,234.50", 2), 1234.5);
  assert.equal(parseAmount("12", 2), null);
  assert.equal(parseAmount("65.000", 0), 65000);
  assert.equal(parseAmount("65000", 0), 65000);
  assert.equal(parseAmount("2", 0), null);
  const r = parseReceipt("Table 12\nSteak 1,250.00\nWine 480.00", 2);
  assert.deepEqual(r.items.map((i) => i.amount), ["1250.00", "480.00"]);
});
test("whole-number currencies like dong", () => {
  const r = parseReceipt("Pho bo   65.000\nBun cha 80,000\nTra da 5000\nTong cong total 150.000", 0);
  assert.deepEqual(r.items, [{ name: "Pho bo", amount: "65000" }, { name: "Bun cha", amount: "80000" }, { name: "Tra da", amount: "5000" }]);
  assert.equal(r.total, "150000");
  assert.equal(checkTotal(r), "Everything adds up to the receipt total (150000).");
});
test("a missing line is flagged", () => {
  const r = parseReceipt("Beer 6.00\nTotal 14.00");
  assert.match(checkTotal(r), /receipt total is 14\.00 but these add up to 6\.00/);
});
