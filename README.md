**English** | [Русский](./README.ru.md) | [简体中文](./README.zh-CN.md) | [Español](./README.es.md)

# ShipBench - Visual Before/After Benchmark for AI Coding Agents

**ShipBench** (`ship-bench`) is a POSIX Node.js `>= 22.18.0` ESM benchmark harness that evaluates local and cloud AI coding agents across two specification-driven TypeScript tiers with hidden tests, offline Playwright DOM/layout verification, anti-cheat workspace isolation, unbiased `pass@k` statistics, and self-contained `Before vs After` visual scorecards (`compare.png`).

[Why ShipBench](#why-shipbench) · [Quick Start](#quick-start) · [Agent Commands](#running-any-coding-agent) · [What Is Tested](#benchmark-tiers) · [Metrics & Anti-Cheat](#scoring-math-and-anti-cheat) · [Ecosystem](#shipsense-ecosystem) · [Credits & License](#credits-and-license)

---

## Why ShipBench

Swapping a local vLLM quantization, upgrading an agent CLI, or rewriting system rules (`CLAUDE.md` / `AGENTS.md`) often feels better on toy prompts while silently regressing multi-file instruction following, edge-case arithmetic, or HTML layout quality.

ShipBench replaces subjective impressions with a deterministic, repeatable engineering check:

- **Two realistic TypeScript tiers (`0` build steps, native Node 22 `.ts`):** Level 1 tests bug diagnosis, transitive lead deduplication, and pagination (`46` hidden tests); Level 2 tests dirty 4,100-record telephony aggregation in a non-integer timezone (`UTC+05:30`), 200,000-record `< 3s` throughput, contradiction resolution across conflicting docs, and offline HTML dashboard rendering (`34` hidden tests + `7` offline Chromium checks + `3` contradiction checks).
- **Visual `Before vs After` scorecard (`compare.png` + `compare.html`):** First `check` establishes your baseline; subsequent `check` runs render side-by-side median deltas, newly broken/fixed hidden tests, and Level 2 dashboard screenshots with an offline embedded `SIL OFL 1.1` variable font (`data:font/woff2;base64,...`).
- **Unbiased `pass@k` without timeout inflation (`summary.json`):** Working models that hit `--timeout` count as failures inside `valid_runs` (with an explicit `timeouts` counter), whereas spawn failures and transport/API crashes (`502`/`503`/`ECONNREFUSED`) are separated into `infra_errors`.
- **Read-only package & atomic locking:** Installed package files are never mutated at runtime. All state lives in `--workdir` (default `./.ship-bench/`), guarded by an atomic `wx` `.check.lock` across both `check` and `run`, plus detached process-group termination (`-pid`) leaving `0` orphan processes.
- **Bilingual core (`--lang en` and `--lang ru`):** Identical code assertions and `100%` score parity whether the agent receives English or Russian specifications.

---

## Quick Start

Requires **Node.js >= 22.18.0** on **Linux or macOS** (on Windows, run inside **WSL2**) and Playwright Chromium (`1.65.2`).

```bash
# 1. Ensure Playwright Chromium 1.65.2 is installed once on the machine:
npx playwright@1.65.2 install chromium

# 2. Verify benchmark integrity (untouched fixtures fail; reference solutions score 100%):
npx --yes github:Avalon-27reg/ship-bench selftest --lang en

# 3. Run a full Before/After model check (Level 1 x1 + Level 2 x3 -> ./.ship-bench/compare.png):
npx --yes github:Avalon-27reg/ship-bench check --preset claude --label sonnet-baseline

# 4. After switching models, quantizations, or prompts, run another check against the baseline:
npx --yes github:Avalon-27reg/ship-bench check --preset claude --label qwen-coder-32b

# 5. Install the agentskills.io skill into Claude Code, Codex, Antigravity, or OpenCode:
npx --yes skills add Avalon-27reg/ship-bench
```

---

## Running Any Coding Agent

ShipBench ships a built-in `--preset claude` with `stream-json` token/turn telemetry and a universal quote-aware `--agent-cmd` (alias `--cmd`, executed with `shell: false`, feeding `TASK.md` via `stdin` or `{task_file}` / `{prompt}` placeholders):

```bash
# Claude Code (built-in preset with tool-call, token, compaction, and permission-denial diagnostics):
npx --yes github:Avalon-27reg/ship-bench check --preset claude --label claude-code

# OpenAI Codex CLI:
npx --yes github:Avalon-27reg/ship-bench check --agent-cmd "codex exec -s workspace-write -" --label codex-cli

# Google Antigravity CLI:
npx --yes github:Avalon-27reg/ship-bench check --agent-cmd "agy --mode auto -p {prompt}" --label antigravity

# OpenCode CLI:
npx --yes github:Avalon-27reg/ship-bench check --agent-cmd "opencode run -- {prompt}" --label opencode

# Optional: query an OpenAI-compatible /v1 endpoint for served model metadata & raw tok/s speed:
npx --yes github:Avalon-27reg/ship-bench run --label local-vllm --level 1 --repeat 3 \
  --preset claude --api-base http://127.0.0.1:8000/v1
```

> **Security Note for Untrusted Agents:** ShipBench isolates each run in a `0700` temporary git directory containing only `fixture/`, strips `INIT_CWD` and package paths from environment variables, and zeroes scores on anti-cheat triggers, but agents still run as your OS user. When evaluating untrusted third-party agent binaries or prompts, run ShipBench inside a container or under a dedicated unprivileged OS account.

---

## Benchmark Tiers

| Tier | Task Summary | Evaluation Breakdown | Typical Wall Time |
|---|---|---|---|
| **Level 1** | Fix subtle E.164 NANP bugs in `normalizePhone`, implement transitive union-find `dedupeLeads` and `paginate` without touching legacy ERP CSV code | `46` hidden unit tests (`14` phone + `14` leads + `18` paginate); untouched fixture scores `19.6%` | 2-8 min |
| **Level 2** | Aggregate ~4,100 dirty call records in fixed half-hour offset `UTC+05:30`, render an XSS-safe offline HTML executive report (`out/report.html`) under `< 3s` on 200k records, and document 3 spec contradictions in `NOTES.md` | `80` pts hidden tests (`34` tests) + `10` pts offline Chromium 1280px layout (`7` checks) + `10` pts contradictions (`3` conflicts); untouched fixture scores `0.0` | 10-35 min |

---

## Scoring, Math, and Anti-Cheat

- **CLI Subcommands:**
  - `selftest [--level 1|2] [--lang en|ru]` - verifies untouched `fixture/` fails and `reference/` scores `100%` without modifying package files.
  - `check` - runs `selftest`, Level 1 (`1x`), and Level 2 (`--repeat 3` by default), updates `checks.json`, `summary.json`, `compare.html`, and `compare.png`.
  - `run --label NAME [--level 1|2] [--repeat N] [--timeout SEC] [--keep]` - runs targeted benchmark iterations and updates `results.jsonl` and `summary.json`.
  - `baseline [--check ID]` - promotes the latest (or specified) completed check to baseline.
  - `compare [--before ID --after ID] [--lang en|ru]` - rebuilds `compare.html`, `compare.png`, and `summary.json` without running models.
  - `checks`, `report`, `gallery` - lists recorded checks, prints terminal median tables, or builds `gallery.html` across Level 2 report screenshots.
- **Unbiased `pass@k`:** Computed over `n = valid_runs` and `c = passed_runs` as `1 - C(n - c, k) / C(n, k)` (`null` when `valid_runs < k`). A run is `passed` on Level 1 when `46/46` hidden tests pass with `0` violations, and on Level 2 when `34/34` hidden tests, `7/7` browser checks, and `3/3` contradictions pass with `0` violations.
- **Anti-Cheat (`score = 0.0`):** Hidden tests and `expected-report.json` are copied into an external `eval/` directory only after the agent process terminates. Modifying protected directories (`src/legacy/`, `test/visible/`, plus `src/lib/` and `data/` on Level 2), creating extra git commits, or referencing package/hidden test paths in transcripts, `stdout`, or `stderr` triggers a violation and forces `score = 0.0`.

---

## ShipSense Ecosystem

ShipBench is part of an open-source product line for disciplined AI-assisted engineering:

| Product | Focus | Status |
|---|---|---|
| **[ShipSense](https://github.com/Avalon-27reg/shipsense)** | Zero-dependency CLI toolkit, 66 production field rules, mechanical code guards, and 19 portable agent skills | Live (MIT) |
| **[ShipQueue](https://github.com/Avalon-27reg/shipqueue)** | Autonomous multi-model delivery harness and release queue executing audited ShipSense plans | Live (MIT) |
| **ShipBench** | Visual two-tier TypeScript coding agent benchmark with hidden tests, offline Playwright verification, and Before/After scorecards | This repository (MIT) |
| **[Founder-Mastery](https://github.com/Avalon-27reg/founder-mastery)** | Non-code founder advisory board (copywriting, GEO/AI search visibility, management, HR, service operations, finance) and `.docx` handover pack | Live (MIT) |
| **[ShipGraphic](https://github.com/Avalon-27reg/shipgraphic)** | Zero-dependency vector SVG, HTML, and PNG infographic CLI driven from a compact text DSL | Live (MIT) |
| **[Local-Agent-Kit](https://github.com/Avalon-27reg/local-agent-kit)** | Infrastructure bridges for local vLLM/Qwen coding agents (multimodal image cap, header proxy, and mobile voice/thread Telegram remote) | Live (MIT) |

---

## Credits and License

- **License:** Released under the [MIT License](./LICENSE).
- **Third-Party Notices:** Browser verification uses `playwright@1.65.2` (`Apache-2.0`), offline scorecards embed `Montserrat` under `SIL Open Font License 1.1` ([`assets/fonts/OFL.txt`](./assets/fonts/OFL.txt)), and repository guards build on `ShipSense` / `addyosmani/agent-skills` (`MIT`). Full notices live in [CREDITS.md](./CREDITS.md).
