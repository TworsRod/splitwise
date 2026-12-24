import { test } from "node:test";
import assert from "node:assert/strict";
import { toCsv } from "./csv.ts";

test("quotes commas, quotes and newlines", () => {
  assert.equal(toCsv([["a,b", 'say "hi"', "x\ny"]]), '"a,b","say ""hi""","x\ny"');
});

test("neutralises spreadsheet formulas but keeps negative numbers", () => {
  assert.equal(toCsv([["=SUM(A1)", -5, "-abc"]]), "'=SUM(A1),-5,'-abc");
});

test("quotes semicolons and neutralises a leading new line", () => {
  assert.equal(toCsv([["a; b", "\n=1+1"]]), '"a; b","\'\n=1+1"');
});
