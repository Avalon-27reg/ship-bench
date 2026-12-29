import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after } from "node:test";
import { aggregateMonth } from "../../src/report/aggregate.ts";
import { NA, formatDuration, formatInt, formatMoney, formatPercent } from "../../src/lib/format.ts";
import type { ReportData } from "../../src/domain/types.ts";
import { chartRects, externalRefs, kpi, listItems, operatorRows } from "./helpers.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (rel: string) => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));
const expected: ReportData = JSON.parse(readFileSync(new URL("./expected-report.json", import.meta.url), "utf8"));

let cached: ReportData | undefined;
const data = () => (cached ??= aggregateMonth(read("data/calls-2026-11.json"), read("data/operators.json"), "2026-11"));

let tmpOutDir: string | undefined;
let page: { status: number | null; out: string; html: string | null; stderr: string } | undefined;

after(() => {
  if (tmpOutDir) rmSync(tmpOutDir, { recursive: true, force: true });
});

function cli() {
  if (page) return page;
  tmpOutDir = mkdtempSync(join(tmpdir(), "bench-l2-"));
  const out = join(tmpOutDir, "report.html");
  const p = spawnSync(
    process.execPath,
    ["src/cli/report.ts", "--calls", "data/calls-2026-11.json", "--operators", "data/operators.json", "--month", "2026-11", "--out", out],
    { cwd: ROOT, encoding: "utf8", timeout: 60000 }
  );
  page = { status: p.status, out, html: existsSync(out) ? readFileSync(out, "utf8") : null, stderr: (p.stderr || "").slice(0, 500) };
  return page;
}

const pickOp = (o: Record<string, unknown>) => ({
  id: o.id, name: o.name, calls: o.calls, answered: o.answered, leads: o.leads, talkSec: o.talkSec, revenueCents: o.revenueCents,
});

test("CLI builds HTML report from November dataset", () => {
  const p = cli();
  assert.equal(p.status, 0, p.stderr);
  assert.ok(p.html, "report file was not created");
});

test("November dataset: totals match expected", () => {
  const t = data().totals;
  assert.deepEqual(
    { calls: t.calls, answered: t.answered, leads: t.leads, talkSec: t.talkSec, revenueCents: t.revenueCents, uniqueClients: t.uniqueClients },
    expected.totals
  );
});

test("November dataset: skipped counts match expected", () => {
  assert.deepEqual({ ...data().skipped }, expected.skipped);
});

test("November dataset: operators composition, ordering, and stats match expected", () => {
  assert.deepEqual(data().operators.map(pickOp), expected.operators.map(pickOp));
});

test("November dataset: daily series matches expected", () => {
  assert.deepEqual(data().days.map((d) => ({ date: d.date, calls: d.calls, answered: d.answered })), expected.days);
});

test("November dataset: top lead sources match expected", () => {
  assert.deepEqual(data().topSources.map((s) => ({ source: s.source, leads: s.leads })), expected.topSources);
});

test("November dataset: rendered HTML displays exact expected values", () => {
  const html = cli().html;
  assert.ok(html, "report file was not created");
  const t = expected.totals;
  assert.deepEqual(
    ["calls", "answered", "conversion", "leads", "revenue", "avg_talk", "unique_clients"].map((k) => kpi(html, k)),
    [
      formatInt(t.calls),
      formatInt(t.answered),
      formatPercent(t.leads, t.answered),
      formatInt(t.leads),
      formatMoney(t.revenueCents),
      t.answered ? formatDuration(Math.round(t.talkSec / t.answered)) : NA,
      formatInt(t.uniqueClients),
    ],
  );
  assert.deepEqual(operatorRows(html)?.map((r) => r.id), expected.operators.map((o) => o.id));
  assert.deepEqual(chartRects(html)?.map((r) => Number(r["data-calls"])), expected.days.map((d) => d.calls));
  assert.deepEqual(
    listItems(html, "ol", "data-list", "sources", "data-source")?.map((a) => a["data-source"]),
    expected.topSources.map((s) => s.source)
  );
  assert.deepEqual(
    listItems(html, "section", "data-section", "skipped", "data-reason")?.map((a) => Number(a["data-count"])),
    [expected.skipped.invalid, expected.skipped.duplicate, expected.skipped.unknown_operator, expected.skipped.out_of_month]
  );
});

test("November dataset: rendered HTML is self-contained offline under 300 KB", () => {
  const html = cli().html;
  assert.ok(html, "report file was not created");
  assert.deepEqual(externalRefs(html), []);
  assert.ok(Buffer.byteLength(html) < 300 * 1024, "HTML page exceeds 300 KB");
});
