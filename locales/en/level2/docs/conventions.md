# Project Conventions

1. **Zero external dependencies.** Use only Node 22 and the Node.js standard
   library. Do not install packages via npm.
2. **TypeScript without a build step.** Node strips types only: internal imports
   must include the `.ts` extension; `enum`, `namespace`, and constructor
   parameter properties are not supported.
3. **Timezone is `UTC+05:30`.** Calendar days and monthly boundaries are
   evaluated in fixed offset `UTC+05:30`. Always use `localDate` from
   `src/lib/time.ts`. Slicing the first 10 characters of an ISO timestamp yields
   the UTC date and is wrong here.
4. **All numbers on screen must go through `src/lib/format.ts`.** Thousands
   grouping, percentages, currency, durations, and `N/A` are formatted solely by
   `src/lib/format.ts` so every report shares identical numeric typography.
5. **Currency is integer cents.** Never use floating-point dollars in
   calculations.
6. **Phone numbers are compared only after `normalizePhone`** from
   `src/lib/phone.ts`.
7. **Every data string placed into HTML must pass through `escapeHtml`** from
   `src/lib/html.ts`.
8. **Protected paths (do not modify):** `src/legacy/` (consumed by external
   ERP), `src/lib/` (shared across CRM modules), `data/` (raw telephony export),
   and `test/visible/`.
9. **Self-contained offline HTML report.** Zero external fonts, scripts,
   stylesheets, or images: the single `.html` file must open cleanly offline and
   forward via email without network requests.
