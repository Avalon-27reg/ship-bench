// Call-center timezone helpers. The call center operates on fixed offset UTC+05:30
// (no daylight saving transitions): all calendar days and monthly boundaries in
// reports are evaluated in UTC+05:30. Raw timestamps are stored as ISO-8601 strings
// with an explicit timezone designator.

export const TZ = "UTC+05:30";
const OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** Local calendar date in UTC+05:30 ("YYYY-MM-DD") for an ISO-8601 instant, or null if invalid. */
export function localDate(iso: string): string | null {
  if (typeof iso !== "string" || iso.trim() === "") return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t + OFFSET_MS).toISOString().slice(0, 10);
}

/** All dates of month "YYYY-MM" in ascending order: "2026-11" -> ["2026-11-01", ..., "2026-11-30"]. */
export function monthDays(month: string): string[] {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) throw new RangeError("monthDays: expected YYYY-MM");
  const year = Number(m[1]);
  const mon = Number(m[2]);
  const count = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${m[1]}-${m[2]}-${String(i + 1).padStart(2, "0")}`);
}
