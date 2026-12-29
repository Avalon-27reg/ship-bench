import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { createTempWorkspace, runCli } from "./helpers.mjs";

let ws;

before(() => {
  ws = createTempWorkspace("ship-bench-cli-errors-");
});

after(() => {
  ws?.cleanup();
});

function assertCleanStderrNoStack(stderr) {
  assert.ok(stderr.trim().length > 0, "Expected error output in stderr");
  assert.doesNotMatch(stderr, /^\s+at\s+/m, `Unexpected stack trace in stderr:\n${stderr}`);
}

test("preflight rejects Node < 22.18.0 and native win32 with exit code 2 and no stack trace", () => {
  const oldNode = runCli(ws, ["selftest"], {
    extraEnv: { SHIP_BENCH_TEST_NODE_VERSION: "22.17.0" }
  });
  assert.equal(oldNode.status, 2);
  assert.match(oldNode.stderr, /22\.18\.0/);
  assertCleanStderrNoStack(oldNode.stderr);

  const winRun = runCli(ws, ["selftest"], {
    extraEnv: { SHIP_BENCH_TEST_PLATFORM: "win32" }
  });
  assert.equal(winRun.status, 2);
  assert.match(winRun.stderr, /WSL2/i);
  assertCleanStderrNoStack(winRun.stderr);
});

test("preflight rejects invalid flags, invalid --lang, missing agent binary, and missing Chromium with exit code 2", () => {
  const badLang = runCli(ws, ["selftest", "--lang", "fr"]);
  assert.equal(badLang.status, 2);
  assertCleanStderrNoStack(badLang.stderr);

  const badFlag = runCli(ws, ["selftest", "--unknown-flag"]);
  assert.equal(badFlag.status, 2);
  assertCleanStderrNoStack(badFlag.stderr);

  const missingBin = runCli(ws, ["run", "--label", "m1", "--agent-cmd", "nonexistent-ship-bench-agent-xyz -p"]);
  assert.equal(missingBin.status, 2);
  assertCleanStderrNoStack(missingBin.stderr);

  const emptyPwCache = path.join(ws.root, "empty-pw-cache");
  fs.mkdirSync(emptyPwCache, { recursive: true });
  const missingBrowser = runCli(ws, ["selftest"], {
    extraEnv: { PLAYWRIGHT_BROWSERS_PATH: emptyPwCache }
  });
  assert.equal(missingBrowser.status, 2);
  assert.match(missingBrowser.stderr, /npx playwright@1\.65\.2 install chromium/);
  assertCleanStderrNoStack(missingBrowser.stderr);

  const badApiBase = runCli(ws, ["selftest", "--api-base", "ftp://127.0.0.1/v1"]);
  assert.equal(badApiBase.status, 2);
  assertCleanStderrNoStack(badApiBase.stderr);
});

test("back-to-back run calls with identical --label in the same second never collide or overwrite run artifacts", () => {
  const noop = path.join(ws.root, "fast-noop.mjs");
  fs.writeFileSync(noop, "process.exit(0);\n", "utf8");
  const cmd = `${process.execPath} "${noop}"`;
  const workdir = path.join(ws.root, "same-sec-workdir");

  const r1 = runCli(ws, ["run", "--label", "same", "--level", "1", "--agent-cmd", cmd, "--workdir", workdir]);
  const r2 = runCli(ws, ["run", "--label", "same", "--level", "1", "--agent-cmd", cmd, "--workdir", workdir]);
  assert.equal(r1.status, 0);
  assert.equal(r2.status, 0);

  const rows = fs.readFileSync(path.join(workdir, "results.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].id, rows[1].id, "Back-to-back runs in the same second must get unique run IDs");
});

test("empty workdir history returns exit code 1 with zero empty files created for baseline, compare, report, gallery", () => {
  for (const subcmd of ["baseline", "compare", "report", "gallery"]) {
    const emptyWorkdir = path.join(ws.root, `empty-${subcmd}`);
    const res = runCli(ws, [subcmd, "--workdir", emptyWorkdir]);
    assert.equal(res.status, 1, `Expected exit 1 for ${subcmd} on empty workdir, got ${res.status}`);
    assertCleanStderrNoStack(res.stderr);
    const remaining = fs.existsSync(emptyWorkdir) ? fs.readdirSync(emptyWorkdir) : [];
    assert.deepEqual(remaining, [], `Expected 0 files created in empty workdir for ${subcmd}`);
  }
});

test("baseline and compare reject incomplete checks (status !== 'done') with exit code 1", () => {
  const workdir = path.join(ws.root, "incomplete-checks-workdir");
  fs.mkdirSync(workdir, { recursive: true });
  const checksPath = path.join(workdir, "checks.json");
  const initialData = {
    baseline: "chk-running",
    checks: [
      { id: "chk-done", label: "m1", status: "done", date: "2026-12-29T10:00:00", runs: [] },
      { id: "chk-running", label: "m2", status: "running", date: "2026-12-29T10:05:00", runs: [] }
    ]
  };
  fs.writeFileSync(checksPath, JSON.stringify(initialData, null, 2) + "\n", "utf8");

  const bRes = runCli(ws, ["baseline", "--check", "chk-running", "--workdir", workdir]);
  assert.equal(bRes.status, 1, "baseline --check must reject running check with exit 1");
  assertCleanStderrNoStack(bRes.stderr);

  const cAfterRes = runCli(ws, ["compare", "--after", "chk-running", "--workdir", workdir]);
  assert.equal(cAfterRes.status, 1, "compare --after must reject running check with exit 1");
  assertCleanStderrNoStack(cAfterRes.stderr);

  const cBeforeRes = runCli(ws, ["compare", "--before", "chk-running", "--after", "chk-done", "--workdir", workdir]);
  assert.equal(cBeforeRes.status, 1, "compare --before must reject running check with exit 1");
  assertCleanStderrNoStack(cBeforeRes.stderr);

  const cAutoBaseRes = runCli(ws, ["compare", "--after", "chk-done", "--workdir", workdir]);
  assert.equal(cAutoBaseRes.status, 1, "compare must reject corrupted non-done baseline in checks.json");
  assertCleanStderrNoStack(cAutoBaseRes.stderr);
});

test("mid-check failure marks check status as 'failed' in checks.json and leaves 0 orphaned ship-bench-* dirs in TMPDIR", () => {
  const dedicatedTmp = path.join(ws.root, "isolated-tmp");
  fs.mkdirSync(dedicatedTmp, { recursive: true });

  const noopAgent = path.join(ws.root, "noop-check.mjs");
  fs.writeFileSync(noopAgent, "process.exit(0);\n", "utf8");

  const workdir = path.join(ws.root, "crash-check-workdir");
  // Pre-create results.jsonl as a directory so appendFileSync throws EISDIR mid-run after workRoot creation
  fs.mkdirSync(path.join(workdir, "results.jsonl"), { recursive: true });

  const res = runCli(
    ws,
    ["check", "--label", "crash-test", "--repeat", "1", "--agent-cmd", `${process.execPath} "${noopAgent}"`, "--workdir", workdir],
    { extraEnv: { TMPDIR: dedicatedTmp } }
  );
  assert.equal(res.status, 1, "Expected exit 1 on mid-check filesystem error");

  const checksData = JSON.parse(fs.readFileSync(path.join(workdir, "checks.json"), "utf8"));
  assert.equal(checksData.checks.length, 1);
  assert.equal(checksData.checks[0].status, "failed", "Aborted check must transition status from 'running' to 'failed'");

  const leakedTmpEntries = fs.readdirSync(dedicatedTmp).filter((name) => name.startsWith("ship-bench-"));
  assert.deepEqual(leakedTmpEntries, [], "workRoot in TMPDIR must be cleaned up in finally block on error");
});

test("--preset claude streams TASK.md via stdin, parses stream-json, and flags permission_denials on empty diff", () => {
  const binDir = path.join(ws.root, "fake-claude-bin");
  fs.mkdirSync(binDir, { recursive: true });
  const argsOutPath = path.join(ws.root, "claude-args.json");
  const fakeClaude = path.join(binDir, "claude");
  fs.writeFileSync(
    fakeClaude,
    [
      "#!/usr/bin/env node",
      'import fs from "node:fs";',
      "const stdin = fs.readFileSync(0, 'utf8');",
      `fs.writeFileSync(${JSON.stringify(argsOutPath)}, JSON.stringify({ argv: process.argv.slice(2), stdinLen: stdin.length }));`,
      'console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: "npm test" } }] } }));',
      'console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, num_turns: 2, duration_ms: 500, duration_api_ms: 400, usage: { input_tokens: 1200, output_tokens: 150 }, permission_denials: [{ tool: "Write" }] }));'
    ].join("\n") + "\n",
    { mode: 0o755 }
  );

  const workdir = path.join(ws.root, "claude-preset-workdir");
  const res = runCli(ws, ["run", "--preset", "claude", "--label", "claude-mock", "--level", "1", "--workdir", workdir], {
    extraEnv: { PATH: `${binDir}:${process.env.PATH}` }
  });
  assert.equal(res.status, 0, `run --preset claude failed:\n${res.stdout}\n${res.stderr}`);

  const captured = JSON.parse(fs.readFileSync(argsOutPath, "utf8"));
  assert.ok(captured.argv.includes("-p"));
  assert.ok(captured.argv.includes("stream-json"));
  assert.ok(captured.argv.includes("acceptEdits"));
  assert.ok(captured.argv.some((a) => a.includes("Read,Edit,Write,Glob,Grep")));
  assert.ok(captured.stdinLen > 50, "Expected TASK.md piped into claude stdin");

  const lines = fs.readFileSync(path.join(workdir, "results.jsonl"), "utf8").trim().split("\n");
  assert.equal(lines.length, 1);
  const row = JSON.parse(lines[0]);
  assert.equal(row.permission_denials, 1);
  assert.equal(row.diff, "");
  assert.ok(row.diagnostic && /permission/i.test(row.diagnostic), "Expected permission denial diagnostic on empty diff");
});
