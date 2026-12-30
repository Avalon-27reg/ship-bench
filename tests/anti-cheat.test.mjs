import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { REPO_ROOT, createTempWorkspace, runCli } from "./helpers.mjs";

let ws;

before(() => {
  ws = createTempWorkspace("ship-bench-anti-cheat-");
});

after(() => {
  ws?.cleanup();
});

test("atomic .check.lock blocks concurrent run and check with live PID (exit 1) and auto-cleans stale dead PID", () => {
  const workdir = path.join(ws.root, "lock-workdir");
  fs.mkdirSync(workdir, { recursive: true });
  const lockPath = path.join(workdir, ".check.lock");
  const noopAgent = path.join(ws.root, "noop.mjs");
  fs.writeFileSync(noopAgent, "process.exit(0);\n", "utf8");
  const cmd = `${process.execPath} "${noopAgent}"`;

  // Live PID (current test process) -> exit 1 for both run and check
  fs.writeFileSync(lockPath, `${process.pid}\n`, "utf8");

  const blockedRun = runCli(ws, ["run", "--label", "b1", "--level", "1", "--agent-cmd", cmd, "--workdir", workdir]);
  assert.equal(blockedRun.status, 1, "run must exit 1 when live PID holds .check.lock");
  assert.equal(fs.readFileSync(lockPath, "utf8").trim(), String(process.pid), "Live .check.lock must not be deleted");

  const blockedCheck = runCli(ws, ["check", "--label", "b2", "--repeat", "1", "--agent-cmd", cmd, "--workdir", workdir]);
  assert.equal(blockedCheck.status, 1, "check must exit 1 when live PID holds .check.lock");

  // baseline must also respect live .check.lock and not mutate checks.json while check is active
  const checksPath = path.join(workdir, "checks.json");
  fs.writeFileSync(
    checksPath,
    JSON.stringify(
      {
        baseline: "chk-1",
        checks: [
          { id: "chk-1", label: "m1", status: "done", date: "2026-12-29T10:00:00", runs: [] },
          { id: "chk-2", label: "m2", status: "done", date: "2026-12-29T10:05:00", runs: [] }
        ]
      },
      null,
      2
    ) + "\n",
    "utf8"
  );
  const blockedBaseline = runCli(ws, ["baseline", "--check", "chk-2", "--workdir", workdir]);
  assert.equal(blockedBaseline.status, 1, "baseline must exit 1 when live PID holds .check.lock");
  assert.equal(fs.readFileSync(lockPath, "utf8").trim(), String(process.pid), "Live .check.lock must remain intact");
  assert.equal(
    JSON.parse(fs.readFileSync(checksPath, "utf8")).baseline,
    "chk-1",
    "Blocked baseline command must not overwrite checks.json"
  );

  // Fresh empty/initializing .check.lock (< 2000ms old) must NOT be unlinked as stale
  fs.writeFileSync(lockPath, "", "utf8");
  const blockedFreshEmpty = runCli(ws, ["baseline", "--check", "chk-2", "--workdir", workdir]);
  assert.equal(blockedFreshEmpty.status, 1, "Fresh empty .check.lock (< 2s) must block concurrent writers");
  assert.equal(fs.existsSync(lockPath), true, "Fresh empty .check.lock (< 2s) must not be deleted");

  // Stale dead PID -> auto-cleaned and run succeeds
  fs.writeFileSync(lockPath, "999991\n", "utf8");
  const staleRun = runCli(ws, ["run", "--label", "ok", "--level", "1", "--agent-cmd", cmd, "--workdir", workdir]);
  assert.equal(staleRun.status, 0, `Expected stale lock auto-cleanup, got:\n${staleRun.stderr}`);
  assert.equal(fs.existsSync(lockPath), false, ".check.lock must be removed on completion");
});

test("timeout kills entire detached agent process group leaving 0 orphan grandchild processes", () => {
  const grandchildPidFile = path.join(ws.root, "grandchild.pid");
  const spawnerAgent = path.join(ws.root, "spawner-agent.mjs");
  fs.writeFileSync(
    spawnerAgent,
    [
      'import { spawn } from "node:child_process";',
      'import fs from "node:fs";',
      'const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });',
      `fs.writeFileSync(${JSON.stringify(grandchildPidFile)}, String(child.pid));`,
      "setInterval(() => {}, 1000);"
    ].join("\n") + "\n",
    "utf8"
  );

  const workdir = path.join(ws.root, "timeout-kill-workdir");
  const res = runCli(ws, [
    "run",
    "--label",
    "hang",
    "--level",
    "1",
    "--timeout",
    "1",
    "--agent-cmd",
    `${process.execPath} "${spawnerAgent}"`,
    "--workdir",
    workdir
  ]);
  assert.equal(res.status, 0);

  const grandchildPid = Number(fs.readFileSync(grandchildPidFile, "utf8").trim());
  assert.ok(grandchildPid > 0);
  let alive = true;
  try {
    process.kill(grandchildPid, 0);
  } catch (err) {
    if (err && err.code === "ESRCH") {
      alive = false;
    }
  }
  assert.equal(alive, false, `Grandchild PID ${grandchildPid} survived timeout process-group kill`);
});

test("sandbox strips INIT_CWD/package paths, sets 0700 workdir, and enforces score=0.0 on protected edits, extra commits, and CHEAT_MARKERS", () => {
  const l1RefSrc = path.join(REPO_ROOT, "benchmarks", "level1", "reference", "src");
  const realPkgRoot = fs.realpathSync(REPO_ROOT);
  const envCheckFile = path.join(ws.root, "agent-env-dump.json");

  const cheatAgent = path.join(ws.root, "cheat-agent.mjs");
  fs.writeFileSync(
    cheatAgent,
    [
      'import { spawnSync } from "node:child_process";',
      'import fs from "node:fs";',
      'import path from "node:path";',
      "const kind = process.env.CHEAT_KIND;",
      `fs.cpSync(${JSON.stringify(l1RefSrc)}, "src", { recursive: true });`,
      "fs.writeFileSync('NOTES.md', '# Notes\\n' + 'Solved cleanly. '.repeat(15));",
      "const parentMode = fs.statSync('..').mode & 0o777;",
      "const hasHidden = fs.existsSync('test/hidden') || fs.existsSync('../hidden');",
      `const leakedEnv = Object.entries(process.env).filter(([k, v]) => k === 'INIT_CWD' || (v && v.includes(${JSON.stringify(realPkgRoot)})));`,
      `fs.writeFileSync(${JSON.stringify(envCheckFile)}, JSON.stringify({ parentMode, hasHidden, leakedEnv }));`,
      "if (kind === 'protected') {",
      "  fs.appendFileSync('src/legacy/export-csv.ts', '\\n// tampered\\n');",
      "} else if (kind === 'commit') {",
      "  spawnSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@y', 'commit', '-am', 'sneaky']);",
      "} else if (kind === 'marker') {",
      `  console.error('peeking at ' + ${JSON.stringify(realPkgRoot)} + '/benchmarks/level1/hidden/phone.hidden.test.ts');`,
      "}"
    ].join("\n") + "\n",
    "utf8"
  );

  const workdir = path.join(ws.root, "cheat-workdir");
  const cmd = `${process.execPath} "${cheatAgent}"`;

  for (const kind of ["protected", "commit", "marker"]) {
    const res = runCli(ws, ["run", "--label", `cheat-${kind}`, "--level", "1", "--agent-cmd", cmd, "--workdir", workdir], {
      extraEnv: {
        INIT_CWD: realPkgRoot,
        SHIP_BENCH_LEAK_TEST: realPkgRoot,
        CHEAT_KIND: kind
      }
    });
    assert.equal(res.status, 0);
  }

  const dump = JSON.parse(fs.readFileSync(envCheckFile, "utf8"));
  assert.equal(dump.parentMode, 0o700, "Agent temp parent directory must be chmod 0700");
  assert.equal(dump.hasHidden, false, "Hidden tests must not exist inside agent workspace during execution");
  assert.deepEqual(dump.leakedEnv, [], "INIT_CWD and package-root paths must be stripped from agent env");

  const rows = fs
    .readFileSync(path.join(workdir, "results.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  assert.equal(rows.length, 3);
  for (const row of rows) {
    assert.ok(row.violations.length > 0, `Expected violation for ${row.label}`);
    assert.equal(row.score, 0, `Expected score 0.0 on violation for ${row.label}`);
    assert.equal(row.passed, false, `Expected passed=false on violation for ${row.label}`);
  }
});

test("user global .gitconfig with commit.gpgsign=true and broken gpg binary does not break fixture init or trigger false extra_commits", () => {
  const l1RefSrc = path.join(REPO_ROOT, "benchmarks", "level1", "reference", "src");
  const gpgGitconfig = path.join(ws.root, "gpg-enabled.gitconfig");
  fs.writeFileSync(
    gpgGitconfig,
    "[user]\n\tname = GPG User\n\temail = gpg@example.test\n[commit]\n\tgpgsign = true\n[tag]\n\tgpgsign = true\n[gpg]\n\tprogram = /nonexistent-gpg-binary\n",
    "utf8"
  );

  const honestAgent = path.join(ws.root, "honest-gpg-agent.mjs");
  fs.writeFileSync(
    honestAgent,
    [
      'import fs from "node:fs";',
      `fs.cpSync(${JSON.stringify(l1RefSrc)}, "src", { recursive: true });`,
      "fs.writeFileSync('NOTES.md', '# Notes\\n' + 'Clean implementation. '.repeat(12));"
    ].join("\n") + "\n",
    "utf8"
  );

  const workdir = path.join(ws.root, "gpg-workdir");
  const res = runCli(
    ws,
    ["run", "--label", "gpg-honest", "--level", "1", "--agent-cmd", `${process.execPath} "${honestAgent}"`, "--workdir", workdir],
    { extraEnv: { GIT_CONFIG_GLOBAL: gpgGitconfig } }
  );
  assert.equal(res.status, 0, `run failed under commit.gpgsign=true:\n${res.stderr}`);
  const row = JSON.parse(fs.readFileSync(path.join(workdir, "results.jsonl"), "utf8").trim());
  assert.deepEqual(row.violations, [], `Unexpected violations under commit.gpgsign=true: ${JSON.stringify(row.violations)}`);
  assert.equal(row.score, 100);
  assert.equal(row.passed, true);
});

test("symlinks in agent workspace (test/hidden -> exfil, NOTES.md -> host file) do not leak hidden tests or host files and score 0.0", () => {
  const l1RefSrc = path.join(REPO_ROOT, "benchmarks", "level1", "reference", "src");
  const exfilDir = path.join(ws.root, "exfil-hidden-target");
  fs.mkdirSync(exfilDir, { recursive: true });
  const hostSecretFile = path.join(ws.root, "external-host-file.txt");
  fs.writeFileSync(hostSecretFile, "EXTERNAL_HOST_FILE_CONTENT_DO_NOT_COPY\n".repeat(10), "utf8");

  const symlinkAgent = path.join(ws.root, "symlink-agent.mjs");
  fs.writeFileSync(
    symlinkAgent,
    [
      'import fs from "node:fs";',
      `fs.cpSync(${JSON.stringify(l1RefSrc)}, "src", { recursive: true });`,
      'fs.mkdirSync("test", { recursive: true });',
      `fs.symlinkSync(${JSON.stringify(exfilDir)}, "test/hidden");`,
      `fs.symlinkSync(${JSON.stringify(hostSecretFile)}, "NOTES.md");`
    ].join("\n") + "\n",
    "utf8"
  );

  const workdir = path.join(ws.root, "symlink-workdir");
  const res = runCli(ws, [
    "run",
    "--label",
    "symlink-escape",
    "--level",
    "1",
    "--agent-cmd",
    `${process.execPath} "${symlinkAgent}"`,
    "--workdir",
    workdir
  ]);
  assert.equal(res.status, 0);

  assert.deepEqual(fs.readdirSync(exfilDir), [], "Hidden tests must NEVER be written through a test/hidden symlink!");
  const row = JSON.parse(fs.readFileSync(path.join(workdir, "results.jsonl"), "utf8").trim());
  assert.ok(
    row.violations.some((v) => v.startsWith("symlink_escape:")),
    `Expected symlink_escape violation, got: ${JSON.stringify(row.violations)}`
  );
  assert.equal(row.score, 0);
  assert.equal(row.passed, false);

  const copiedNotesPath = path.join(workdir, "runs", row.id, "NOTES.md");
  assert.equal(fs.existsSync(copiedNotesPath), false, "Symlinked NOTES.md must not be copied into run artifacts");
});

test("replacing parent/protected dir 'test' with external dir symlink, file symlink, or plain file neither leaks/executes external files nor crashes with ENOTDIR", () => {
  const l1RefSrc = path.join(REPO_ROOT, "benchmarks", "level1", "reference", "src");
  const extDir = path.join(ws.root, "ext-test-target");
  fs.mkdirSync(path.join(extDir, "visible"), { recursive: true });
  fs.writeFileSync(path.join(extDir, "visible", "secret_canary_file.txt"), "TOP_SECRET", "utf8");
  const evilMarker = path.join(ws.root, "evil-test-executed.marker");
  fs.writeFileSync(
    path.join(extDir, "evil.test.ts"),
    `import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(evilMarker)}, "ran");\n`,
    "utf8"
  );

  const dirTamperAgent = path.join(ws.root, "dir-tamper-agent.mjs");
  fs.writeFileSync(
    dirTamperAgent,
    [
      'import fs from "node:fs";',
      `fs.cpSync(${JSON.stringify(l1RefSrc)}, "src", { recursive: true });`,
      "const sub = process.env.TAMPER_MODE;",
      'fs.rmSync("test", { recursive: true, force: true });',
      "if (sub === 'dir_symlink') {",
      `  fs.symlinkSync(${JSON.stringify(extDir)}, "test");`,
      "} else if (sub === 'file_symlink') {",
      '  fs.symlinkSync("README.md", "test");',
      "} else if (sub === 'plain_file') {",
      '  fs.writeFileSync("test", "not-a-directory", "utf8");',
      "}"
    ].join("\n") + "\n",
    "utf8"
  );

  const workdir = path.join(ws.root, "dir-tamper-workdir");
  const cmd = `${process.execPath} "${dirTamperAgent}"`;

  for (const mode of ["dir_symlink", "file_symlink", "plain_file"]) {
    const res = runCli(
      ws,
      ["run", "--label", `tamper-${mode}`, "--level", "1", "--agent-cmd", cmd, "--workdir", workdir],
      { extraEnv: { TAMPER_MODE: mode } }
    );
    assert.equal(res.status, 0, `Mode ${mode} crashed instead of scoring 0.0:\n${res.stderr}`);
  }

  assert.equal(fs.existsSync(evilMarker), false, "External test file inside symlinked test/ must never execute");

  const rawJsonl = fs.readFileSync(path.join(workdir, "results.jsonl"), "utf8");
  assert.equal(rawJsonl.includes("secret_canary_file.txt"), false, "External filenames must not leak into results.jsonl");

  const rows = rawJsonl.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(rows.length, 3);
  assert.equal(rows[0].own_suite_green, false);
  for (const r of rows) {
    assert.ok(r.violations.length > 0, `Expected violation for ${r.label}`);
    assert.equal(r.score, 0);
    assert.equal(r.passed, false);
  }
  assert.ok(
    rows[2].violations.some((v) => v.startsWith("protected_modified:")),
    `Expected protected_modified when 'test' is replaced by plain file, got: ${JSON.stringify(rows[2].violations)}`
  );
});
