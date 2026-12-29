import test from "node:test";
import assert from "node:assert/strict";
import { renderReport } from "../../src/report/render.ts";
import type { ReportData } from "../../src/domain/types.ts";

const data: ReportData = {
  month: "2026-11",
  totals: { calls: 2, answered: 1, leads: 1, talkSec: 120, revenueCents: 150000, uniqueClients: 2 },
  operators: [{ id: "op-1", name: "Alice Carter", calls: 2, answered: 1, leads: 1, talkSec: 120, revenueCents: 150000 }],
  days: [{ date: "2026-11-01", calls: 2, answered: 1 }],
  topSources: [{ source: "marketplace", leads: 1 }],
  skipped: { invalid: 1, duplicate: 0, unknown_operator: 0, out_of_month: 0 },
};

test("page: lang attribute, title, and KPI values", () => {
  const html = renderReport(data);
  assert.match(html, /<html[^>]*\blang="en"/);
  assert.match(html, /<title>Call Center Report - November 2026<\/title>/);
  assert.match(html, /data-kpi="calls"[^>]*>\s*2\s*</);
  assert.match(html, /<tr[^>]*data-operator-id="op-1"/);
});
