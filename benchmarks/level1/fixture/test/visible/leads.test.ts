import test from "node:test";
import assert from "node:assert/strict";
import { dedupeLeads, type Lead } from "../../src/leads.ts";

test("two leads sharing the same phone in different formats merge into one", () => {
  const leads: Lead[] = [
    { id: "a", name: "John", phone: "+1 555 345-6789", email: null, tags: ["marketplace"], createdAt: "2026-11-01T09:00:00.000Z" },
    { id: "b", name: "John Carter", phone: "15553456789", email: null, tags: ["call"], createdAt: "2026-11-02T09:00:00.000Z" },
  ];
  assert.deepEqual(dedupeLeads(leads), [
    { id: "a", name: "John Carter", phone: "+15553456789", email: null, tags: ["marketplace", "call"], createdAt: "2026-11-01T09:00:00.000Z" },
  ]);
});
