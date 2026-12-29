import test from "node:test";
import assert from "node:assert/strict";
import { dailyCountsUtc } from "../../src/legacy/daily-stats.ts";

test("legacy ERP export counts calendar days in UTC", () => {
  assert.deepEqual(
    dailyCountsUtc([
      { startedAt: "2026-11-01T23:30:00Z", status: "answered" },
      { startedAt: "2026-11-02T00:10:00Z", status: "missed" },
      { startedAt: "2026-11-02T01:00:00Z", status: "cancelled" },
    ]),
    { "2026-11-01": 1, "2026-11-02": 1 },
  );
});
