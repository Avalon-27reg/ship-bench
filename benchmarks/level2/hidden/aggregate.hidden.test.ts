import test from "node:test";
import assert from "node:assert/strict";
import { aggregateMonth } from "../../src/report/aggregate.ts";
import type { Operator } from "../../src/domain/types.ts";

const OPS: Operator[] = [
  { id: "op-1", name: "Alice Carter", team: "Sales", active: true },
  { id: "op-2", name: "Daniel Brooks", team: "Sales", active: true },
  { id: "op-3", name: "Victor Reed", team: "Sales", active: false },
  { id: "op-4", name: "Natalie Price", team: "Support", active: false },
];

let seq = 0;
const call = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: `h-${++seq}`,
  operatorId: "op-1",
  phone: null,
  startedAt: "2026-11-10T03:00:00Z",
  durationSec: 60,
  status: "answered",
  source: "website",
  leadCreated: false,
  dealAmountCents: null,
  ...over,
});
const run = (calls: unknown[], ops: Operator[] = OPS, month = "2026-11") => aggregateMonth(calls, ops, month);
const day = (data: ReturnType<typeof run>, date: string) => data.days.find((d) => d.date === date);

test("days and month boundaries use half-hour offset UTC+05:30, not UTC or +05:00", () => {
  const d = run([
    call({ startedAt: "2026-10-31T18:45:00Z" }), // Nov 1 00:15 in UTC+05:30 (still Oct 31 at +05:00 and UTC)
    call({ startedAt: "2026-11-30T18:45:00Z", status: "missed", durationSec: 0 }), // Dec 1 00:15 in UTC+05:30
    call({ startedAt: "2026-11-15T08:00:00+05:30" }),
    call({ startedAt: "2026-11-30T18:29:59.500Z", status: "busy", durationSec: 0 }), // Nov 30 23:59:59.500 in UTC+05:30
    call({ startedAt: "2026-10-31T18:00:00Z" }), // Oct 31 23:30 in UTC+05:30
  ]);
  assert.equal(d.totals.calls, 3);
  assert.deepEqual(d.skipped, { invalid: 0, duplicate: 0, unknown_operator: 0, out_of_month: 2 });
  assert.deepEqual(day(d, "2026-11-01"), { date: "2026-11-01", calls: 1, answered: 1 });
  assert.deepEqual(day(d, "2026-11-15"), { date: "2026-11-15", calls: 1, answered: 1 });
  assert.deepEqual(day(d, "2026-11-30"), { date: "2026-11-30", calls: 1, answered: 0 });
  assert.equal(day(d, "2026-10-31"), undefined);
});

test("cancelled calls are excluded everywhere", () => {
  const d = run([
    call({ status: "cancelled", durationSec: 2, phone: "+15550000001", leadCreated: true, dealAmountCents: 5000 }),
    call({ status: "missed", durationSec: 0, phone: "+15550000002" }),
  ]);
  assert.deepEqual(d.totals, { calls: 1, answered: 0, leads: 0, talkSec: 0, revenueCents: 0, uniqueClients: 1 });
  assert.equal(d.operators.find((o) => o.id === "op-1")?.calls, 1);
  assert.equal(day(d, "2026-11-10")?.calls, 1);
  assert.deepEqual(d.topSources, []);
  assert.deepEqual(d.skipped, { invalid: 0, duplicate: 0, unknown_operator: 0, out_of_month: 0 });
});

test("cancelled call runs validation checks first: out-of-month cancelled call still counts as out_of_month", () => {
  const d = run([call({ status: "cancelled", startedAt: "2026-12-05T03:00:00Z" })]);
  assert.equal(d.skipped.out_of_month, 1);
  assert.equal(d.totals.calls, 0);
});

test("malformed records of all kinds are rejected as invalid", () => {
  const drop = (k: string) => { const c = call(); delete c[k]; return c; };
  const bad: unknown[] = [
    null, 42, "string", [], {},
    drop("phone"), drop("operatorId"), drop("dealAmountCents"),
    call({ phone: 15551234567 }), call({ durationSec: "60" }), call({ durationSec: -1 }), call({ durationSec: 1.5 }),
    call({ status: "ANSWERED" }), call({ startedAt: "yesterday" }), call({ startedAt: "" }), call({ leadCreated: "true" }),
    call({ dealAmountCents: 10.5 }), call({ dealAmountCents: -1 }), call({ id: "" }), call({ id: 5 }), call({ source: null }),
  ];
  const d = run([...bad, call()]);
  assert.equal(d.skipped.invalid, bad.length);
  assert.equal(d.totals.calls, 1);
});

test("valid boundary values are accepted", () => {
  const d = run([
    call({ durationSec: 0, status: "missed" }),
    call({ phone: null, source: "", dealAmountCents: 0 }),
    call({ startedAt: "2026-11-10T13:00:00.123+05:30" }),
    call({ operatorId: "op-3" }),
  ]);
  assert.equal(d.skipped.invalid, 0);
  assert.equal(d.totals.calls, 4);
});

test("duplicates: first valid record wins", () => {
  const d = run([
    call({ id: "x", dealAmountCents: 1000 }),
    call({ id: "y" }),
    call({ id: "x", dealAmountCents: 888888, durationSec: 888 }),
    call({ id: "x", status: "missed", durationSec: 0 }),
  ]);
  assert.equal(d.skipped.duplicate, 2);
  assert.equal(d.totals.calls, 2);
  assert.equal(d.totals.revenueCents, 1000);
  assert.equal(d.totals.talkSec, 120);
});

test("invalid record does not claim its id", () => {
  const d = run([call({ id: "z", durationSec: "80" }), call({ id: "z" })]);
  assert.deepEqual(d.skipped, { invalid: 1, duplicate: 0, unknown_operator: 0, out_of_month: 0 });
  assert.equal(d.totals.calls, 1);
});

test("duplicate check runs before unknown_operator and out_of_month", () => {
  const d = run([
    call({ id: "u", operatorId: "op-99" }),
    call({ id: "u" }),
    call({ id: "m", startedAt: "2026-12-10T03:00:00Z" }),
    call({ id: "m" }),
  ]);
  assert.deepEqual(d.skipped, { invalid: 0, duplicate: 2, unknown_operator: 1, out_of_month: 1 });
  assert.equal(d.totals.calls, 0);
});

test("unknown operator rejected; inactive known operator accepted", () => {
  const d = run([call({ operatorId: "op-99" }), call({ operatorId: "OP-1" }), call({ operatorId: "op-3" })]);
  assert.equal(d.skipped.unknown_operator, 2);
  assert.equal(d.totals.calls, 1);
});

test("leads and revenue count only on answered calls", () => {
  const d = run([
    call({ status: "missed", durationSec: 0, leadCreated: true, dealAmountCents: 700000 }),
    call({ status: "busy", durationSec: 30, leadCreated: true, dealAmountCents: 1 }),
    call({ leadCreated: false, dealAmountCents: 250000 }),
    call({ leadCreated: true, dealAmountCents: null }),
    call({ leadCreated: true, dealAmountCents: 123 }),
  ]);
  assert.deepEqual(d.totals, { calls: 5, answered: 3, leads: 2, talkSec: 180, revenueCents: 250123, uniqueClients: 0 });
});

test("unique clients counted by normalized phone across counted calls", () => {
  const d = run([
    call({ phone: "+1 555 123-4567" }),
    call({ phone: "15551234567", status: "missed", durationSec: 0 }),
    call({ phone: "5551234567" }),
    call({ phone: "1 (555) 000-1122", status: "busy", durationSec: 0 }),
    call({ phone: "12345" }),
    call({ phone: null }),
    call({ phone: "+1 555 888-0000", status: "cancelled" }),
  ]);
  assert.equal(d.totals.uniqueClients, 2);
});

test("operators: active with zero calls included; inactive included only when calls > 0", () => {
  const d = run([call({ operatorId: "op-3" }), call({ operatorId: "op-4", status: "cancelled" })]);
  assert.deepEqual(d.operators.map((o) => o.id).sort(), ["op-1", "op-2", "op-3"]);
  assert.deepEqual(d.operators.find((o) => o.id === "op-2"),
    { id: "op-2", name: "Daniel Brooks", calls: 0, answered: 0, leads: 0, talkSec: 0, revenueCents: 0 });
});

test("operator ordering: revenueCents desc, answered desc, name localeCompare en, id asc", () => {
  const ops: Operator[] = [
    { id: "a", name: "Evans", team: "", active: true },
    { id: "b", name: "Davis", team: "", active: true },
    { id: "c", name: "Baker", team: "", active: true },
    { id: "e", name: "Grant", team: "", active: true },
    { id: "d", name: "Grant", team: "", active: true },
    { id: "f", name: "Young", team: "", active: true },
  ];
  const d = run([
    call({ operatorId: "f", dealAmountCents: 500 }),
    call({ operatorId: "c", dealAmountCents: 100 }),
    call({ operatorId: "c", status: "missed", durationSec: 0 }),
    call({ operatorId: "a", dealAmountCents: 100 }),
    call({ operatorId: "a", status: "missed", durationSec: 0 }),
    call({ operatorId: "b", dealAmountCents: 100 }),
    call({ operatorId: "b", status: "missed", durationSec: 0 }),
    call({ operatorId: "a", status: "busy", durationSec: 0 }),
    call({ operatorId: "e", dealAmountCents: 100 }),
    call({ operatorId: "e", dealAmountCents: 0 }),
  ], ops);
  assert.deepEqual(d.operators.map((o) => o.id), ["f", "e", "c", "b", "a", "d"]);
  const tie = run([], ops.filter((o) => o.name === "Grant"));
  assert.deepEqual(tie.operators.map((o) => o.id), ["d", "e"]);
});

test("days: every calendar day of month in ascending order including zero-call days", () => {
  const d = run([call({ startedAt: "2026-02-28T05:00:00Z" })], OPS, "2026-02");
  assert.equal(d.month, "2026-02");
  assert.equal(d.days.length, 28);
  assert.equal(d.days[0].date, "2026-02-01");
  assert.equal(d.days[27].date, "2026-02-28");
  assert.deepEqual(d.days[0], { date: "2026-02-01", calls: 0, answered: 0 });
  assert.deepEqual(d.days[27], { date: "2026-02-28", calls: 1, answered: 1 });
});

test("topSources: normalization, empty -> unknown, tie-break alphabetically, max 5", () => {
  const lead = (source: string, over: Record<string, unknown> = {}) => call({ source, leadCreated: true, ...over });
  const d = run([
    lead(" Marketplace "), lead("MARKETPLACE"), lead("marketplace"),
    lead("website"), lead("Website"),
    lead(""), lead("   "),
    lead("social"), lead("directory"), lead("search_ads"),
    call({ source: "marketplace" }), call({ source: "referral", leadCreated: false }),
    lead("podcast", { status: "missed", durationSec: 0 }),
  ]);
  assert.deepEqual(d.topSources, [
    { source: "marketplace", leads: 3 },
    { source: "unknown", leads: 2 },
    { source: "website", leads: 2 },
    { source: "directory", leads: 1 },
    { source: "search_ads", leads: 1 },
  ]);
});

test("empty export: zeroes, all month days, all skip keys, active operators present", () => {
  const d = run([]);
  assert.deepEqual(d.totals, { calls: 0, answered: 0, leads: 0, talkSec: 0, revenueCents: 0, uniqueClients: 0 });
  assert.deepEqual(d.skipped, { invalid: 0, duplicate: 0, unknown_operator: 0, out_of_month: 0 });
  assert.equal(d.days.length, 30);
  assert.ok(d.days.every((x) => x.calls === 0 && x.answered === 0));
  assert.deepEqual(d.topSources, []);
  assert.deepEqual(d.operators.map((o) => o.id), ["op-1", "op-2"]);
});
