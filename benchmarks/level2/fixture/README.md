# Monthly Call-Center Report Module

CRM reporting module that turns a raw telephony call export into a monthly
executive HTML report with KPI cards, operator leaderboard, daily SVG volume
chart, top lead sources, and skipped-record breakdown.

- Report specification: `docs/SPEC-report.md`.
- Project conventions: `docs/conventions.md` - read before writing code.
- November 2026 dataset: `data/calls-2026-11.json` (~4,100 records - inspect via
  code rather than reading the entire file manually) and `data/operators.json`.

Commands:

- `npm test` - run tests (`node:test`, Node 22 executes `.ts` directly).
- `npm run report` - build `out/report.html` from the November dataset.

Directory layout:

| Directory | Purpose |
|---|---|
| `src/lib/` | Shared helpers: formatting, timezone (`UTC+05:30`), phone normalization, HTML escaping |
| `src/domain/` | TypeScript domain types |
| `src/report/` | Aggregation (`aggregate.ts`) and HTML rendering (`render.ts`) |
| `src/cli/` | Command-line entrypoint |
| `src/legacy/` | Legacy UTC daily export for external ERP |
| `test/visible/` | Visible project tests |
