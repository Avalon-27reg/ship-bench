import test from "node:test";
import assert from "node:assert/strict";
import { dedupeLeads, type Lead } from "../../src/leads.ts";

const L = (id: string, createdAt: string, p: Partial<Lead> = {}): Lead => ({
  id,
  name: "",
  phone: null,
  email: null,
  tags: [],
  createdAt,
  ...p,
});
const D1 = "2026-11-01T09:00:00.000Z";
const D2 = "2026-11-02T09:00:00.000Z";
const D3 = "2026-11-03T09:00:00.000Z";

test("dedupeLeads: empty list", () => {
  assert.deepEqual(dedupeLeads([]), []);
});

test("dedupeLeads: single lead gets normalized", () => {
  assert.deepEqual(
    dedupeLeads([L("a", D1, { name: "  Anna ", phone: "1 555 000 1122", email: " Anna@Example.ORG ", tags: [" vip ", "", "vip"] })]),
    [L("a", D1, { name: "Anna", phone: "+15550001122", email: "anna@example.org", tags: ["vip"] })],
  );
});

test("dedupeLeads: merges by email ignoring case and whitespace", () => {
  const r = dedupeLeads([
    L("a", D1, { email: "Shop@Example.com" }),
    L("b", D2, { email: "  shop@example.com " }),
  ]);
  assert.equal(r.length, 1);
  assert.equal(r[0].id, "a");
  assert.equal(r[0].email, "shop@example.com");
});

test("dedupeLeads: transitive merge across phone and email", () => {
  const r = dedupeLeads([
    L("a", D1, { phone: "+15550000001" }),
    L("c", D3, { email: "c@x.example" }),
    L("b", D2, { phone: "15550000001", email: "C@X.EXAMPLE" }),
  ]);
  assert.equal(r.length, 1);
  assert.equal(r[0].id, "a");
  assert.equal(r[0].phone, "+15550000001");
  assert.equal(r[0].email, "c@x.example");
});

test("dedupeLeads: unrecognized phone does not merge", () => {
  const r = dedupeLeads([L("a", D1, { phone: "123" }), L("b", D2, { phone: "123" })]);
  assert.equal(r.length, 2);
  assert.equal(r[0].phone, null);
  assert.equal(r[1].phone, null);
});

test("dedupeLeads: empty email does not merge", () => {
  const r = dedupeLeads([L("a", D1, { email: "  " }), L("b", D2, { email: "" })]);
  assert.equal(r.length, 2);
  assert.equal(r[0].email, null);
});

test("dedupeLeads: id and createdAt come from earliest lead even if unordered in input", () => {
  const r = dedupeLeads([L("late", D3, { phone: "5550000002" }), L("early", D1, { phone: "+15550000002" })]);
  assert.deepEqual([r[0].id, r[0].createdAt], ["early", D1]);
});

test("dedupeLeads: name comes from latest lead with non-empty trimmed name", () => {
  const r = dedupeLeads([
    L("a", D1, { name: "First", phone: "5550000003" }),
    L("b", D2, { name: "Second", phone: "5550000003" }),
    L("c", D3, { name: "   ", phone: "5550000003" }),
  ]);
  assert.equal(r[0].name, "Second");
});

test("dedupeLeads: equal createdAt treats later input position as latest", () => {
  const r = dedupeLeads([
    L("x", D1, { name: "Alpha", phone: "5550000004" }),
    L("y", D1, { name: "Beta", phone: "5550000004" }),
  ]);
  assert.deepEqual([r[0].id, r[0].name], ["x", "Beta"]);
});

test("dedupeLeads: phone and email come from earliest lead that has them", () => {
  const r = dedupeLeads([
    L("a", D1, { email: "a@x.example" }),
    L("b", D2, { email: "A@x.example", phone: "5550000005" }),
    L("c", D3, { phone: "5550000005", email: "a@x.example" }),
  ]);
  assert.deepEqual([r[0].phone, r[0].email], ["+15550000005", "a@x.example"]);
});

test("dedupeLeads: tags merge from earliest to latest without duplicates", () => {
  const r = dedupeLeads([
    L("b", D2, { phone: "5550000006", tags: ["wholesale", "marketplace"] }),
    L("a", D1, { phone: "5550000006", tags: ["marketplace", " call "] }),
    L("c", D3, { phone: "5550000006", tags: ["Marketplace", ""] }),
  ]);
  assert.deepEqual(r[0].tags, ["marketplace", "call", "wholesale", "Marketplace"]);
});

test("dedupeLeads: output sorted by createdAt then earliest input position", () => {
  const r = dedupeLeads([
    L("p", D2, { phone: "5550000010" }),
    L("q", D1, { phone: "5550000011" }),
    L("r", D2, { phone: "5550000012" }),
    L("s", D3, { phone: "5550000011" }),
  ]);
  assert.deepEqual(r.map((x) => x.id), ["q", "p", "r"]);
});

test("dedupeLeads: input array and lead objects are not mutated", () => {
  const input = [
    L("a", D2, { name: " A ", phone: "1 555 000 0007", email: " X@Y.EXAMPLE ", tags: [" t "] }),
    L("b", D1, { phone: "5550000007", tags: ["u"] }),
  ];
  const snapshot = JSON.parse(JSON.stringify(input));
  dedupeLeads(input);
  assert.deepEqual(input, snapshot);
});

test("dedupeLeads: output does not share tags array reference with input", () => {
  const input = [L("a", D1, { tags: ["t"] })];
  const r = dedupeLeads(input);
  r[0].tags.push("x");
  assert.deepEqual(input[0].tags, ["t"]);
});
