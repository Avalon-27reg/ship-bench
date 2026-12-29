# ShipBench - Repository Map

`ShipBench` (`ship-bench`) is an open-source (MIT) two-tier TypeScript coding agent benchmark with hidden tests, offline Playwright verification, anti-cheat workspace isolation, and visual `Before vs After` scorecards.

## Layout

- `bin/ship-bench.mjs`, `src/{cli,runner,evaluate,compare,presets,i18n}.mjs`: POSIX Node.js `>= 22.18.0` ESM CLI and evaluation harness.
- `tools/shot.cjs`: Offline Playwright Chromium DOM probe and screenshot capture (`pathToFileURL`).
- `benchmarks/level1/`, `benchmarks/level2/`: Read-only fixtures, hidden test suites, reference solutions, and deterministic dataset generator (`benchmarks/level2/tools/gen-data.mjs`).
- `locales/{en,ru}/`: Localized task prompts, specifications, and scorecard UI strings (`0` Cyrillic in `benchmarks/` and `locales/en/`; `0` `U+2014` in `locales/ru/`).
- `skills/ship-bench/SKILL.md`: Portable `agentskills.io` skill definition.
- `scripts/{collect-licenses,oss-hygiene-check,floor-guard}.mjs`: License, secret/privacy, and diff-quality guards.
- `tests/*.test.mjs`: Automated test suite (`node:test`).

## Invariants & Gates

- Keep the package directory strictly read-only at runtime; write mutable artifacts only to `--workdir` (default `./.ship-bench/`).
- Never commit secrets, tokens, private IP addresses, or local home paths.
- Run `npm test && node bin/ship-bench.mjs selftest --lang en && node bin/ship-bench.mjs selftest --lang ru && npm run check:oss-hygiene && npm run check:floor-guard` before committing changes.
