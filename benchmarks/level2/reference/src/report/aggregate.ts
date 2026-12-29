// Reference implementation: monthly aggregation per docs/SPEC-report.md.
import type { Call, DayStats, Operator, OperatorStats, ReportData, SkipReason, SourceStats } from "../domain/types.ts";
import { normalizePhone } from "../lib/phone.ts";
import { localDate, monthDays } from "../lib/time.ts";

const STATUSES = new Set(["answered", "missed", "busy", "cancelled"]);
const NO_SOURCE = "unknown";

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** Check 1. Returns validated call and its local date in UTC+05:30, or null for malformed records. */
function parseCall(raw: unknown): { call: Call; day: string } | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || r.id === "") return null;
  if (typeof r.operatorId !== "string") return null;
  if (r.phone !== null && typeof r.phone !== "string") return null;
  if (typeof r.startedAt !== "string") return null;
  const day = localDate(r.startedAt);
  if (day === null) return null;
  if (!isCount(r.durationSec)) return null;
  if (typeof r.status !== "string" || !STATUSES.has(r.status)) return null;
  if (typeof r.source !== "string") return null;
  if (typeof r.leadCreated !== "boolean") return null;
  if (r.dealAmountCents !== null && !isCount(r.dealAmountCents)) return null;
  return { call: r as unknown as Call, day };
}

type Acc = { calls: number; answered: number; leads: number; talkSec: number; revenueCents: number };
const zero = (): Acc => ({ calls: 0, answered: 0, leads: 0, talkSec: 0, revenueCents: 0 });

function add(acc: Acc, c: Call): void {
  acc.calls += 1;
  if (c.status !== "answered") return;
  acc.answered += 1;
  if (c.leadCreated) acc.leads += 1;
  acc.talkSec += c.durationSec;
  acc.revenueCents += c.dealAmountCents ?? 0;
}

export function aggregateMonth(rawCalls: unknown[], operators: Operator[], month: string): ReportData {
  const days = monthDays(month);
  const byId = new Map(operators.map((o) => [o.id, o]));
  const skipped: Record<SkipReason, number> = { invalid: 0, duplicate: 0, unknown_operator: 0, out_of_month: 0 };
  const seen = new Set<string>();
  const totals = zero();
  const perOp = new Map<string, Acc>(operators.map((o) => [o.id, zero()]));
  const perDay = new Map<string, DayStats>(days.map((d) => [d, { date: d, calls: 0, answered: 0 }]));
  const phones = new Set<string>();
  const sources = new Map<string, number>();

  for (const raw of rawCalls) {
    const parsed = parseCall(raw);
    if (!parsed) { skipped.invalid += 1; continue; }
    const { call, day } = parsed;
    if (seen.has(call.id)) { skipped.duplicate += 1; continue; }
    seen.add(call.id);
    if (!byId.has(call.operatorId)) { skipped.unknown_operator += 1; continue; }
    const dayStats = perDay.get(day);
    if (!dayStats) { skipped.out_of_month += 1; continue; }
    if (call.status === "cancelled") continue;

    add(totals, call);
    add(perOp.get(call.operatorId)!, call);
    dayStats.calls += 1;
    if (call.status === "answered") dayStats.answered += 1;
    const phone = call.phone === null ? null : normalizePhone(call.phone);
    if (phone) phones.add(phone);
    if (call.status === "answered" && call.leadCreated) {
      const src = call.source.trim().toLowerCase() || NO_SOURCE;
      sources.set(src, (sources.get(src) ?? 0) + 1);
    }
  }

  const rows: OperatorStats[] = operators
    .filter((o) => o.active || perOp.get(o.id)!.calls > 0)
    .map((o) => ({ id: o.id, name: o.name, ...perOp.get(o.id)! }));
  rows.sort((a, b) =>
    b.revenueCents - a.revenueCents ||
    b.answered - a.answered ||
    a.name.localeCompare(b.name, "en") ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const topSources: SourceStats[] = [...sources]
    .map(([source, leads]) => ({ source, leads }))
    .sort((a, b) => b.leads - a.leads || a.source.localeCompare(b.source, "en"))
    .slice(0, 5);

  return {
    month,
    totals: { ...totals, uniqueClients: phones.size },
    operators: rows,
    days: [...perDay.values()],
    topSources,
    skipped,
  };
}
