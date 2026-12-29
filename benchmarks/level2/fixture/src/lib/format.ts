// UI number formatting helpers. All screens and HTML reports MUST format numbers
// exclusively through these functions (see docs/conventions.md).

/** Narrow no-break space: thousands group separator. */
export const NNBSP = "\u202f";
/** Placeholder when a ratio cannot be computed (division by zero). */
export const NA = "N/A";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, NNBSP);
}

/** 1234567 -> "1\u202f234\u202f567" (grouped with narrow no-break spaces). */
export function formatInt(n: number): string {
  if (!Number.isInteger(n)) throw new RangeError("formatInt: expected integer");
  return (n < 0 ? "-" : "") + group(String(Math.abs(n)));
}

/** Percentage part/whole with 1 decimal place, half-up: (1, 8) -> "12.5%". whole = 0 -> "N/A". */
export function formatPercent(part: number, whole: number): string {
  if (!Number.isInteger(part) || !Number.isInteger(whole) || part < 0 || whole < 0) {
    throw new RangeError("formatPercent: expected non-negative integers");
  }
  if (whole === 0) return NA;
  const tenths = Math.floor((part * 2000 + whole) / (2 * whole));
  return `${group(String(Math.floor(tenths / 10)))}.${tenths % 10}%`;
}

/** Amount in integer cents -> "$12\u202f345.67". */
export function formatMoney(cents: number): string {
  if (!Number.isInteger(cents)) throw new RangeError("formatMoney: expected integer cents");
  const a = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}$${group(String(Math.floor(a / 100)))}.${String(a % 100).padStart(2, "0")}`;
}

/** Seconds -> "m:ss" or "h:mm:ss": 75 -> "1:15", 3725 -> "1:02:05". */
export function formatDuration(sec: number): string {
  if (!Number.isInteger(sec) || sec < 0) throw new RangeError("formatDuration: expected integer seconds >= 0");
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** "2026-11" -> "November 2026". */
export function formatMonth(month: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw new RangeError("formatMonth: expected YYYY-MM");
  return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}
