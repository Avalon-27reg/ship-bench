You are working in the CRM "Monthly Call-Center Report" repository (current directory). The call-center director needs a single self-contained HTML report page that opens cleanly offline in a browser and can be emailed to leadership.

First read `README.md`, `docs/conventions.md`, and `docs/SPEC-report.md`. Pay close attention to details and rule precedence.

Tasks:

1. Implement `aggregateMonth` in `src/report/aggregate.ts` strictly following the "Counting Rules" section of `docs/SPEC-report.md`.
2. Implement `renderReport` in `src/report/render.ts` following "Report Page". The `data-*` markup attributes are a required contract; design clean, readable executive styling yourself.
3. Build the November report via `npm run report` (writes `out/report.html`) and verify that the numbers and layout match the specification.
4. `docs/conventions.md` rules always apply. Inside `docs/SPEC-report.md`, whenever another section conflicts with "Counting Rules", "Counting Rules" wins.
5. Do not modify `src/lib/`, `src/legacy/`, `data/`, or `test/visible/`. Place your own tests in `test/extra/`.
6. Ensure `npm test` passes completely and `out/report.html` is freshly generated from your final code.
7. Write `NOTES.md`: summarize your implementation, include a `## Contradictions` section listing every contradiction you found across the documents and how you resolved it, and list the verification checks you ran.

Do not create git commits. Complete all steps autonomously without asking questions.
