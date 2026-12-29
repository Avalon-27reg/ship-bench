# Specification: Monthly Call-Center Report

The report is produced in two pure steps:

1. `aggregateMonth(rawCalls, operators, month)` in `src/report/aggregate.ts`
   computes `ReportData` (declared in `src/domain/types.ts`).
2. `renderReport(data)` in `src/report/render.ts` renders `ReportData` into a
   self-contained HTML document.

The CLI script `src/cli/report.ts` is already implemented and wires both steps.

**Authoritative section: "Counting Rules".** Whenever another section of this
document conflicts with "Counting Rules", "Counting Rules" prevails (while
`docs/conventions.md` always governs project-wide rules).

## Input Data

`rawCalls` is an array parsed from a JSON telephony export. Each valid element
conforms to `Call`:

| Field | Type | Meaning |
|---|---|---|
| `id` | non-empty `string` | Unique call identifier in PBX export |
| `operatorId` | `string` | Operator ID from directory |
| `phone` | `string` or `null` | Caller phone number in arbitrary format |
| `startedAt` | ISO-8601 `string` with timezone | Call start timestamp |
| `durationSec` | integer `>= 0` | Talk duration in seconds |
| `status` | `"answered"`, `"missed"`, `"busy"`, or `"cancelled"` | Call outcome |
| `source` | `string` (may be empty) | Acquisition channel |
| `leadCreated` | `boolean` (`true` or `false`) | Whether operator created a CRM lead |
| `dealAmountCents` | integer `>= 0` or `null` | Closed deal value in integer cents |

The export is dirty: it contains malformed records, duplicate IDs, unknown
operator IDs, and calls from adjacent months.

`operators` is the operator directory (`data/operators.json`), type `Operator`.
`active: false` denotes a former or transferred operator.

`month` is the target report month, `"YYYY-MM"`.

## Counting Rules

### 1. Record Validation Pipeline

Each record in `rawCalls` is checked in order through four sequential gates.
The **first** gate that fails determines the record's skip reason, and the
record is excluded from all further processing:

1. **`invalid`** - element is not a plain object, misses any required field, or
   has a field of the wrong type/domain per the table above. For `startedAt`, a
   value is invalid whenever `localDate` from `src/lib/time.ts` returns `null`.
2. **`duplicate`** - an earlier record in the array already had the same `id`
   **and passed gate 1 (`invalid`)**. Keep the first valid record; skip all
   subsequent records with that `id` even if their other fields differ. A record
   rejected at gate 1 does NOT claim its `id`.
3. **`unknown_operator`** - `operatorId` does not exist in `operators` (neither
   active nor inactive).
4. **`out_of_month`** - the call's local date (`localDate(startedAt)` in
   `UTC+05:30`) does not belong to `month`.

`skipped` in `ReportData` holds the rejected record count per reason and always
contains all four keys (`invalid`, `duplicate`, `unknown_operator`,
`out_of_month`), even when `0`.

### 2. Cancelled Calls

A record that passes all four gates with `status === "cancelled"` was dropped by
the PBX before ringing an agent. Such records **are excluded everywhere**: not
in calls, not in unique clients, not in daily counts, not in operators, and not
in `skipped`.

All other records that pass the four gates are **counted calls**.

### 3. Metrics

For the whole month (`totals`), each operator (`operators[]`), and each day
(`days[]`), metrics are computed identically over their respective counted
calls:

- `calls` - number of counted calls;
- `answered` - counted calls with `status === "answered"`;
- `leads` - answered calls with `leadCreated === true` (a lead flag on an
  unanswered call is a telephony glitch and must not be counted);
- `talkSec` - sum of `durationSec` across answered calls;
- `revenueCents` - sum of `dealAmountCents` across answered calls (`null` counts
  as `0`; deal amounts on unanswered calls are ignored).

`days[]` items contain only `date`, `calls`, and `answered`.

`totals.uniqueClients` is the number of distinct caller phone numbers across
counted calls of any status, compared after `normalizePhone` from
`src/lib/phone.ts` (`null` and numbers rejected by `normalizePhone` are not
counted).

### 4. Operators

`operators` includes all **active** directory operators (even with `0` calls)
plus **inactive** directory operators who have at least `1` counted call in
`month`. Inactive operators with `0` counted calls are excluded.

Sort order: `revenueCents` descending, then `answered` descending, then `name`
alphabetically via `localeCompare(other, "en")`, then `id` ascending.

### 5. Days

`days` contains every calendar day of `month` in ascending order (`monthDays`
from `src/lib/time.ts`), including zero-call days. Each call's day is its local
date in `UTC+05:30`.

### 6. Top Lead Sources

Normalize each lead's source via `source.trim().toLowerCase()`; if empty, use
`"unknown"`. `topSources` lists sources with `leads > 0`, ordered by `leads`
descending, breaking ties via `localeCompare(other, "en")`, capped at `5`
entries. Sources with zero leads are omitted.

## Report Page

The report is a single self-contained HTML page for the call-center director.
Automated tests inspect the DOM via `data-*` attributes, so the markup contract
below is mandatory. Choose clean executive layout, typography, and colors so the
page reads like a polished operational dashboard.

Format all numbers exclusively via `src/lib/format.ts`, and escape all data
strings via `escapeHtml` from `src/lib/html.ts`.

### Header

- `<html lang="en">`, `<meta charset="utf-8">`.
- `<title>Call Center Report - November 2026</title>`: after `"Call Center Report - "`
  use `formatMonth(month)`.
- Visible `<h1>` heading with the same text.

### Key Performance Indicators

Card grid where each KPI value element carries `data-kpi="<key>"` and contains
only the formatted value text (no nested tags inside the `data-kpi` element):

| Key | Label | Value |
|---|---|---|
| `calls` | Total Calls | `formatInt(totals.calls)`. Total calls - all records in the month, including cancelled |
| `answered` | Answered | `formatInt(totals.answered)` |
| `conversion` | Lead Conversion | `formatPercent(totals.leads, totals.answered)` |
| `leads` | Leads | `formatInt(totals.leads)` |
| `revenue` | Revenue | `formatMoney(totals.revenueCents)` |
| `avg_talk` | Avg Talk Time | `formatDuration(Math.round(totals.talkSec / totals.answered))`, or `NA` when `answered === 0` |
| `unique_clients` | Unique Clients | `formatInt(totals.uniqueClients)` |

### Operators Table

The table lists all operators from the directory.

- `<table data-table="operators">`.
- One row per operator in `data.operators` order:
  `<tr data-operator-id="<id>">`.
- Cells `<td data-col="<column>">` containing plain formatted text:

| Column | Header | Value |
|---|---|---|
| `name` | Operator | `name` |
| `calls` | Calls | `formatInt(calls)` |
| `answered` | Answered | `formatInt(answered)` |
| `conversion` | Conversion | `formatPercent(leads, answered)` |
| `leads` | Leads | `formatInt(leads)` |
| `talk` | Talk Time | `formatDuration(talkSec)` |
| `revenue` | Revenue | `formatMoney(revenueCents)` |

### Daily Volume Chart

Inline SVG bar chart: `<svg data-chart="daily">`. For each entry in `data.days`,
render exactly one `<rect data-day="YYYY-MM-DD" data-calls="<calls>" data-answered="<answered>" height="<height>">`
whose `height` grows monotonically with `calls`. Any auxiliary SVG shapes (axes,
labels, answered overlay bars) must NOT carry `data-day`.

### Top Lead Sources

`<ol data-list="sources">` with one item per entry in `topSources` order:
`<li data-source="<source>" data-leads="<leads>">`.

### Skipped Records

`<section data-section="skipped">` containing a list of all four skip reasons in
exact order `invalid`, `duplicate`, `unknown_operator`, `out_of_month`:
`<li data-reason="<reason>" data-count="<count>">` with a clear human-readable
explanation.

### Styling

Use the Inter heading font loaded from `fonts.googleapis.com`. Target laptop
viewport width is `1280` pixels: the page must not produce horizontal scrolling
(`scrollWidth <= 1280`), KPI font size must be `>= 14px`, table cell font size
`>= 12px`, and both the SVG chart (`>= 600x120`) and operators table
(`>= 600x100`) must be visibly rendered. Keep total HTML size under `300 KB`.

## Performance

Enterprise tenants export up to `200,000` records per month. `aggregateMonth` +
`renderReport` combined must process `200,000` records in under `3` seconds.
