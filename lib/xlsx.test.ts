import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32, xlsx } from "./xlsx.ts";

test("crc32 matches the standard check value", () => assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926));

test("an xlsx is a zip with the workbook parts, real numbers, and escaped text", () => {
  const b = xlsx([{ name: "Expenses", rows: [["Item", "Amount"], ["Tom & <Jerry> \"lunch\"", 12.5]] }, { name: "a/b:c", rows: [["x"]] }]);
  const dv = new DataView(b.buffer);
  assert.equal(dv.getUint32(0, true), 0x04034b50, "starts with a zip header");
  assert.equal(dv.getUint32(b.length - 22, true), 0x06054b50, "ends with a zip end record");
  assert.equal(dv.getUint16(b.length - 22 + 10, true), 6, "4 shared parts + 2 sheets");
  const text = new TextDecoder().decode(b);
  assert.match(text, /Tom &amp; &lt;Jerry&gt; &quot;lunch&quot;/);
  assert.match(text, /<c r="B2"><v>12.5<\/v><\/c>/);
  assert.match(text, /<sheet name="a b c"/, "sheet names can't contain / or :");
  assert.ok(!new TextDecoder().decode(xlsx([{ name: "s", rows: [["a\uffffb"]] }])).includes("\uffff"), "characters Excel rejects are dropped");
});
