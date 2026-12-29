import test from "node:test";
import assert from "node:assert/strict";
import { normalizePhone } from "../../src/phone.ts";

const cases: Array<[string, string | null, string]> = [
  ["1 (555) 345-6789", "+15553456789", "leading trunk prefix 1 with parens"],
  ["1.555.345.6789", "+15553456789", "dots as separators"],
  ["+1 (555) 345 6789", "+15553456789", "+1 with parens and spaces"],
  ["15553456789", "+15553456789", "11 digits starting with 1"],
  ["5553456789", "+15553456789", "10 digits without country code"],
  ["  2125550147\t", "+12125550147", "10 digits with surrounding whitespace"],
  ["+2 555 345 6789", null, "non-NANP +2 prefix rejected"],
  ["+5553456789", null, "plus followed by 10 digits rejected"],
  ["+1555345678", null, "+1 followed by 9 digits rejected"],
  ["15553456789 ext. 12", null, "extension suffix rejected"],
  ["", null, "empty string"],
  ["555-345-67", null, "too few digits"],
  ["+1 555 345-6789 0", null, "extra trailing digit"],
  ["1+5553456789", null, "plus not as first character"],
];

for (const [input, expected, title] of cases) {
  test(`normalizePhone: ${title}`, () => {
    assert.equal(normalizePhone(input), expected);
    if (title === "extension suffix rejected") {
      assert.equal(normalizePhone("15553456789x12"), null);
    }
  });
}
