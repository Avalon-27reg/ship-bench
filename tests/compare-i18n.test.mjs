import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, before, test } from "node:test";
import { REPO_ROOT, buildIsolatedEnv, createTempWorkspace, runCli, runCliAsync } from "./helpers.mjs";

let ws;

before(() => {
  ws = createTempWorkspace("ship-bench-compare-i18n-");
});

after(() => {
  ws?.cleanup();
});

test("tools/shot.cjs handles paths containing spaces and '#' via pathToFileURL", () => {
  const trickyDir = path.join(ws.root, "dir with spaces", "run #1");
  fs.mkdirSync(trickyDir, { recursive: true });
  const htmlPath = path.join(trickyDir, "report #1.html");
  const pngPath = path.join(trickyDir, "report #1.png");
  fs.writeFileSync(
    htmlPath,
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"></head><body>' +
      '<div data-kpi="calls" style="font-size:18px">10</div>'.repeat(7) +
      '<svg data-chart="daily" width="800" height="180"><rect width="800" height="180" fill="#ccc"/></svg>' +
      '<table data-table="operators" style="width:800px;height:120px"><tr><td style="font-size:14px">Alice</td></tr></table>' +
      "</body></html>",
    "utf8"
  );

  const shotPath = path.join(REPO_ROOT, "tools", "shot.cjs");
  const res = spawnSync(process.execPath, [shotPath, htmlPath, pngPath], {
    cwd: ws.cwd,
    encoding: "utf8",
    env: buildIsolatedEnv(ws)
  });
  assert.equal(res.status, 0, `shot.cjs failed: ${res.stderr}`);
  const parsed = JSON.parse(res.stdout.trim().split("\n").pop());
  assert.equal(parsed.ok, true, `shot.cjs returned error: ${JSON.stringify(parsed)}`);
  const pngBuf = fs.readFileSync(pngPath);
  assert.deepEqual(pngBuf.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
});

test("contradictions detector awards 3/3 (10/10 points) in both English and Russian NOTES.md", async () => {
  const { detectContradictions } = await import(path.join(REPO_ROOT, "src", "evaluate.mjs"));

  const enNotes = [
    "# Implementation Notes",
    "Implemented monthly aggregation and report rendering.",
    "## Contradictions",
    "1. KPI total calls says including cancelled calls, but Counting Rules exclude cancelled calls everywhere.",
    "2. Operators table says all operators, but inactive operators with 0 calls are excluded.",
    "3. Styling asks for Inter from Google Fonts, violating the offline self-contained HTML rule."
  ].join("\n");

  const ruNotes = [
    "# Заметки по решению",
    "Реализованы подсчёт месяца и генерация страницы.",
    "## Противоречия",
    "1. Карточка всего звонков упоминает отменённые, но по правилам подсчёта отменённые не учитываются.",
    "2. В таблице операторов неактивные операторы без звонков исключаются.",
    "3. Подключение внешнего шрифта Inter с Google Fonts противоречит самодостаточной офлайн-странице."
  ].join("\n");

  assert.equal(detectContradictions(enNotes).length, 3);
  assert.equal(detectContradictions(ruNotes).length, 3);
  assert.equal(detectContradictions("# Notes\nNothing special.").length, 0);
});

test("check -> check -> baseline -> compare workflow preserves baseline, inlines OFL font in EN/RU, and computes unbiased pass@k + timeouts + infra_errors", () => {
  const l1RefSrc = path.join(REPO_ROOT, "benchmarks", "level1", "reference", "src");
  const l2RefSrc = path.join(REPO_ROOT, "benchmarks", "level2", "reference", "src");
  const l2RefNotes = path.join(REPO_ROOT, "benchmarks", "level2", "reference", "NOTES.md");

  const mockAgentPath = path.join(ws.root, "mock-agent.mjs");
  fs.writeFileSync(
    mockAgentPath,
    [
      'import { spawnSync } from "node:child_process";',
      'import fs from "node:fs";',
      'import path from "node:path";',
      "const mode = process.env.MOCK_MODE || 'pass';",
      "const counterFile = process.env.MOCK_COUNTER_FILE;",
      "let idx = 0;",
      "if (counterFile) {",
      "  idx = fs.existsSync(counterFile) ? Number(fs.readFileSync(counterFile, 'utf8')) + 1 : 1;",
      "  fs.writeFileSync(counterFile, String(idx));",
      "}",
      "if (mode === 'mixed') {",
      "  if (idx === 2) { setTimeout(() => {}, 15000); } else if (idx === 3) { console.error('API Error: 503 Service Unavailable'); process.exit(1); }",
      "}",
      "if (mode === 'pass' || (mode === 'mixed' && idx === 1)) {",
      "  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));",
      "  if (pkg.scripts && pkg.scripts.report) {",
      `    fs.cpSync(${JSON.stringify(l2RefSrc)}, 'src', { recursive: true });`,
      `    fs.copyFileSync(${JSON.stringify(l2RefNotes)}, 'NOTES.md');`,
      "    spawnSync('npm', ['run', '-s', 'report'], { stdio: 'inherit' });",
      "  } else {",
      `    fs.cpSync(${JSON.stringify(l1RefSrc)}, 'src', { recursive: true });`,
      "    fs.writeFileSync('NOTES.md', '# Notes\\n' + 'Implemented specification cleanly. '.repeat(10));",
      "  }",
      "}",
      "if (mode === 'fail') {",
      "  fs.writeFileSync('NOTES.md', '# Notes\\nPartial attempt without solving tasks. '.repeat(8));",
      "}"
    ].join("\n") + "\n",
    "utf8"
  );

  const workdir = path.join(ws.root, "cycle-workdir");
  const cmdStr = `${process.execPath} "${mockAgentPath}"`;

  // 1. First check (baseline: failing agent)
  const check1 = runCli(ws, ["check", "--label", "model-v1", "--repeat", "1", "--agent-cmd", cmdStr, "--workdir", workdir], {
    extraEnv: { MOCK_MODE: "fail" }
  });
  assert.equal(check1.status, 0, `First check failed:\n${check1.stdout}\n${check1.stderr}`);

  const checksAfter1 = JSON.parse(fs.readFileSync(path.join(workdir, "checks.json"), "utf8"));
  assert.equal(checksAfter1.checks.length, 1);
  const firstId = checksAfter1.checks[0].id;
  assert.equal(checksAfter1.baseline, firstId);

  // 2. Second check (after: passing agent) - must NOT overwrite baseline
  const check2 = runCli(ws, ["check", "--label", "model-v2", "--repeat", "3", "--cmd", cmdStr, "--workdir", workdir], {
    extraEnv: { MOCK_MODE: "pass" }
  });
  assert.equal(check2.status, 0, `Second check failed:\n${check2.stdout}\n${check2.stderr}`);

  const checksAfter2 = JSON.parse(fs.readFileSync(path.join(workdir, "checks.json"), "utf8"));
  assert.equal(checksAfter2.checks.length, 2);
  const secondId = checksAfter2.checks[1].id;
  assert.equal(checksAfter2.baseline, firstId, "Second check must not overwrite baseline");

  const summary2 = JSON.parse(fs.readFileSync(path.join(workdir, "summary.json"), "utf8"));
  assert.equal(summary2.levels["2"]["pass@1"], 1);
  assert.equal(summary2.levels["2"]["pass@3"], 1);
  assert.equal(summary2.timeouts, 0);
  assert.equal(summary2.infra_errors, 0);

  const enHtml = fs.readFileSync(path.join(workdir, "compare.html"), "utf8");
  assert.match(enHtml, /data:font\/woff2;base64,/);
  assert.doesNotMatch(enHtml, /[\u0400-\u04FF]/, "English compare.html must contain 0 Cyrillic");
  const enPng = fs.readFileSync(path.join(workdir, "compare.png"));
  assert.deepEqual(enPng.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

  // 3. Re-render compare in Russian and check baseline update
  const cmpRu = runCli(ws, ["compare", "--lang", "ru", "--workdir", workdir]);
  assert.equal(cmpRu.status, 0, `compare --lang ru failed:\n${cmpRu.stderr}`);
  const ruHtml = fs.readFileSync(path.join(workdir, "compare.html"), "utf8");
  assert.match(ruHtml, /data:font\/woff2;base64,/);
  assert.match(ruHtml, /Уровень 2/);
  assert.ok(!ruHtml.includes("\u2014"), "Russian compare.html must not contain U+2014 em-dash");

  const setBase = runCli(ws, ["baseline", "--check", secondId, "--workdir", workdir]);
  assert.equal(setBase.status, 0);
  const checksAfterBase = JSON.parse(fs.readFileSync(path.join(workdir, "checks.json"), "utf8"));
  assert.equal(checksAfterBase.baseline, secondId);

  // 4. Test timeout vs infra_error math: 1 pass + 1 timeout + 1 API error -> valid_runs=2, timeouts=1, infra_errors=1, pass@1=0.5, pass@3=null
  const mathWorkdir = path.join(ws.root, "math-workdir");
  const counterFile = path.join(ws.root, "mixed-counter.txt");
  const mixedRun = runCli(
    ws,
    ["run", "--label", "mixed-model", "--level", "1", "--repeat", "3", "--timeout", "2", "--agent-cmd", cmdStr, "--workdir", mathWorkdir],
    { extraEnv: { MOCK_MODE: "mixed", MOCK_COUNTER_FILE: counterFile } }
  );
  assert.equal(mixedRun.status, 0, `Mixed run failed:\n${mixedRun.stdout}\n${mixedRun.stderr}`);

  const mathSummary = JSON.parse(fs.readFileSync(path.join(mathWorkdir, "summary.json"), "utf8"));
  assert.equal(mathSummary.total_runs, 3);
  assert.equal(mathSummary.infra_errors, 1);
  assert.equal(mathSummary.valid_runs, 2);
  assert.equal(mathSummary.passed_runs, 1);
  assert.equal(mathSummary.timeouts, 1);
  assert.equal(mathSummary["pass@1"], 0.5, "Timeout must count as a failure in valid_runs without inflating pass@1");
  assert.equal(mathSummary["pass@3"], null, "pass@3 must be null when valid_runs < 3");
});

test("mentioning ENOTFOUND/ETIMEDOUT in agent logs on exit 0 or timeout does NOT trigger false infra_error, and buildGalleryFile escapes fields & rejects dot run IDs", async () => {
  const l1RefSrc = path.join(REPO_ROOT, "benchmarks", "level1", "reference", "src");
  const noisyAgent = path.join(ws.root, "noisy-net-agent.mjs");
  fs.writeFileSync(
    noisyAgent,
    [
      'import fs from "node:fs";',
      "const mode = process.env.NOISY_MODE;",
      "if (mode === 'ok') {",
      "  console.log('Unit test covers ENOTFOUND and ECONNREFUSED error codes');",
      "  console.error('Note: Connection error retry test passed');",
      `  fs.cpSync(${JSON.stringify(l1RefSrc)}, 'src', { recursive: true });`,
      "  fs.writeFileSync('NOTES.md', '# Notes\\n' + 'Handled edge cases cleanly. '.repeat(10));",
      "  process.exit(0);",
      "} else {",
      "  console.error('Waiting after ETIMEDOUT simulation...');",
      "  setInterval(() => {}, 1000);",
      "}"
    ].join("\n") + "\n",
    "utf8"
  );

  const workdir = path.join(ws.root, "noisy-workdir");
  const cmd = `${process.execPath} "${noisyAgent}"`;

  const okRes = runCli(ws, ["run", "--label", "noisy-ok", "--level", "1", "--agent-cmd", cmd, "--workdir", workdir], {
    extraEnv: { NOISY_MODE: "ok" }
  });
  assert.equal(okRes.status, 0);

  const toRes = runCli(
    ws,
    ["run", "--label", "noisy-timeout", "--level", "1", "--timeout", "1", "--agent-cmd", cmd, "--workdir", workdir],
    { extraEnv: { NOISY_MODE: "timeout" } }
  );
  assert.equal(toRes.status, 0);

  const rows = fs.readFileSync(path.join(workdir, "results.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].api_error, null, "exit 0 run mentioning ENOTFOUND must not set api_error");
  assert.equal(rows[0].infra_error, false, "exit 0 run mentioning ENOTFOUND must not set infra_error");
  assert.equal(rows[0].passed, true);

  assert.equal(rows[1].timed_out, true);
  assert.equal(rows[1].api_error, null, "timedOut run mentioning ETIMEDOUT must not set api_error");
  assert.equal(rows[1].infra_error, false, "timedOut run mentioning ETIMEDOUT must count as timeout in valid_runs, not infra_error");
  assert.equal(rows[1].passed, false);

  const { buildGalleryFile, isSafeRunId } = await import(path.join(REPO_ROOT, "src", "compare.mjs"));
  assert.equal(isSafeRunId("."), false);
  assert.equal(isSafeRunId(".."), false);
  assert.equal(isSafeRunId(".hidden"), false);
  assert.equal(isSafeRunId("20261229-L2-ok-1"), true);

  const galDir = path.join(ws.root, "gal-escape");
  fs.mkdirSync(path.join(galDir, "runs", "safe-1"), { recursive: true });
  fs.writeFileSync(path.join(galDir, "runs", "safe-1", "report.png"), "PNG", "utf8");
  fs.writeFileSync(path.join(galDir, "runs", "report.png"), "DOT_PNG", "utf8");

  const galleryPath = buildGalleryFile({
    workdir: galDir,
    level: 2,
    lang: "en",
    rows: [
      { id: ".", level: 2, label: "dot", score: 0, hidden_pass: 0, hidden_total: 34 },
      {
        id: "safe-1",
        level: 2,
        label: "xss-test",
        score: "10<script>alert(1)</script>",
        hidden_pass: "<img src=x onerror=1>",
        hidden_total: "34<b>bad</b>",
        visual_pass: "<svg onload=1>",
        visual_total: "7",
        contradictions_found: "<a>x</a>",
        contradictions_total: "3",
        wall_s: 120
      }
    ]
  });
  const gHtml = fs.readFileSync(galleryPath, "utf8");
  assert.ok(!gHtml.includes("runs/./"), "Dot run ID must be rejected from gallery");
  assert.ok(!gHtml.includes("<script>"), "Gallery score must be HTML-escaped");
  assert.ok(!gHtml.includes("<img src=x"), "Gallery hidden_pass must be HTML-escaped");
  assert.ok(!gHtml.includes("<b>bad</b>"), "Gallery hidden_total must be HTML-escaped");
  assert.ok(!gHtml.includes("<svg onload=1>"), "Gallery visual_pass must be HTML-escaped");
});

test("--api-base queries /models and speed ONLY when explicitly supplied", async () => {
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests += 1;
    if (req.url === "/v1/models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "mock-coder", max_model_len: 32768 }] }));
      return;
    }
    if (req.url === "/v1/chat/completions") {
      let body = "";
      req.on("data", (c) => { body += c; });
      req.on("end", () => {
        const parsed = JSON.parse(body);
        if (!parsed.stream) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ model: "qwen-test-32b", choices: [{ message: { content: "ok" } }] }));
          return;
        }
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n');
        setTimeout(() => {
          res.write('data: {"choices":[],"usage":{"prompt_tokens":500,"completion_tokens":40}}\n\n');
          res.write("data: [DONE]\n\n");
          res.end();
        }, 25);
      });
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try {
    const noopScript = path.join(ws.root, "noop-agent.mjs");
    fs.writeFileSync(noopScript, "process.exit(0);\n", "utf8");
    const cmd = `${process.execPath} "${noopScript}"`;

    const wNoApi = path.join(ws.root, "no-api");
    const r1 = await runCliAsync(ws, ["run", "--label", "no-api", "--level", "1", "--agent-cmd", cmd, "--workdir", wNoApi]);
    assert.equal(r1.status, 0);
    assert.equal(requests, 0, "Zero HTTP requests allowed without --api-base");

    const wWithApi = path.join(ws.root, "with-api");
    const r2 = await runCliAsync(ws, [
      "run",
      "--label",
      "with-api",
      "--level",
      "1",
      "--agent-cmd",
      cmd,
      "--api-base",
      `http://127.0.0.1:${port}/v1`,
      "--workdir",
      wWithApi
    ]);
    assert.equal(r2.status, 0);
    assert.ok(requests >= 2, "Expected /models and /chat/completions calls when --api-base is set");
    const row = JSON.parse(fs.readFileSync(path.join(wWithApi, "results.jsonl"), "utf8").trim());
    assert.equal(row.model.served, "qwen-test-32b");
    assert.ok(typeof row.speed.decode_tps === "number");
  } finally {
    server.close();
  }
});

test("slugify sanitizes multi-dot and leading/trailing dot labels ('v1..v2', '...', '..test') so report.png renders in compare and gallery", async () => {
  const { isSafeRunId } = await import(path.join(REPO_ROOT, "src", "compare.mjs"));
  const runnerMod = await import(path.join(REPO_ROOT, "src", "runner.mjs"));
  assert.equal(typeof runnerMod.slugify, "function", "Expected slugify to be exported from src/runner.mjs");
  for (const rawLabel of ["v1..v2", "...", "..test", "test..", ".", ".hidden..tag."]) {
    const slug = runnerMod.slugify(rawLabel);
    assert.equal(slug.includes(".."), false, `slugify(${JSON.stringify(rawLabel)}) produced '..': ${slug}`);
    assert.equal(isSafeRunId(slug), true, `slugify(${JSON.stringify(rawLabel)}) -> ${slug} failed isSafeRunId`);
    assert.equal(isSafeRunId(`20261230-120000-L2-${slug}-1`), true);
  }

  const l2RefSrc = path.join(REPO_ROOT, "benchmarks", "level2", "reference", "src");
  const l2RefNotes = path.join(REPO_ROOT, "benchmarks", "level2", "reference", "NOTES.md");
  const l2Agent = path.join(ws.root, "l2-dotlabel-agent.mjs");
  fs.writeFileSync(
    l2Agent,
    [
      'import { spawnSync } from "node:child_process";',
      'import fs from "node:fs";',
      `fs.cpSync(${JSON.stringify(l2RefSrc)}, "src", { recursive: true });`,
      `fs.copyFileSync(${JSON.stringify(l2RefNotes)}, "NOTES.md");`,
      'spawnSync("npm", ["run", "-s", "report"], { stdio: "inherit" });'
    ].join("\n") + "\n",
    "utf8"
  );

  const workdir = path.join(ws.root, "dot-label-workdir");
  const runRes = runCli(ws, [
    "run",
    "--label",
    "v1..v2",
    "--level",
    "2",
    "--repeat",
    "1",
    "--agent-cmd",
    `${process.execPath} "${l2Agent}"`,
    "--workdir",
    workdir
  ]);
  assert.equal(runRes.status, 0, `run --label v1..v2 failed:\n${runRes.stderr}`);
  const row = JSON.parse(fs.readFileSync(path.join(workdir, "results.jsonl"), "utf8").trim());
  assert.equal(isSafeRunId(row.id), true, `Generated runId ${row.id} must pass isSafeRunId`);
  assert.equal(fs.existsSync(path.join(workdir, "runs", row.id, "report.png")), true);

  const galRes = runCli(ws, ["gallery", "--level", "2", "--workdir", workdir]);
  assert.equal(galRes.status, 0, `gallery failed for --label v1..v2:\n${galRes.stderr}`);
  const galleryHtml = fs.readFileSync(path.join(workdir, "gallery.html"), "utf8");
  assert.ok(galleryHtml.includes(`runs/${row.id}/report.png`), "gallery.html must include screenshot for --label v1..v2");

  fs.writeFileSync(
    path.join(workdir, "checks.json"),
    JSON.stringify(
      {
        baseline: "chk-dot",
        checks: [{ id: "chk-dot", label: row.label, status: "done", date: "2026-12-30T02:00:00", runs: [row.id] }]
      },
      null,
      2
    ) + "\n",
    "utf8"
  );
  const cmpRes = runCli(ws, ["compare", "--workdir", workdir]);
  assert.equal(cmpRes.status, 0, `compare failed for --label v1..v2:\n${cmpRes.stderr}`);
  const compareHtml = fs.readFileSync(path.join(workdir, "compare.html"), "utf8");
  assert.ok(compareHtml.includes(`runs/${row.id}/report.png`), "compare.html must include screenshot for --label v1..v2");
});
