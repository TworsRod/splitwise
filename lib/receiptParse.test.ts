import test from "node:test";
import assert from "node:assert/strict";
import { parseReceipt } from "./receiptParse.ts";

test("pulls items, folds tax and service charge together, ignores totals", () => {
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
});
test("no prices gives nothing", () => assert.deepEqual(parseReceipt("hello\nworld"), { items: [], tax: "" }));
