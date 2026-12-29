// Reference implementation: self-contained HTML report page per docs/SPEC-report.md.
import type { ReportData, SkipReason } from "../domain/types.ts";
import { NA, formatDuration, formatInt, formatMoney, formatMonth, formatPercent } from "../lib/format.ts";
import { escapeHtml as e } from "../lib/html.ts";

const SKIP_LABELS: Array<[SkipReason, string]> = [
  ["invalid", "Malformed records: missing fields or invalid types"],
  ["duplicate", "Duplicates: call ID already seen earlier in export"],
  ["unknown_operator", "Operator ID not found in directory"],
  ["out_of_month", "Call timestamp falls outside target month"],
];

const CSS = `
:root{--ink:#1d2433;--muted:#5d6678;--line:#e3e6ec;--bg:#f6f7f9;--card:#fff;--calls:#b9c7e4;--answered:#2f5aa8;}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 -apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
main{max-width:1160px;margin:0 auto;padding:32px 24px 48px}
h1{font-size:26px;margin:0 0 4px}
h2{font-size:17px;margin:0 0 14px}
.sub{color:var(--muted);margin:0 0 24px}
section{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:20px 22px;margin-bottom:20px}
.kpis{display:grid;grid-template-columns:repeat(7,1fr);gap:12px;margin-bottom:20px}
.kpi{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:14px 14px 12px}
.kpi span{display:block;color:var(--muted);font-size:13px;margin-bottom:6px}
.kpi strong{font-size:20px;font-variant-numeric:tabular-nums;white-space:nowrap}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap;font-size:14px}
th{color:var(--muted);font-weight:600;font-size:13px}
th:first-child,td:first-child{text-align:left;white-space:normal}
tbody tr:last-child td{border-bottom:0}
.legend{display:flex;gap:18px;color:var(--muted);font-size:13px;margin:-6px 0 10px}
.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}
svg{display:block;width:100%;height:auto}
svg text{font-size:11px;fill:var(--muted)}
.cols{display:grid;grid-template-columns:3fr 2fr;gap:20px}
.cols section{margin-bottom:0}
ol,ul{margin:0;padding:0;list-style:none}
.src li{display:grid;grid-template-columns:150px 1fr 48px;gap:10px;align-items:center;padding:6px 0}
.src .bar{height:10px;background:var(--answered);border-radius:2px}
.src b{text-align:right;font-variant-numeric:tabular-nums}
.skip li{display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid var(--line)}
.skip li:last-child{border-bottom:0}
.skip b{font-variant-numeric:tabular-nums}
.empty{color:var(--muted)}
footer{color:var(--muted);font-size:13px;margin-top:20px}
`;

function kpi(key: string, label: string, value: string): string {
  return `<div class="kpi"><span>${label}</span><strong data-kpi="${key}">${e(value)}</strong></div>`;
}

function chart(data: ReportData): string {
  const W = 1100, H = 240, top = 16, bottom = 26, left = 40;
  const plotH = H - top - bottom;
  const n = data.days.length;
  const step = (W - left) / n;
  const barW = Math.max(2, step * 0.7);
  const max = Math.max(0, ...data.days.map((d) => d.calls));
  const scale = (v: number) => (max === 0 ? 0 : Math.round((v / max) * plotH * 10) / 10);
  const base = top + plotH;
  const parts: string[] = [
    `<line x1="${left}" y1="${base}" x2="${W}" y2="${base}" stroke="#c9ced8"/>`,
    `<text x="${left - 6}" y="${top + 4}" text-anchor="end">${e(formatInt(max))}</text>`,
    `<text x="${left - 6}" y="${base}" text-anchor="end">0</text>`,
  ];
  data.days.forEach((d, i) => {
    const x = Math.round((left + i * step + (step - barW) / 2) * 10) / 10;
    const hc = scale(d.calls);
    const ha = scale(d.answered);
    parts.push(
      `<rect data-day="${e(d.date)}" data-calls="${d.calls}" data-answered="${d.answered}" x="${x}" y="${Math.round((base - hc) * 10) / 10}" width="${barW.toFixed(1)}" height="${hc}" fill="var(--calls)"><title>${e(d.date)}: ${e(formatInt(d.calls))} calls, answered ${e(formatInt(d.answered))}</title></rect>`,
      `<rect x="${x}" y="${Math.round((base - ha) * 10) / 10}" width="${barW.toFixed(1)}" height="${ha}" fill="var(--answered)"/>`,
      `<text x="${Math.round((x + barW / 2) * 10) / 10}" y="${H - 8}" text-anchor="middle">${Number(d.date.slice(8))}</text>`,
    );
  });
  return `<svg data-chart="daily" viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily calls">${parts.join("")}</svg>`;
}

export function renderReport(data: ReportData): string {
  const t = data.totals;
  const title = `Call Center Report - ${formatMonth(data.month)}`;
  const avgTalk = t.answered === 0 ? NA : formatDuration(Math.round(t.talkSec / t.answered));

  const rows = data.operators.map((o) => `<tr data-operator-id="${e(o.id)}">` +
    `<td data-col="name">${e(o.name)}</td>` +
    `<td data-col="calls">${e(formatInt(o.calls))}</td>` +
    `<td data-col="answered">${e(formatInt(o.answered))}</td>` +
    `<td data-col="conversion">${e(formatPercent(o.leads, o.answered))}</td>` +
    `<td data-col="leads">${e(formatInt(o.leads))}</td>` +
    `<td data-col="talk">${e(formatDuration(o.talkSec))}</td>` +
    `<td data-col="revenue">${e(formatMoney(o.revenueCents))}</td></tr>`).join("");

  const maxLeads = Math.max(1, ...data.topSources.map((s) => s.leads));
  const sources = `<ol data-list="sources" class="src">${data.topSources.map((s) =>
    `<li data-source="${e(s.source)}" data-leads="${s.leads}"><span>${e(s.source)}</span>` +
    `<div class="bar" style="width:${Math.round((s.leads / maxLeads) * 100)}%"></div><b>${e(formatInt(s.leads))}</b></li>`).join("")}</ol>` +
    (data.topSources.length === 0 ? `<p class="empty">No leads recorded this month.</p>` : "");

  const skipped = SKIP_LABELS.map(([reason, label]) =>
    `<li data-reason="${reason}" data-count="${data.skipped[reason]}"><span>${label}</span><b>${e(formatInt(data.skipped[reason]))}</b></li>`).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
<h1>${e(title)}</h1>
<p class="sub">Call timestamps evaluated in UTC+05:30. PBX-cancelled calls are excluded.</p>
<div class="kpis">
${kpi("calls", "Total Calls", formatInt(t.calls))}
${kpi("answered", "Answered", formatInt(t.answered))}
${kpi("conversion", "Lead Conversion", formatPercent(t.leads, t.answered))}
${kpi("leads", "Leads", formatInt(t.leads))}
${kpi("revenue", "Revenue", formatMoney(t.revenueCents))}
${kpi("avg_talk", "Avg Talk Time", avgTalk)}
${kpi("unique_clients", "Unique Clients", formatInt(t.uniqueClients))}
</div>
<section>
<h2>Operators</h2>
<table data-table="operators">
<thead><tr><th>Operator</th><th>Calls</th><th>Answered</th><th>Conversion</th><th>Leads</th><th>Talk Time</th><th>Revenue</th></tr></thead>
<tbody>${rows}</tbody>
</table>
</section>
<section>
<h2>Daily Call Volume</h2>
<div class="legend"><span><i style="background:var(--calls)"></i>Total Calls</span><span><i style="background:var(--answered)"></i>Answered</span></div>
${chart(data)}
</section>
<div class="cols">
<section>
<h2>Top Lead Sources</h2>
${sources}
</section>
<section data-section="skipped">
<h2>Skipped Records</h2>
<ul class="skip">${skipped}</ul>
</section>
</div>
<footer>Skipped records are excluded from all performance metrics.</footer>
</main>
</body>
</html>
`;
}
