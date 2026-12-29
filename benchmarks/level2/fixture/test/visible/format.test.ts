import test from "node:test";
import assert from "node:assert/strict";
import { NA, NNBSP, formatDuration, formatInt, formatMoney, formatMonth, formatPercent } from "../../src/lib/format.ts";

const n = (s: string) => s.replaceAll(" ", NNBSP);

test("formatInt: thousands grouped with narrow no-break spaces", () => {
  assert.equal(formatInt(0), "0");
  assert.equal(formatInt(888), "888");
  assert.equal(formatInt(1234567), n("1 234 567"));
});

test("formatPercent: one decimal place, half-up, N/A on zero whole", () => {
  assert.equal(formatPercent(1, 8), "12.5%");
  assert.equal(formatPercent(1, 3), "33.3%");
  assert.equal(formatPercent(2, 3), "66.7%");
  assert.equal(formatPercent(5, 5), "100.0%");
  assert.equal(formatPercent(0, 0), NA);
});

test("formatMoney: integer cents to USD string", () => {
  assert.equal(formatMoney(0), "$0.00");
  assert.equal(formatMoney(5), "$0.05");
  assert.equal(formatMoney(123456780), n("$1 234 567.80"));
});

test("formatDuration and formatMonth", () => {
  assert.equal(formatDuration(0), "0:00");
  assert.equal(formatDuration(75), "1:15");
  assert.equal(formatDuration(3725), "1:02:05");
  assert.equal(formatMonth("2026-11"), "November 2026");
});
