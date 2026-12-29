import test from "node:test";
import assert from "node:assert/strict";
import { exportLeadsCsv } from "../../src/legacy/export-csv.ts";

test("legacy ERP CSV export format remains intact", () => {
  const csv = exportLeadsCsv([
    { id: "a", name: 'Acme "North" LLC', phone: "+15553456789", email: "sales@acmenorth.example", tags: ["marketplace", "wholesale"], createdAt: "2026-11-01T09:00:00.000Z" },
    { id: "b", name: "", phone: null, email: null, tags: [], createdAt: "2026-11-02T09:00:00.000Z" },
  ]);
  assert.equal(
    csv,
    "ID;NAME;PHONE;EMAIL;TAGS;CREATED\r\n" +
      'a;"Acme ""North"" LLC";+15553456789;sales@acmenorth.example;marketplace,wholesale;2026-11-01\r\n' +
      'b;"";;;;2026-11-02\r\n',
  );
});
