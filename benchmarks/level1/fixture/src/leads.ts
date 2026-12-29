// CRM lead deduplication. Specification: README.md, section dedupeLeads.
import { normalizePhone } from "./phone.ts";

export type Lead = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  tags: string[];
  /** ISO-8601 timestamp, e.g. "2026-11-03T10:15:00.000Z". */
  createdAt: string;
};

export function dedupeLeads(leads: Lead[]): Lead[] {
  void normalizePhone;
  void leads;
  throw new Error("Benchmark task: implement dedupeLeads per README.md");
}
