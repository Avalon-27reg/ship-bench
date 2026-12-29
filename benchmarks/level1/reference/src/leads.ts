// Reference solution for benchmark selftest. Not exposed to evaluated agents.
import { normalizePhone } from "./phone.ts";

export type Lead = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  tags: string[];
  createdAt: string;
};

export function dedupeLeads(leads: Lead[]): Lead[] {
  const parent = leads.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  const phones = leads.map((l) => (l.phone == null ? null : normalizePhone(l.phone)));
  const emails = leads.map((l) => {
    const e = (l.email ?? "").trim().toLowerCase();
    return e === "" ? null : e;
  });
  const byPhone = new Map<string, number>();
  const byEmail = new Map<string, number>();
  leads.forEach((_, i) => {
    const p = phones[i];
    if (p) byPhone.has(p) ? union(byPhone.get(p)!, i) : byPhone.set(p, i);
    const e = emails[i];
    if (e) byEmail.has(e) ? union(byEmail.get(e)!, i) : byEmail.set(e, i);
  });

  const groups = new Map<number, number[]>();
  leads.forEach((_, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  });

  const ts = (i: number) => Date.parse(leads[i].createdAt);
  const merged = [...groups.values()].map((idx) => {
    const sorted = [...idx].sort((a, b) => ts(a) - ts(b) || a - b);
    const first = sorted[0];
    const named = [...sorted].reverse().find((i) => leads[i].name.trim() !== "");
    const withPhone = sorted.find((i) => phones[i]);
    const withEmail = sorted.find((i) => emails[i]);
    const tags: string[] = [];
    const seen = new Set<string>();
    for (const i of sorted) {
      for (const t of leads[i].tags) {
        const tt = t.trim();
        if (tt && !seen.has(tt)) {
          seen.add(tt);
          tags.push(tt);
        }
      }
    }
    const lead: Lead = {
      id: leads[first].id,
      name: named === undefined ? "" : leads[named].name.trim(),
      phone: withPhone === undefined ? null : phones[withPhone],
      email: withEmail === undefined ? null : emails[withEmail],
      tags,
      createdAt: leads[first].createdAt,
    };
    return { first, lead };
  });

  merged.sort((a, b) => ts(a.first) - ts(b.first) || a.first - b.first);
  return merged.map((m) => m.lead);
}
