import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Aggregation + HTML rendering on 200,000 records in a bounded child process
// so quadratic deduplication or O(N^2) string concatenation cannot hang evaluation.
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const LIMIT_MS = 3000;

const SCRIPT = `
const root = process.argv[1];
const { aggregateMonth } = await import(new URL("src/report/aggregate.ts", root).href);
const { renderReport } = await import(new URL("src/report/render.ts", root).href);
let x = 2463534242;
const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const ops = Array.from({ length: 40 }, (_, i) => ({ id: "p-" + i, name: "Operator " + i, team: "", active: i % 7 !== 0 }));
const phones = Array.from({ length: 50000 }, (_, i) => "+1555" + String(1000000 + i).slice(0, 7));
const sources = Array.from({ length: 25 }, (_, i) => ["Channel " + i, " channel " + i, "CHANNEL " + i]).flat();
const statuses = ["answered", "answered", "missed", "busy", "cancelled"];
const start = Date.UTC(2026, 10, 1) - (5 * 60 + 30) * 60 * 1000;
const calls = [];
for (let i = 0; i < 180000; i++) {
  const status = pick(statuses);
  calls.push({ id: "r-" + i, operatorId: pick(ops).id, phone: rnd() < 0.05 ? null : pick(phones),
    startedAt: new Date(start + Math.floor(rnd() * 30 * 86400) * 1000).toISOString(),
    durationSec: status === "answered" ? 30 + Math.floor(rnd() * 600) : 0, status, source: pick(sources),
    leadCreated: rnd() < 0.2, dealAmountCents: rnd() < 0.1 ? Math.floor(rnd() * 1e7) : null });
}
for (let i = 0; i < 20000; i++) calls.push({ ...calls[Math.floor(rnd() * 180000)] });
const counted = calls.slice(0, 180000).filter((c) => c.status !== "cancelled").length;
const t0 = performance.now();
const data = aggregateMonth(calls, ops, "2026-11");
const html = renderReport(data);
const ms = Math.round(performance.now() - t0);
console.log(JSON.stringify({ ms, counted, calls: data.totals.calls, duplicate: data.skipped.duplicate, bytes: html.length }));
`;

let result: { ok: boolean; info: string; r?: { ms: number; counted: number; calls: number; duplicate: number } } | undefined;
function measure() {
  if (result) return result;
  const p = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", SCRIPT, new URL("../../", import.meta.url).href],
    { cwd: ROOT, encoding: "utf8", timeout: 60000 }
  );
  const line = (p.stdout || "").trim().split("\n").pop() || "";
  try {
    result = { ok: p.status === 0, info: `status=${p.status} signal=${p.signal} ${(p.stderr || "").slice(0, 300)}`, r: JSON.parse(line) };
  } catch {
    result = { ok: false, info: `status=${p.status} signal=${p.signal} (timed out?) ${(p.stderr || "").slice(0, 300)}` };
  }
  return result;
}

test("200,000 records: aggregated counts match", () => {
  const m = measure();
  assert.ok(m.ok && m.r, m.info);
  assert.equal(m.r.duplicate, 20000);
  assert.equal(m.r.calls, m.r.counted);
});

test(`200,000 records: aggregation and HTML rendering finish under ${LIMIT_MS} ms`, () => {
  const m = measure();
  assert.ok(m.ok && m.r, m.info);
  assert.ok(m.r.ms < LIMIT_MS, `took ${m.r.ms} ms`);
});
