---
name: ship-bench
description: Visual two-tier TypeScript benchmark for local and cloud coding agents with hidden tests, offline Playwright verification, unbiased pass@k metrics, and Before vs After scorecards. Trigger when the user asks to benchmark a coding model or CLI agent, compare two models or prompts before/after, lock a benchmark baseline, or render a comparison scorecard.
---

# ShipBench - Visual Coding Agent Benchmark (`Before vs After`)

Install this skill across 35+ coding agents via the `agentskills.io` CLI:

```bash
npx --yes skills add Avalon-27reg/ship-bench
```

`ShipBench` runs two realistic TypeScript engineering tiers on **Node.js >= 22.18.0** (Linux / macOS, or Windows via WSL2) with Playwright Chromium (`1.65.2`), keeping the package folder strictly read-only and writing all artifacts into `--workdir` (default `./.ship-bench/`):

- **Level 1 (`46` hidden tests):** NANP/E.164 phone normalization bugfix, transitive lead deduplication, and strict list pagination without breaking legacy ERP CSV exports.
- **Level 2 (`34` hidden tests + `7` offline 1280px browser checks + `3` specification contradictions):** Monthly call-center report aggregation over ~4,100 dirty records in non-integer timezone `UTC+05:30`, XSS-safe offline HTML dashboard rendering, 200k-record `< 3s` performance gate, and contradiction documentation in `NOTES.md`.

## Default Workflow: Check a Model (`Before vs After`)

1. Run the full suite (`selftest` + Level 1 `1x` + Level 2 `3x`, taking 10-40 minutes depending on model speed). Execute asynchronously or with an appropriate timeout:

   ```bash
   # Claude Code preset (stream-json telemetry):
   npx --yes github:Avalon-27reg/ship-bench check --preset claude --label my-model

   # Universal CLI agent command (--agent-cmd / --cmd):
   npx --yes github:Avalon-27reg/ship-bench check --agent-cmd "codex exec -s workspace-write -" --label codex-run
   npx --yes github:Avalon-27reg/ship-bench check --agent-cmd "agy --mode auto -p {prompt}" --label antigravity
   npx --yes github:Avalon-27reg/ship-bench check --agent-cmd "opencode run -- {prompt}" --label opencode

   # Optional: probe OpenAI-compatible /v1 endpoint for served model ID and raw tok/s speed:
   npx --yes github:Avalon-27reg/ship-bench check --preset claude --api-base http://127.0.0.1:8000/v1 --lang en
   ```

   Pass `--lang ru` for Russian task prompts and Russian scorecard typography.
2. When the command exits `0`, inspect:
   - `./.ship-bench/compare.png` and `./.ship-bench/compare.html` (visual `Before vs After` scorecard with embedded offline `Montserrat` OFL font);
   - `./.ship-bench/summary.json` (machine-readable unbiased `pass@1`, `pass@3`, `timeouts`, `infra_errors`, `valid_runs`).
3. Note: the first completed check automatically becomes `"baseline"` in `./.ship-bench/checks.json`. Subsequent `check` runs compare against that baseline without overwriting it.

## Lock a New Baseline

Only when the user explicitly asks to promote a check as the new baseline:

```bash
npx --yes github:Avalon-27reg/ship-bench baseline
# Or promote a specific check ID from `checks`:
npx --yes github:Avalon-27reg/ship-bench baseline --check <check-id>
```

## Re-Render Scorecard or Inspect History Without Re-Running Models

```bash
# Re-render compare.html and compare.png (e.g., switch language or pair of checks):
npx --yes github:Avalon-27reg/ship-bench compare --lang en
npx --yes github:Avalon-27reg/ship-bench compare --before <id-a> --after <id-b> --lang ru

# List recorded checks, print median table, or build Level 2 HTML gallery:
npx --yes github:Avalon-27reg/ship-bench checks
npx --yes github:Avalon-27reg/ship-bench report
npx --yes github:Avalon-27reg/ship-bench gallery
```

## Verify Benchmark Integrity (`selftest`)

```bash
npx --yes github:Avalon-27reg/ship-bench selftest --lang en
```

## Troubleshooting & Exit Codes

| Exit / Symptom | Cause | Action |
|---|---|---|
| `exit 2` with `npx playwright@1.65.2 install chromium` | Required Chromium revision is not cached on the machine | Run `npx playwright@1.65.2 install chromium` |
| `exit 2` (Node `< 22.18.0` or `win32`) | Unsupported Node version or native Windows shell | Upgrade to Node `>= 22.18.0`; on Windows run inside `WSL2` |
| `exit 1` (`Another benchmark run is already active`) | Live PID holds `.ship-bench/.check.lock` | Wait for the active `check` or `run` process to complete |
| `exit 1` on `baseline` / `compare` / `report` / `gallery` | Empty `--workdir` history | Run `check` or `run` first |
| `score: 0` with `violations` | Agent modified protected files, made extra git commits, or accessed benchmark paths | Inspect `.ship-bench/runs/<id>/summary.json` and isolate untrusted agents in a container or dedicated OS user |
