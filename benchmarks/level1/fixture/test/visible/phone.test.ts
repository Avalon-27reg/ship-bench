import test from "node:test";
import assert from "node:assert/strict";
import { normalizePhone } from "../../src/phone.ts";

test("number with +1 and separators", () => {
  assert.equal(normalizePhone("+1 555 345-6789"), "+15553456789");
});

test("number starting with trunk prefix 1", () => {
  assert.equal(normalizePhone("1 (555) 345-6789"), "+15553456789");
});

test("non-phone note returns null", () => {
  assert.equal(normalizePhone("call back later"), null);
});
