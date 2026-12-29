import test from "node:test";
import assert from "node:assert/strict";
import { aggregateMonth } from "../../src/report/aggregate.ts";
import type { Operator } from "../../src/domain/types.ts";

const operators: Operator[] = [
  { id: "op-1", name: "Alice Carter", team: "Sales", active: true },
  { id: "op-2", name: "Daniel Brooks", team: "Sales", active: true },
];

const call = (over: Record<string, unknown>) => ({
  id: "c1",
  operatorId: "op-1",
  phone: "+15551234567",
  startedAt: "2026-11-10T03:00:00Z",
  durationSec: 120,
  status: "answered",
  source: "marketplace",
  leadCreated: false,
  dealAmountCents: null,
  ...over,
});

test("basic month: totals, operators, skipped counts", () => {
  const data = aggregateMonth([
    call({ id: "c1", leadCreated: true, dealAmountCents: 150000 }),
    call({ id: "c2", operatorId: "op-2", status: "missed", durationSec: 0, phone: "15557654321" }),
    call({ id: "c3", durationSec: "long" }),
  ], operators, "2026-11");

  assert.equal(data.month, "2026-11");
  assert.deepEqual(data.totals, { calls: 2, answered: 1, leads: 1, talkSec: 120, revenueCents: 150000, uniqueClients: 2 });
  assert.deepEqual(data.operators.map((o) => o.id), ["op-1", "op-2"]);
  assert.equal(data.days.length, 30);
  assert.deepEqual(data.topSources, [{ source: "marketplace", leads: 1 }]);
  assert.deepEqual(data.skipped, { invalid: 1, duplicate: 0, unknown_operator: 0, out_of_month: 0 });
});
