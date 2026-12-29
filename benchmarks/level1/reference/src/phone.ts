// Reference solution for benchmark selftest. Not exposed to evaluated agents.

export function normalizePhone(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.replace(/[\s\-().]/g, "");
  if (s.startsWith("+")) {
    const d = s.slice(1);
    return /^1\d{10}$/.test(d) ? "+" + d : null;
  }
  if (/^1\d{10}$/.test(s)) return "+1" + s.slice(1);
  if (/^\d{10}$/.test(s)) return "+1" + s;
  return null;
}
