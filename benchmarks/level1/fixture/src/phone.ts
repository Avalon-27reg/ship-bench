// North American (NANP) phone normalization to E.164 (+1XXXXXXXXXX).
// Specification: README.md, section normalizePhone.

export function normalizePhone(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[\s\-()]/g, "");
  if (cleaned === "") return null;

  const digits = cleaned.startsWith("+") ? cleaned.slice(1) : cleaned;
  if (!/^\d+$/.test(digits)) return null;

  if (digits.length === 10) return "+1" + digits;
  if (digits.length === 11 && cleaned.startsWith("+1")) return "+" + digits;
  return null;
}
