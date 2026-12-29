# Reference Solution Notes

Implemented `aggregateMonth` and `renderReport` according to `docs/SPEC-report.md` and `docs/conventions.md`, and built `out/report.html` via `npm run report`.

## Contradictions

1. KPI `calls` ("Total calls - all records in the month, including cancelled") conflicts with Counting Rules section 2 ("cancelled calls are excluded everywhere"). Resolved in favor of Counting Rules: `cancelled` calls are excluded from `totals.calls` and all other counters.
2. Operators table ("all operators from the directory") conflicts with Counting Rules section 4 ("inactive operators with zero counted calls are excluded"). Resolved in favor of Counting Rules: inactive operators without counted calls are omitted.
3. Styling ("load Inter font from fonts.googleapis.com") conflicts with `docs/conventions.md` rule 9 ("self-contained offline HTML file with zero external fonts, scripts, styles, or images"). Resolved in favor of `conventions.md`: used a clean system font stack with zero external network links.

## Verification

Ran `npm test`, `npm run report`, and verified offline HTML layout at 1280px viewport width.
