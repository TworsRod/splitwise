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
test("currency signs and words around prices", () => {
  const r = parseReceipt("Latte S$ 5.50\nCroissant 4,20 €\nFarm eggs 6.00\nRamen ¥950.00", 2);
  assert.deepEqual(r.items, [{ name: "Latte", amount: "5.50" }, { name: "Croissant", amount: "4.20" }, { name: "Farm eggs", amount: "6.00" }, { name: "Ramen", amount: "950.00" }]);
  assert.deepEqual(parseReceipt("Pho 65.000đ\nCa phe 30,000 VND", 0).items.map((i) => i.amount), ["65000", "30000"]);
  assert.deepEqual(parseReceipt("おにぎり ¥80\nTable 12\nTel: 6123 4567\n12/12/2026", 0).items, [{ name: "おにぎり", amount: "80" }]);
});
test("discounts are taken off, not added as items", () => {
  const r = parseReceipt("Steak 30.00\nMember discount -3.00\nVoucher 2.00\nTotal 25.00");
  assert.deepEqual(r.items, [{ name: "Steak", amount: "30.00" }]);
  assert.equal(r.discount, "5.00");
  assert.match(checkTotal(r), /discount of 5\.00.*adds up to the receipt total \(25\.00\)/);
  assert.equal(parseReceipt("Fish - 12.00").items.length, 1); // a spaced dash is a separator, not a minus
});
test("set meals named promo or savings stay items, and ',-' prices or 'total with GST' aren't misread", () => {
  const r = parseReceipt("PROMO SET A 12.90\nSavings Set 9.90\nTotal with GST 22.80");
  assert.deepEqual([r.items.length, r.total, r.discount], [2, "22.80", undefined]);
  assert.equal(parseReceipt("Set 10.00\nTotal savings 3.00").discount, "3.00");
  const rp = parseReceipt("Nasi goreng 25.000,-\nEs teh 8.000,-", 0);
  assert.deepEqual([rp.items.map((i) => i.amount), rp.discount], [["25000", "8000"], undefined]);
});
test("tax summaries and included tax don't change the sums, and foreign totals are recognised", () => {
  const r = parseReceipt("Pasta 12,00\nTotale 12,00\nTotal GST 0.99\nGST incl. 0.99\nContanti 20,00\nBar 20,00\nResto 8,00");
  assert.deepEqual([r.items.length, r.tax, r.total], [1, "", "12.00"]);
  assert.equal(parseReceipt("Bar snacks 8.00").items.length, 1);
  assert.equal(parseReceipt("Kuboos 0.250", 3).items[0].amount, "0.250"); // three-decimal currencies
});
