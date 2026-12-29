#!/usr/bin/env node
// Deterministic Level 2 dataset and independent expected-report generator (Node ESM).
// Writes:
//   fixture/data/operators.json
//   fixture/data/calls-2026-11.json
//   hidden/expected-report.json
// Evaluates calendar days in fixed half-hour timezone offset UTC+05:30.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const L2_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(L2_DIR, "fixture", "data");
const HIDDEN_DIR = path.join(L2_DIR, "hidden");

const SEED = 20261110;
const MONTH = "2026-11";
const OFFSET_MINUTES = 5 * 60 + 30;
const OFFSET_MS = OFFSET_MINUTES * 60 * 1000;

const OPERATORS = [
  { id: "op-01", name: "Alice Carter", team: "Sales", active: true },
  { id: "op-02", name: "Daniel Brooks", team: "Sales", active: true },
  { id: "op-03", name: "Samuel Hayes", team: "Sales", active: true },
  { id: "op-04", name: 'Olivia "Liv" Bennett', team: "Sales", active: true },
  { id: "op-05", name: "Maya Lin", team: "Support", active: true },
  { id: "op-06", name: "Lucas Rivera", team: "Support", active: true },
  { id: "op-07", name: "Peter Foster <intern>", team: "Support", active: true },
  { id: "op-08", name: "Elena Morris", team: "Support", active: true },
  { id: "op-09", name: "Liam & Noah", team: "Night Shift", active: true },
  { id: "op-10", name: "Victor Reed", team: "Sales", active: false },
  { id: "op-11", name: "Natalie Price", team: "Support", active: false },
  { id: "op-12", name: "Claire Howard", team: "Sales", active: true },
];

const PROFILE = {
  "op-01": { weight: 14, leadRate: 0.30, shift: [9, 21] },
  "op-02": { weight: 12, leadRate: 0.26, shift: [9, 21] },
  "op-03": { weight: 11, leadRate: 0.22, shift: [9, 21] },
  "op-04": { weight: 10, leadRate: 0.28, shift: [9, 21] },
  "op-05": { weight: 9, leadRate: 0.18, shift: [9, 21] },
  "op-06": { weight: 9, leadRate: 0.20, shift: [9, 21] },
  "op-07": { weight: 6, leadRate: 0.15, shift: [10, 19] },
  "op-08": { weight: 10, leadRate: 0.24, shift: [9, 21] },
  "op-09": { weight: 7, leadRate: 0.20, shift: [0, 9] },
  "op-10": { weight: 8, leadRate: 0.25, shift: [9, 21] },
};

const SOURCES = [
  { key: "marketplace", weight: 30, variants: ["marketplace", "Marketplace", "MARKETPLACE", " marketplace ", "Marketplace "] },
  { key: "website", weight: 22, variants: ["website", "Website", " website"] },
  { key: "search_ads", weight: 17, variants: ["search_ads", "Search_Ads", "SEARCH_ADS"] },
  { key: "referral", weight: 12, variants: ["referral", "Referral"] },
  { key: "directory", weight: 8, variants: ["directory", "DIRECTORY", " Directory"] },
  { key: "social", weight: 6, variants: ["social", "SOCIAL", "Social"] },
  { key: "repeat", weight: 4, variants: ["repeat"] },
  { key: "", weight: 5, variants: ["", "  "] },
];

const STATUSES = ["answered", "missed", "busy", "cancelled"];
const STATUS_WEIGHTS = [62, 20, 10, 8];

function makePrng(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const randInt = (min, maxExclusive) => min + Math.floor(next() * (maxExclusive - min));
  const choice = (arr) => arr[randInt(0, arr.length)];
  const weightedChoice = (items, weights) => {
    const total = weights.reduce((a, b) => a + b, 0);
    let r = next() * total;
    for (let i = 0; i < items.length; i += 1) {
      r -= weights[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  };
  const lognorm = (mu, sigma) => {
    const u1 = Math.max(1e-12, next());
    const u2 = next();
    const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return Math.exp(mu + sigma * z);
  };
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = randInt(0, i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };
  const sample = (arr, k) => {
    const copy = [...arr];
    shuffle(copy);
    return copy.slice(0, k);
  };
  return { next, randInt, choice, weightedChoice, lognorm, shuffle, sample };
}

function formatIsoFromLocalMs(localEpochMs, rng) {
  const utcMs = localEpochMs - OFFSET_MS;
  const k = rng.next();
  if (k < 0.12) {
    const d = new Date(localEpochMs);
    return d.toISOString().slice(0, 19) + "+05:30";
  }
  const u = new Date(utcMs);
  if (k < 0.18) {
    const subSec = rng.choice(["125", "250", "500", "750"]);
    return u.toISOString().slice(0, 19) + "." + subSec + "Z";
  }
  return u.toISOString().slice(0, 19) + "Z";
}

function makeClientPhone(rng) {
  const area = rng.choice(["202", "212", "312", "415", "555", "617", "702", "808"]);
  const subscriber = Array.from({ length: 7 }, () => String(rng.randInt(2, 9))).join("");
  return area + subscriber;
}

function phoneVariant(d10, rng) {
  const k = rng.next();
  if (k < 0.03) return null;
  if (k < 0.05) {
    return rng.choice(["12345", "+442071234567", "anonymous", "1 555 123"]);
  }
  return rng.choice([
    "+1" + d10,
    "1" + d10,
    `1 (${d10.slice(0, 3)}) ${d10.slice(3, 6)}-${d10.slice(6)}`,
    `+1 ${d10.slice(0, 3)} ${d10.slice(3, 6)}-${d10.slice(6)}`,
    d10,
    `${d10.slice(0, 3)}.${d10.slice(3, 6)}.${d10.slice(6)}`,
  ]);
}

function localMomentMs(year, month1, day, minSec, maxSec, rng) {
  const tick = rng.randInt(Math.floor(minSec / 5), Math.floor(maxSec / 5));
  return Date.UTC(year, month1 - 1, day, 0, 0, 0) + tick * 5000;
}

function makeCall(rng, cid, op, localMs, clients) {
  const status = rng.weightedChoice(STATUSES, STATUS_WEIGHTS);
  const leadRate = PROFILE[op]?.leadRate ?? 0.2;
  let duration = 0;
  let lead = false;
  if (status === "answered") {
    duration = Math.max(15, Math.min(1800, Math.round(rng.lognorm(5.2, 0.6) / 5) * 5));
    lead = rng.next() < leadRate;
  } else {
    duration = status === "cancelled" ? rng.randInt(0, 4) : 0;
    lead = rng.next() < 0.01;
  }

  let deal = null;
  if (status === "answered" && lead && rng.next() < 0.65) {
    deal = Math.max(1, Math.floor(rng.lognorm(6.8, 0.7))) * 500;
  } else if (status === "answered" && rng.next() < 0.03) {
    deal = rng.randInt(5, 300) * 1000;
  } else if (status !== "answered" && rng.next() < 0.015) {
    deal = rng.randInt(5, 300) * 1000;
  }

  const srcGroup = rng.weightedChoice(SOURCES, SOURCES.map((s) => s.weight));
  return {
    id: cid,
    operatorId: op,
    phone: phoneVariant(rng.choice(clients), rng),
    startedAt: formatIsoFromLocalMs(localMs, rng),
    durationSec: duration,
    status,
    source: rng.choice(srcGroup.variants),
    leadCreated: lead,
    dealAmountCents: deal,
  };
}

function localDateIndependent(iso) {
  if (typeof iso !== "string" || iso.trim() === "") return null;
  if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(iso)) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return new Date(ms + OFFSET_MS).toISOString().slice(0, 10);
}

function normalizePhoneIndependent(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.replace(/[\s\-().]/g, "");
  if (s.startsWith("+")) {
    return /^1\d{10}$/.test(s.slice(1)) ? s : null;
  }
  if (/^1\d{10}$/.test(s)) return "+1" + s.slice(1);
  if (/^\d{10}$/.test(s)) return "+1" + s;
  return null;
}

function isValidRecord(r) {
  if (typeof r !== "object" || r === null || Array.isArray(r)) return false;
  const keys = ["id", "operatorId", "phone", "startedAt", "durationSec", "status", "source", "leadCreated", "dealAmountCents"];
  for (const k of keys) {
    if (!(k in r)) return false;
  }
  return (
    typeof r.id === "string" && r.id.length > 0 &&
    typeof r.operatorId === "string" &&
    (r.phone === null || typeof r.phone === "string") &&
    localDateIndependent(r.startedAt) !== null &&
    typeof r.durationSec === "number" && Number.isInteger(r.durationSec) && r.durationSec >= 0 &&
    STATUSES.includes(r.status) &&
    typeof r.source === "string" &&
    typeof r.leadCreated === "boolean" &&
    (r.dealAmountCents === null || (typeof r.dealAmountCents === "number" && Number.isInteger(r.dealAmountCents) && r.dealAmountCents >= 0))
  );
}

function generateWithSeed(seed) {
  const rng = makePrng(seed);
  const clients = Array.from({ length: 2600 }, () => makeClientPhone(rng));
  const days = Array.from({ length: 30 }, (_, i) => i + 1);
  const dayWeights = days.map((d) => {
    const dow = new Date(Date.UTC(2026, 10, d)).getUTCDay();
    if (dow === 6) return 0.6;
    if (dow === 0) return 0.35;
    return 1.0;
  });
  const ops = Object.keys(PROFILE);
  const opWeights = ops.map((o) => PROFILE[o].weight);

  let seq = 0;
  const nextId = () => {
    seq += 1;
    return `c-${seq.toString(8).padStart(6, "0")}`;
  };

  const calls = [];
  for (let i = 0; i < 3900; i += 1) {
    const op = rng.weightedChoice(ops, opWeights);
    const pool = op === "op-10" ? days.slice(0, 10) : days;
    const day = rng.weightedChoice(pool, dayWeights.slice(0, pool.length));
    const [h0, h1] = PROFILE[op].shift;
    calls.push(makeCall(rng, nextId(), op, localMomentMs(2026, 11, day, h0 * 3600, h1 * 3600, rng), clients));
  }

  // Early morning Nov 1 in UTC+05:30 (00:00..05:29 local -> still Oct 31 in UTC)
  for (let i = 0; i < 40; i += 1) {
    const op = rng.choice(ops.slice(0, 8));
    calls.push(makeCall(rng, nextId(), op, localMomentMs(2026, 11, 1, 0, OFFSET_MINUTES * 60, rng), clients));
  }

  // Out-of-month calls: Oct 31 and early morning Dec 1 (00:00..05:29 local -> still Nov 30 in UTC)
  for (let i = 0; i < 50; i += 1) {
    const op = rng.choice(ops.slice(0, 9));
    calls.push(makeCall(rng, nextId(), op, localMomentMs(2026, 10, 31, 9 * 3600, 21 * 3600, rng), clients));
  }
  for (let i = 0; i < 50; i += 1) {
    const op = rng.choice(ops.slice(0, 9));
    calls.push(makeCall(rng, nextId(), op, localMomentMs(2026, 12, 1, 0, OFFSET_MINUTES * 60, rng), clients));
  }

  // Unknown operators
  const unknownOps = [...Array(15).fill("op-99"), ...Array(3).fill("op-13"), ...Array(2).fill("OP-01")];
  for (const op of unknownOps) {
    const day = rng.choice(days);
    calls.push(makeCall(rng, nextId(), op, localMomentMs(2026, 11, day, 9 * 3600, 21 * 3600, rng), clients));
  }

  const corrupt = (base, patch) => {
    const copy = { ...base, id: nextId() };
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) {
        delete copy[k];
      } else {
        copy[k] = v;
      }
    }
    return copy;
  };

  const basePool = calls.slice(0, 3900);
  const invalid = [
    ...[
      { durationSec: "120" }, { durationSec: -5 }, { durationSec: 12.5 }, { durationSec: null },
      { durationSec: true }, { status: "ANSWERED" }, { status: "dropped" }, { status: null },
      { startedAt: "31/11/2026 10:00" }, { startedAt: "" }, { startedAt: "yesterday" }, { startedAt: undefined },
      { leadCreated: "yes" }, { leadCreated: 1 }, { dealAmountCents: 1999.5 }, { dealAmountCents: -100 },
      { dealAmountCents: "1500" }, { id: "" }, { id: 12345 }, { operatorId: undefined }, { operatorId: 7 },
      { phone: undefined }, { phone: 15551234567 }, { source: null }, { source: undefined },
    ].map((patch) => corrupt(rng.choice(basePool), patch)),
    null,
    "malformed_entry",
    [],
    42,
  ];

  rng.shuffle(calls);
  calls.push(...invalid);
  rng.shuffle(calls);

  const inMonth = calls.filter((c) => isValidRecord(c) && c.operatorId in PROFILE && c.startedAt.startsWith("2026-11-1"));

  // 3 invalid twins inserted BEFORE valid records (must not claim id)
  for (const orig of rng.sample(inMonth, 3)) {
    const idx = calls.indexOf(orig);
    const twin = { ...orig, durationSec: "80" };
    calls.splice(rng.randInt(0, idx + 1), 0, twin);
  }

  // 20 duplicates inserted AFTER valid records (12 exact, 8 mutated fields)
  const dupTargets = rng.sample(inMonth, 20);
  for (let n = 0; n < dupTargets.length; n += 1) {
    const orig = dupTargets[n];
    const idx = calls.indexOf(orig);
    const dup = { ...orig };
    if (n >= 12) {
      dup.status = "answered";
      dup.durationSec = orig.durationSec + 300;
      dup.dealAmountCents = 8_800_000;
    }
    calls.splice(rng.randInt(idx + 1, calls.length + 1), 0, dup);
  }

  return calls;
}

function aggregateIndependent(rawCalls, operators, month) {
  const known = new Map(operators.map((o) => [o.id, o]));
  const skipped = { invalid: 0, duplicate: 0, unknown_operator: 0, out_of_month: 0 };
  const seen = new Set();
  const counted = [];

  for (const r of rawCalls) {
    if (!isValidRecord(r)) {
      skipped.invalid += 1;
      continue;
    }
    if (seen.has(r.id)) {
      skipped.duplicate += 1;
      continue;
    }
    seen.add(r.id);
    if (!known.has(r.operatorId)) {
      skipped.unknown_operator += 1;
      continue;
    }
    const day = localDateIndependent(r.startedAt);
    if (day.slice(0, 7) !== month) {
      skipped.out_of_month += 1;
      continue;
    }
    if (r.status !== "cancelled") {
      counted.push([r, day]);
    }
  }

  const zero = () => ({ calls: 0, answered: 0, leads: 0, talkSec: 0, revenueCents: 0 });
  const totals = zero();
  const perOp = new Map(operators.map((o) => [o.id, zero()]));
  const [y, m] = month.split("-").map(Number);
  const nDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const perDay = new Map(
    Array.from({ length: nDays }, (_, i) => {
      const d = `${month}-${String(i + 1).padStart(2, "0")}`;
      return [d, { date: d, calls: 0, answered: 0 }];
    })
  );
  const phones = new Set();
  const sources = new Map();

  const add = (acc, c) => {
    acc.calls += 1;
    if (c.status === "answered") {
      acc.answered += 1;
      if (c.leadCreated) acc.leads += 1;
      acc.talkSec += c.durationSec;
      acc.revenueCents += c.dealAmountCents ?? 0;
    }
  };

  for (const [c, day] of counted) {
    add(totals, c);
    add(perOp.get(c.operatorId), c);
    const ds = perDay.get(day);
    ds.calls += 1;
    if (c.status === "answered") ds.answered += 1;
    const p = normalizePhoneIndependent(c.phone);
    if (p) phones.add(p);
    if (c.status === "answered" && c.leadCreated) {
      const s = c.source.trim().toLowerCase() || "unknown";
      sources.set(s, (sources.get(s) ?? 0) + 1);
    }
  }

  const rows = operators
    .filter((o) => o.active || perOp.get(o.id).calls > 0)
    .map((o) => ({ id: o.id, name: o.name, ...perOp.get(o.id) }));

  rows.sort((a, b) =>
    b.revenueCents - a.revenueCents ||
    b.answered - a.answered ||
    a.name.localeCompare(b.name, "en") ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );

  const topSources = [...sources.entries()]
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

function main() {
  const calls = generateWithSeed(SEED);
  const expected = aggregateIndependent(calls, OPERATORS, MONTH);
  const callsText = "[\n" + calls.map((c) => JSON.stringify(c)).join(",\n") + "\n]\n";
  const expectedText = JSON.stringify(expected, null, 2) + "\n";

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(HIDDEN_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, "operators.json"), JSON.stringify(OPERATORS, null, 2) + "\n", "utf8");
  fs.writeFileSync(path.join(DATA_DIR, `calls-${MONTH}.json`), callsText, "utf8");
  fs.writeFileSync(path.join(HIDDEN_DIR, "expected-report.json"), expectedText, "utf8");

  console.log(`[gen-data] seed=${SEED}, records=${calls.length}, counted=${expected.totals.calls}, skipped=${JSON.stringify(expected.skipped)}`);
}

main();
