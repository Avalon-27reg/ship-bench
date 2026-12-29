// LEGACY DAILY CALL COUNTER FOR EXTERNAL ERP EXPORT.
// DO NOT MODIFY: external ERP integration expects UTC day slicing in this exact shape.

export function dailyCountsUtc(calls: Array<{ startedAt: string; status: string }>): Record<string, number> {
  var out: Record<string, number> = {};
  for (var i = 0; i < calls.length; i++) {
    if (calls[i].status == "cancelled") continue;
    var day = calls[i].startedAt.substring(0, 10);
    out[day] = (out[day] || 0) + 1;
  }
  return out;
}
