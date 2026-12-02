import { test } from "node:test";
import assert from "node:assert/strict";
import { crc16, normaliseMobile, paynowPayload } from "./paynow.ts";

test("CRC-16/CCITT-FALSE check value", () => {
  assert.equal(crc16("123456789"), "29B1");
});

test("mobile numbers are normalised, other numbers rejected", () => {
  assert.equal(normaliseMobile("9123 4567"), "+6591234567");
  assert.equal(normaliseMobile("+65 8123-4567"), "+6581234567");
  assert.equal(normaliseMobile("6123 4567"), null);
  assert.equal(normaliseMobile("12345"), null);
});

test("payload has the PayNow fields and a valid checksum", () => {
  const p = paynowPayload("+6591234567", 1250, "Bali trip");
  assert.ok(p.startsWith("000201010212"));
  assert.ok(p.includes("SG.PAYNOW"));
  assert.ok(p.includes("+6591234567"));
  assert.ok(p.includes("540512.50"));
  assert.equal(p.slice(-4), crc16(p.slice(0, -4)));
});
