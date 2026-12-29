import test from "node:test";
import assert from "node:assert/strict";
import { renderReport } from "../../src/report/render.ts";
import { monthDays } from "../../src/lib/time.ts";
import { NA, NNBSP } from "../../src/lib/format.ts";
import type { ReportData } from "../../src/domain/types.ts";
import { chartRects, externalRefs, kpi, listItems, operatorRows } from "./helpers.ts";

const n = (s: string) => s.replaceAll(" ", NNBSP);
const NAME = `Olivia "Liv" <Bennett> & Co`;
const SRC = "<b>social</b>";

function sample(over: Partial<ReportData> = {}): ReportData {
  const days = monthDays("2026-11").map((date, i) => ({ date, calls: (i * 37) % 50, answered: ((i * 37) % 50) >> 1 }));
  return {
    month: "2026-11",
    totals: { calls: 1234567, answered: 3, leads: 1, talkSec: 200, revenueCents: 123456780, uniqueClients: 1000 },
    operators: [
      { id: "op-7", name: NAME, calls: 12345, answered: 8, leads: 1, talkSec: 3725, revenueCents: 85 },
      { id: "op-2", name: "Claire Howard", calls: 0, answered: 0, leads: 0, talkSec: 0, revenueCents: 0 },
    ],
    days,
    topSources: [{ source: SRC, leads: 3 }, { source: "unknown", leads: 1 }],
    skipped: { invalid: 3, duplicate: 0, unknown_operator: 7, out_of_month: 1000 },
    ...over,
  };
}

test("header: lang=en, utf-8 charset, and formatted month title", () => {
  const html = renderReport(sample({ month: "2026-02", days: monthDays("2026-02").map((date) => ({ date, calls: 1, answered: 1 })) }));
  assert.match(html, /<html\b[^>]*\blang=["']en["']/i);
  assert.match(html, /<meta\b[^>]*\bcharset=["']?utf-8["']?/i);
  assert.match(html, /<title>\s*Call Center Report - February 2026\s*<\/title>/);
});

test("KPIs formatted strictly through format.ts", () => {
  const html = renderReport(sample());
  assert.equal(kpi(html, "calls"), n("1 234 567"));
  assert.equal(kpi(html, "answered"), "3");
  assert.equal(kpi(html, "conversion"), "33.3%");
  assert.equal(kpi(html, "leads"), "1");
  assert.equal(kpi(html, "revenue"), n("$1 234 567.80"));
  assert.equal(kpi(html, "avg_talk"), "1:07");
  assert.equal(kpi(html, "unique_clients"), n("1 000"));
});

test("zero answered calls renders N/A for conversion and avg_talk", () => {
  const html = renderReport(sample({ totals: { calls: 5, answered: 0, leads: 0, talkSec: 0, revenueCents: 0, uniqueClients: 2 } }));
  assert.equal(kpi(html, "conversion"), NA);
  assert.equal(kpi(html, "avg_talk"), NA);
  assert.equal(kpi(html, "revenue"), "$0.00");
});

test("operators table: row order and cell formatting", () => {
  const rows = operatorRows(renderReport(sample()));
  assert.ok(rows, "missing <table data-table=\"operators\">");
  assert.deepEqual(rows.map((r) => r.id), ["op-7", "op-2"]);
  assert.deepEqual(rows[0].cells, {
    name: NAME, calls: n("12 345"), answered: "8", conversion: "12.5%", leads: "1", talk: "1:02:05", revenue: "$0.85",
  });
  assert.deepEqual(rows[1].cells, {
    name: "Claire Howard", calls: "0", answered: "0", conversion: NA, leads: "0", talk: "0:00", revenue: "$0.00",
  });
});

test("HTML escaping prevents XSS in operator names and lead sources", () => {
  const html = renderReport(sample());
  assert.ok(!html.includes("<Bennett>"), "operator name injected unescaped HTML");
  assert.ok(!html.includes(SRC), "lead source injected unescaped HTML");
  assert.ok(html.includes("&lt;Bennett&gt;"));
  const src = listItems(html, "ol", "data-list", "sources", "data-source");
  assert.equal(src?.[0]["data-source"], SRC);
});

test("daily SVG chart: one rect per day with monotonic height", () => {
  const data = sample();
  const rects = chartRects(renderReport(data));
  assert.ok(rects, "missing <svg data-chart=\"daily\">");
  assert.equal(rects.length, data.days.length);
  assert.deepEqual(
    rects.map((r) => [r["data-day"], Number(r["data-calls"]), Number(r["data-answered"])]),
    data.days.map((d) => [d.date, d.calls, d.answered])
  );
  const h = rects.map((r) => Number.parseFloat(r.height));
  assert.ok(h.every((x) => Number.isFinite(x) && x >= 0), "bar height is not a finite non-negative number");
  for (let i = 0; i < h.length; i++) {
    for (let j = 0; j < h.length; j++) {
      if (data.days[i].calls > data.days[j].calls) assert.ok(h[i] >= h[j], `${data.days[i].date} has more calls but shorter bar`);
    }
  }
  const max = h[data.days.findIndex((d) => d.calls === Math.max(...data.days.map((x) => x.calls)))];
  const min = h[data.days.findIndex((d) => d.calls === 0)];
  assert.ok(max > min, "bars do not vary in height");
});

test("sources list and skipped records section", () => {
  const html = renderReport(sample());
  const src = listItems(html, "ol", "data-list", "sources", "data-source");
  assert.deepEqual(src?.map((a) => [a["data-source"], Number(a["data-leads"])]), [[SRC, 3], ["unknown", 1]]);
  const sk = listItems(html, "section", "data-section", "skipped", "data-reason");
  assert.deepEqual(
    sk?.map((a) => [a["data-reason"], Number(a["data-count"])]),
    [["invalid", 3], ["duplicate", 0], ["unknown_operator", 7], ["out_of_month", 1000]]
  );
});

test("page is offline self-contained and under 300 KB", () => {
  const html = renderReport(sample());
  assert.deepEqual(externalRefs(html), []);
  assert.ok(Buffer.byteLength(html) < 300 * 1024, "HTML page exceeds 300 KB");
});
