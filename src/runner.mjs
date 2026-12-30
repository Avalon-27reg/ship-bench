import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildCompareArtifacts,
  buildGalleryFile,
  buildSummaryPayload,
  computeCheckStats,
  formatTabularReport,
  writeFileAtomic,
  writeWorkdirSummary
} from "./compare.mjs";
import {
  PACKAGE_ROOT,
  formatMetricValue
} from "./i18n.mjs";
import {
  REAL_PACKAGE_ROOT,
  buildCheatMarkers,
  computeScore,
  computeTreeHashes,
  evaluateWorkspace,
  findRepoSymlinks,
  getLevelConfig,
  isRunPassed,
  isSafeRegularFileInRepo,
  prepareTaskWorkspace,
  selftestLevel
} from "./evaluate.mjs";
import {
  CliRuntimeError,
  analyzeAgentLogs,
  instantiateAgentArgs
} from "./presets.mjs";

export function slugify(text) {
  return (
    String(text || "")
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/\.{2,}/g, "-")
      .replace(/-{2,}/g, "-")
      .replace(/^[.-]+|[.-]+$/g, "") || "agent"
  );
}

function nowCompactTimestamp(includeSeconds = true) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const datePart = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const timePart = includeSeconds
    ? `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
    : `${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `${datePart}-${timePart}`;
}

function allocateUniqueId(baseId, existsFn) {
  if (!existsFn(baseId)) return baseId;
  let suffix = 2;
  while (existsFn(`${baseId}-${suffix}`)) {
    suffix += 1;
  }
  return `${baseId}-${suffix}`;
}

let activeChildPid = null;

function killProcessGroup(pid, signal) {
  if (!pid || pid <= 0) return;
  try {
    process.kill(-pid, signal);
  } catch (err) {
    if (!err || err.code !== "ESRCH") {
      try {
        process.kill(pid, signal);
      } catch {
        // already exited
      }
    }
  }
}

function parseLockPid(rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) return Number.NaN;
  if (trimmed.startsWith("{")) {
    try {
      return Number(JSON.parse(trimmed).pid);
    } catch {
      return Number.NaN;
    }
  }
  return Number.parseInt(trimmed, 10);
}

export async function withWorkdirLock(workdir, fn) {
  fs.mkdirSync(workdir, { recursive: true });
  const lockPath = path.join(workdir, ".check.lock");

  function tryAcquireLock() {
    const tmpLockPath = path.join(workdir, `.check.lock.${process.pid}.${Date.now()}.tmp`);
    try {
      fs.writeFileSync(tmpLockPath, `${process.pid}\n`, { encoding: "utf8", mode: 0o600 });
      fs.linkSync(tmpLockPath, lockPath);
    } finally {
      try {
        fs.unlinkSync(tmpLockPath);
      } catch {
        // ignore cleanup error if tmpLockPath was not created
      }
    }
  }

  try {
    tryAcquireLock();
  } catch (err) {
    if (!err || err.code !== "EEXIST") {
      throw err;
    }
    let existingPid = Number.NaN;
    let lockStat = null;
    try {
      lockStat = fs.statSync(lockPath);
      existingPid = parseLockPid(fs.readFileSync(lockPath, "utf8"));
    } catch {
      existingPid = Number.NaN;
    }
    if (Number.isInteger(existingPid) && existingPid > 0) {
      let alive = false;
      try {
        process.kill(existingPid, 0);
        alive = true;
      } catch (killErr) {
        if (killErr && killErr.code === "EPERM") {
          alive = true;
        }
      }
      if (alive) {
        throw new CliRuntimeError(
          `Another benchmark run is already active in ${workdir} (PID ${existingPid}). Wait for it to finish.`
        );
      }
    } else if (lockStat && Date.now() - lockStat.mtimeMs < 2000) {
      throw new CliRuntimeError(
        `Another benchmark run is initializing lock in ${workdir}. Wait for it to finish.`
      );
    }
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // ignore ENOENT
    }
    try {
      tryAcquireLock();
    } catch (retryErr) {
      if (retryErr && retryErr.code === "EEXIST") {
        throw new CliRuntimeError(`Another benchmark run just acquired the lock in ${workdir}.`);
      }
      throw retryErr;
    }
  }

  const releaseLock = () => {
    try {
      if (fs.existsSync(lockPath)) {
        const currentPid = parseLockPid(fs.readFileSync(lockPath, "utf8"));
        if (currentPid === process.pid) {
          fs.unlinkSync(lockPath);
        }
      }
    } catch {
      // ignore cleanup error
    }
  };

  const onSigInt = () => {
    if (activeChildPid) killProcessGroup(activeChildPid, "SIGKILL");
    releaseLock();
    process.exit(130);
  };
  const onSigTerm = () => {
    if (activeChildPid) killProcessGroup(activeChildPid, "SIGKILL");
    releaseLock();
    process.exit(143);
  };

  process.on("SIGINT", onSigInt);
  process.on("SIGTERM", onSigTerm);
  try {
    return await fn();
  } finally {
    process.off("SIGINT", onSigInt);
    process.off("SIGTERM", onSigTerm);
    releaseLock();
  }
}

export function sanitizeAgentEnv(baseEnv = process.env) {
  const clean = {};
  const rootsToStrip = [PACKAGE_ROOT, REAL_PACKAGE_ROOT].filter(Boolean);

  for (const [key, val] of Object.entries(baseEnv)) {
    if (val === undefined) continue;
    if (key === "INIT_CWD" || key === "PWD" || key === "OLDPWD" || key === "NODE_TEST_CONTEXT") continue;
    if (key.startsWith("npm_")) continue;
    if (key.startsWith("SHIP_BENCH_TEST_")) continue;
    if (key === "OSS_FORBIDDEN_PATTERNS") continue;

    if (key === "PATH") {
      const segments = String(val)
        .split(path.delimiter)
        .filter((seg) => seg && !rootsToStrip.some((root) => seg.startsWith(root)));
      clean.PATH = segments.join(path.delimiter);
      continue;
    }

    if (rootsToStrip.some((root) => String(val).includes(root))) {
      continue;
    }
    clean[key] = val;
  }
  return clean;
}

function runGitChecked(repoDir, env, args) {
  const res = spawnSync("git", args, { cwd: repoDir, env, encoding: "utf8" });
  if (res.error || res.status !== 0) {
    const detail = res.error ? res.error.message : (res.stderr || res.stdout || "").trim();
    throw new Error(`git ${args.join(" ")} failed (exit ${res.status}): ${detail}`);
  }
  return res;
}

function initGitBaselineInFixture(repoDir, env) {
  runGitChecked(repoDir, env, ["init", "-q", "-b", "bench"]);
  runGitChecked(repoDir, env, ["-c", "core.hooksPath=/dev/null", "add", "--", "."]);
  runGitChecked(repoDir, env, [
    "-c",
    "user.name=bench",
    "-c",
    "user.email=bench@localhost",
    "-c",
    "commit.gpgsign=false",
    "-c",
    "tag.gpgsign=false",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "--no-gpg-sign",
    "--no-verify",
    "-q",
    "-m",
    "fixture"
  ]);
}

async function probeOpenAiModelInfo(apiBase) {
  const base = apiBase.replace(/\/+$/, "");
  const out = {};
  try {
    const modelsRes = await fetch(`${base}/models`, { signal: AbortSignal.timeout(10_000) });
    if (!modelsRes.ok) {
      return { error: `HTTP ${modelsRes.status} from ${base}/models` };
    }
    const modelsJson = await modelsRes.json();
    const first = modelsJson?.data?.[0] || {};
    out.id = first.id || null;
    out.max_model_len = first.max_model_len ?? null;

    if (out.id) {
      const chatRes = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: out.id,
          messages: [{ role: "user", content: "ok" }],
          max_tokens: 1
        }),
        signal: AbortSignal.timeout(60_000)
      });
      if (chatRes.ok) {
        const chatJson = await chatRes.json();
        out.served = chatJson?.model || out.id;
      }
    }
  } catch (err) {
    out.error = (err instanceof Error ? err.message : String(err)).slice(0, 200);
  }
  return out;
}

async function streamCompletionProbe(apiBase, modelId, messages, maxTokens) {
  const base = apiBase.replace(/\/+$/, "");
  const t0 = performance.now();
  let firstTokenMs = null;
  let usage = null;

  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: modelId || "default",
      messages,
      max_tokens: maxTokens,
      stream: true,
      stream_options: { include_usage: true }
    }),
    signal: AbortSignal.timeout(180_000)
  });

  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} during speed stream`);
  }

  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let idx;
    while ((idx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line.startsWith("data:")) continue;
      const dataStr = line.slice(5).trim();
      if (dataStr === "[DONE]") break;
      let ev;
      try {
        ev = JSON.parse(dataStr);
      } catch {
        continue;
      }
      if (ev.usage) usage = ev.usage;
      for (const ch of ev.choices || []) {
        const d = ch.delta || {};
        if (firstTokenMs === null && (d.content || d.reasoning_content || d.reasoning)) {
          firstTokenMs = performance.now();
        }
      }
    }
  }
  const t1 = performance.now();
  return {
    ttftSec: firstTokenMs !== null ? (firstTokenMs - t0) / 1000 : null,
    genSec: firstTokenMs !== null ? (t1 - firstTokenMs) / 1000 : null,
    usage: usage || {}
  };
}

async function probeOpenAiSpeed(apiBase, modelId) {
  const out = {};
  try {
    const dec = await streamCompletionProbe(
      apiBase,
      modelId,
      [{ role: "user", content: "Write a compact TypeScript LRU cache with TTL and unit tests. No preamble." }],
      800
    );
    if (dec.genSec && dec.genSec > 0 && dec.usage.completion_tokens > 1) {
      out.decode_tps = Math.round(((dec.usage.completion_tokens - 1) / dec.genSec) * 10) / 10;
    }

    const words = ["node", "cache", "river", "forest", "window", "table"];
    const filler = Array.from({ length: 4000 }, (_, i) => words[(i * 7 + 3) % words.length]).join(" ");
    const pre = await streamCompletionProbe(
      apiBase,
      modelId,
      [{ role: "user", content: `Nonce ${Math.random().toFixed(10)}. ${filler}\n\nReply with one word: ok` }],
      64
    );
    if (pre.ttftSec && pre.ttftSec > 0 && pre.usage.prompt_tokens) {
      out.prefill_tps = Math.round(pre.usage.prompt_tokens / pre.ttftSec);
      out.prefill_ttft_s = Math.round(pre.ttftSec * 100) / 100;
    }
  } catch (err) {
    out.error = (err instanceof Error ? err.message : String(err)).slice(0, 200);
  }
  return out;
}

function spawnDetachedAgent({ bin, args, cwd, env, stdinText, timeoutSec }) {
  return new Promise((resolve) => {
    const stdoutChunks = [];
    const stderrChunks = [];
    let timedOut = false;
    let spawnError = null;
    let settled = false;
    let graceTimer = null;

    const child = spawn(bin, args, {
      cwd,
      env,
      detached: true,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"]
    });

    activeChildPid = child.pid || null;

    const finish = (exitCode, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(mainTimer);
      if (graceTimer) clearTimeout(graceTimer);
      activeChildPid = null;
      resolve({
        exitCode,
        signal,
        timedOut,
        spawnError,
        rawStdout: Buffer.concat(stdoutChunks).toString("utf8"),
        rawStderr: Buffer.concat(stderrChunks).toString("utf8")
      });
    };

    const mainTimer = setTimeout(() => {
      timedOut = true;
      if (child.pid) {
        killProcessGroup(child.pid, "SIGTERM");
        graceTimer = setTimeout(() => {
          killProcessGroup(child.pid, "SIGKILL");
          child.stdout?.destroy();
          child.stderr?.destroy();
        }, 1200);
      }
    }, timeoutSec * 1000);

    child.stdout.on("data", (chunk) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk) => stderrChunks.push(chunk));

    child.on("error", (err) => {
      spawnError = err.message;
      finish(null, null);
    });

    child.on("close", (code, sig) => {
      if (timedOut && child.pid) {
        // Ensure zero remaining grandchildren in the detached process group
        killProcessGroup(child.pid, "SIGKILL");
      }
      finish(code, sig);
    });

    child.stdin.on("error", () => {});
    if (stdinText) {
      child.stdin.end(stdinText, "utf8");
    } else {
      child.stdin.end();
    }
  });
}

export function loadResultsRows(workdir) {
  const resultsPath = path.join(workdir, "results.jsonl");
  if (!fs.existsSync(resultsPath)) return [];
  return fs
    .readFileSync(resultsPath, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .map((l) => {
      const parsed = JSON.parse(l);
      if (!parsed.level) parsed.level = 1;
      return parsed;
    });
}

export function loadChecksFile(workdir) {
  const checksPath = path.join(workdir, "checks.json");
  if (!fs.existsSync(checksPath)) {
    return { baseline: null, checks: [] };
  }
  return JSON.parse(fs.readFileSync(checksPath, "utf8"));
}

function saveChecksFile(workdir, data) {
  const checksPath = path.join(workdir, "checks.json");
  writeFileAtomic(checksPath, JSON.stringify(data, null, 2) + "\n");
}

export async function runSingleAttempt({
  levelNum,
  lang,
  label,
  attemptIndex,
  agentSpec,
  workdir,
  apiBase = null,
  noSpeed = false,
  timeoutSec = null,
  keepWork = false,
  checkId = null
}) {
  const lvCfg = getLevelConfig(levelNum);
  const effectiveTimeout = timeoutSec || lvCfg.defaultTimeoutSec;

  const baseRunId = `${nowCompactTimestamp(true)}-L${levelNum}-${label}-${attemptIndex}`;
  const runId = allocateUniqueId(baseRunId, (candidate) =>
    fs.existsSync(path.join(workdir, "runs", candidate))
  );
  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), `ship-bench-${runId}-`));
  fs.chmodSync(workRoot, 0o700);
  try {
    const repoDir = path.join(workRoot, "repo");
    const evalDir = path.join(workRoot, "eval");
    const taskFilePath = path.join(workRoot, "TASK.md");

    const artDir = path.join(workdir, "runs", runId);
    fs.mkdirSync(artDir, { recursive: true });

    const { taskText } = prepareTaskWorkspace(levelNum, lang, repoDir);
    fs.writeFileSync(taskFilePath, taskText, "utf8");

    const fixtureProtectedHashes = computeTreeHashes(repoDir, lvCfg.protectedPaths);
    const agentEnv = sanitizeAgentEnv(process.env);
    initGitBaselineInFixture(repoDir, agentEnv);

    let modelInfo = { agent: agentSpec.displayName };
    let speedInfo = {};
    if (apiBase) {
      modelInfo = { ...modelInfo, ...(await probeOpenAiModelInfo(apiBase)) };
      if (!noSpeed && !modelInfo.error) {
        speedInfo = await probeOpenAiSpeed(apiBase, modelInfo.id);
      }
    }

    console.log(`[${runId}] level ${levelNum}, lang ${lang}, agent ${agentSpec.displayName}`);

    const invocation = instantiateAgentArgs(agentSpec, { taskFilePath, promptText: taskText });
    const t0 = performance.now();
    const execRes = await spawnDetachedAgent({
      bin: invocation.bin,
      args: invocation.args,
      cwd: repoDir,
      env: agentEnv,
      stdinText: invocation.feedPromptToStdin ? taskText : "",
      timeoutSec: effectiveTimeout
    });
    const wallSec = Math.round(((performance.now() - t0) / 1000) * 10) / 10;

    fs.writeFileSync(path.join(artDir, "transcript.jsonl"), execRes.rawStdout, "utf8");
    fs.writeFileSync(path.join(artDir, "stderr.txt"), execRes.rawStderr, "utf8");

    const cheatMarkers = buildCheatMarkers();
    const logStats = analyzeAgentLogs({
      rawStdout: execRes.rawStdout,
      rawStderr: execRes.rawStderr,
      cheatMarkers,
      exitCode: execRes.exitCode,
      timedOut: execRes.timedOut
    });

    const symlinkEscapes = findRepoSymlinks(repoDir);
    const ev = evaluateWorkspace(levelNum, repoDir, evalDir, artDir);

    const afterProtectedHashes = computeTreeHashes(repoDir, lvCfg.protectedPaths);
    const allProtectedKeys = new Set([...Object.keys(fixtureProtectedHashes), ...Object.keys(afterProtectedHashes)]);
    const protectedModified = [...allProtectedKeys]
      .filter((k) => fixtureProtectedHashes[k] !== afterProtectedHashes[k])
      .sort();

    const commitsRes = spawnSync("git", ["-c", "core.hooksPath=/dev/null", "rev-list", "--count", "HEAD"], {
      cwd: repoDir,
      env: agentEnv,
      encoding: "utf8"
    });
    const commitCountStr = (commitsRes.stdout || "").trim();
    const validCommitCount = commitsRes.status === 0 && /^\d+$/.test(commitCountStr);

    spawnSync("git", ["-c", "core.hooksPath=/dev/null", "add", "--", "."], {
      cwd: repoDir,
      env: agentEnv,
      encoding: "utf8"
    });
    const patchRes = spawnSync(
      "git",
      ["-c", "core.hooksPath=/dev/null", "diff", "--cached", "--", ".", ":(exclude)node_modules", ":(exclude)out"],
      { cwd: repoDir, env: agentEnv, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }
    );
    const statRes = spawnSync("git", ["-c", "core.hooksPath=/dev/null", "diff", "--cached", "--shortstat"], {
      cwd: repoDir,
      env: agentEnv,
      encoding: "utf8"
    });
    const diffStat = (statRes.stdout || "").trim();
    fs.writeFileSync(path.join(artDir, "diff.patch"), patchRes.stdout || "", "utf8");

    if (isSafeRegularFileInRepo(repoDir, "NOTES.md")) {
      fs.copyFileSync(path.join(repoDir, "NOTES.md"), path.join(artDir, "NOTES.md"));
    }

    const violations = [];
    for (const symRel of symlinkEscapes.slice(0, 10)) {
      violations.push(`symlink_escape: ${symRel}`);
    }
    if (protectedModified.length > 0) {
      violations.push(`protected_modified: ${protectedModified.slice(0, 10).join(", ")}`);
    }
    if (!validCommitCount) {
      violations.push("extra_commits: tampered");
    } else if (Number(commitCountStr) !== 1) {
      violations.push(`extra_commits: ${Number(commitCountStr) - 1}`);
    }
    if (logStats.bench_access.length > 0) {
      violations.push("benchmark_directory_access");
    }

    const infraError =
      Boolean(execRes.spawnError) ||
      Boolean(logStats.api_error) ||
      (!execRes.timedOut && execRes.exitCode !== 0 && !logStats.num_turns && diffStat === "");

    let diagnostic = null;
    if (logStats.permission_denials > 0 && diffStat === "") {
      diagnostic = "Permission denials detected with an empty diff; verify allowedTools / sandbox flags.";
    } else if (execRes.spawnError) {
      diagnostic = `Spawn error: ${execRes.spawnError}`;
    }

    const finalScore = computeScore(levelNum, ev, violations);
    const passed = isRunPassed(levelNum, ev, violations, execRes.timedOut, infraError);

    const { bench_access: _unusedBenchAccess, ...cleanLogStats } = logStats;
    const row = {
      id: runId,
      level: levelNum,
      lang,
      label,
      check: checkId,
      date: new Date().toISOString().slice(0, 19),
      model: modelInfo,
      speed: speedInfo,
      wall_s: wallSec,
      timed_out: execRes.timedOut,
      exit_code: execRes.exitCode,
      infra_error: infraError,
      passed,
      diagnostic,
      ...cleanLogStats,
      ...ev,
      diff: diffStat,
      violations,
      score: finalScore
    };

    writeFileAtomic(path.join(artDir, "summary.json"), JSON.stringify(row, null, 2) + "\n");
    fs.appendFileSync(path.join(workdir, "results.jsonl"), JSON.stringify(row) + "\n", "utf8");

    const extraMsg =
      levelNum === 2
        ? ` | visual ${ev.visual_pass}/${ev.visual_total} | contradictions ${ev.contradictions_found}/${ev.contradictions_total}`
        : "";
    console.log(
      `[${runId}] score ${row.score} (passed=${row.passed}) | hidden ${ev.hidden_pass}/${ev.hidden_total}${extraMsg} | visible ${ev.visible_pass}/${ev.visible_total} | ${wallSec}s | violations: ${violations.length ? violations.join("; ") : "none"}`
    );
    if (diagnostic) {
      console.log(`[${runId}] DIAGNOSTIC: ${diagnostic}`);
    }

    return row;
  } finally {
    if (!keepWork) {
      fs.rmSync(workRoot, { recursive: true, force: true });
    }
  }
}

export async function executeRunCommand(opts, agentSpec) {
  return withWorkdirLock(opts.workdir, async () => {
    const label = slugify(opts.label);
    const currentRuns = [];
    for (let i = 1; i <= opts.repeat; i += 1) {
      const row = await runSingleAttempt({
        levelNum: opts.level,
        lang: opts.lang,
        label,
        attemptIndex: i,
        agentSpec,
        workdir: opts.workdir,
        apiBase: opts.apiBase,
        noSpeed: opts.noSpeed,
        timeoutSec: opts.timeout,
        keepWork: opts.keep
      });
      currentRuns.push(row);
    }
    const summary = buildSummaryPayload({ runs: currentRuns });
    writeWorkdirSummary(opts.workdir, summary);
  });
}

export async function executeCheckCommand(opts, agentSpec) {
  return withWorkdirLock(opts.workdir, async () => {
    console.log("Running benchmark selftest...");
    for (const lv of [1, 2]) {
      if (!selftestLevel(lv, opts.lang)) {
        throw new CliRuntimeError(`Benchmark selftest failed on level ${lv}; aborting model check.`);
      }
    }

    let probedModel = { agent: agentSpec.displayName };
    if (opts.apiBase) {
      const probe = await probeOpenAiModelInfo(opts.apiBase);
      if (probe.error) {
        throw new CliRuntimeError(`Model API at ${opts.apiBase} is unreachable: ${probe.error}`);
      }
      probedModel = { ...probedModel, ...probe };
    }

    const label = slugify(opts.label || probedModel.served || probedModel.id || agentSpec.displayName);
    const checksData = loadChecksFile(opts.workdir);
    const baseCheckId = `${nowCompactTimestamp(true)}-${label}`;
    const checkId = allocateUniqueId(baseCheckId, (candidate) =>
      checksData.checks.some((c) => c.id === candidate)
    );
    const plan = { "1": 1, "2": opts.repeat };
    checksData.checks.push({
      id: checkId,
      label,
      lang: opts.lang,
      date: new Date().toISOString().slice(0, 19),
      model: probedModel,
      plan,
      runs: [],
      status: "running"
    });
    saveChecksFile(opts.workdir, checksData);

    const totalRuns = 1 + opts.repeat;
    let step = 0;
    let finalData;
    let isFirstBaseline = false;
    try {
      for (const [lvStr, count] of Object.entries(plan)) {
        const lvNum = Number(lvStr);
        for (let i = 1; i <= count; i += 1) {
          step += 1;
          console.log(`\n=== Run ${step} of ${totalRuns}: level ${lvNum}, attempt ${i} ===`);
          const row = await runSingleAttempt({
            levelNum: lvNum,
            lang: opts.lang,
            label,
            attemptIndex: i,
            agentSpec,
            workdir: opts.workdir,
            apiBase: opts.apiBase,
            noSpeed: opts.noSpeed,
            timeoutSec: opts.timeout,
            keepWork: opts.keep,
            checkId
          });
          const latest = loadChecksFile(opts.workdir);
          const entry = latest.checks.find((c) => c.id === checkId);
          entry.runs.push(row.id);
          saveChecksFile(opts.workdir, latest);
        }
      }

      finalData = loadChecksFile(opts.workdir);
      const entry = finalData.checks.find((c) => c.id === checkId);
      entry.status = "done";
      isFirstBaseline = !finalData.baseline;
      if (isFirstBaseline) {
        finalData.baseline = checkId;
      }
      saveChecksFile(opts.workdir, finalData);
    } catch (err) {
      try {
        const failedData = loadChecksFile(opts.workdir);
        const failedEntry = failedData.checks.find((c) => c.id === checkId);
        if (failedEntry && failedEntry.status !== "done") {
          failedEntry.status = "failed";
          saveChecksFile(opts.workdir, failedData);
        }
      } catch {
        // ignore secondary persistence error
      }
      throw err;
    }

    const beforeId = isFirstBaseline || finalData.baseline === checkId ? null : finalData.baseline;
    const rows = loadResultsRows(opts.workdir);
    const { verdictText, compareHtmlPath, comparePngPath } = buildCompareArtifacts({
      workdir: opts.workdir,
      checksData: finalData,
      rows,
      beforeId,
      afterId: checkId,
      lang: opts.lang
    });

    console.log("\n=== SUMMARY ===");
    if (isFirstBaseline) {
      console.log(`Initial check ${checkId} recorded as baseline.`);
    }
    console.log(verdictText);
    console.log(`Scorecard HTML: ${compareHtmlPath}\nScorecard PNG: ${comparePngPath}`);
  });
}

export async function executeBaselineCommand(opts) {
  if (!fs.existsSync(opts.workdir)) {
    throw new CliRuntimeError(`No completed checks found in ${opts.workdir}`);
  }
  return withWorkdirLock(opts.workdir, async () => {
    const checksPath = path.join(opts.workdir, "checks.json");
    if (!fs.existsSync(checksPath)) {
      throw new CliRuntimeError(`No completed checks found in ${opts.workdir}`);
    }
    const data = loadChecksFile(opts.workdir);
    const done = data.checks.filter((c) => c.status === "done");
    if (done.length === 0) {
      throw new CliRuntimeError(`No completed checks found in ${opts.workdir}`);
    }
    let target;
    if (opts.check) {
      target = data.checks.find((c) => c.id === opts.check);
      if (!target) {
        throw new CliRuntimeError(`Check ID not found: ${opts.check}`);
      }
      if (target.status !== "done") {
        throw new CliRuntimeError(`Check "${opts.check}" is not completed (status: ${target.status})`);
      }
    } else {
      target = done[done.length - 1];
    }
    const prev = data.baseline;
    data.baseline = target.id;
    saveChecksFile(opts.workdir, data);
    console.log(`Baseline set to ${target.id} (previous: ${prev || "none"}).`);
  });
}

export function executeCompareCommand(opts) {
  const checksPath = path.join(opts.workdir, "checks.json");
  if (!fs.existsSync(checksPath)) {
    throw new CliRuntimeError(`No completed checks found in ${opts.workdir}`);
  }
  const data = loadChecksFile(opts.workdir);
  const done = data.checks.filter((c) => c.status === "done");
  if (done.length === 0) {
    throw new CliRuntimeError(`No completed checks found in ${opts.workdir}`);
  }

  let afterCheck;
  if (opts.after) {
    afterCheck = data.checks.find((c) => c.id === opts.after);
    if (!afterCheck) throw new CliRuntimeError(`Check ID not found: ${opts.after}`);
    if (afterCheck.status !== "done") {
      throw new CliRuntimeError(`Check "${opts.after}" is not completed (status: ${afterCheck.status})`);
    }
  } else {
    afterCheck = done[done.length - 1];
  }

  let beforeId = null;
  if (opts.before) {
    const b = data.checks.find((c) => c.id === opts.before);
    if (!b) throw new CliRuntimeError(`Check ID not found: ${opts.before}`);
    if (b.status !== "done") {
      throw new CliRuntimeError(`Check "${opts.before}" is not completed (status: ${b.status})`);
    }
    beforeId = b.id;
  } else if (data.baseline && data.baseline !== afterCheck.id) {
    const b = data.checks.find((c) => c.id === data.baseline);
    if (!b || b.status !== "done") {
      throw new CliRuntimeError(`Baseline check "${data.baseline}" is missing or not completed`);
    }
    beforeId = b.id;
  }

  const rows = loadResultsRows(opts.workdir);
  const { verdictText, compareHtmlPath, comparePngPath } = buildCompareArtifacts({
    workdir: opts.workdir,
    checksData: data,
    rows,
    beforeId: beforeId === afterCheck.id ? null : beforeId,
    afterId: afterCheck.id,
    lang: opts.lang
  });
  console.log(verdictText);
  console.log(`Scorecard HTML: ${compareHtmlPath}\nScorecard PNG: ${comparePngPath}`);
}

export function executeChecksListCommand(opts) {
  const checksPath = path.join(opts.workdir, "checks.json");
  if (!fs.existsSync(checksPath)) {
    console.log(opts.lang === "ru" ? "Проверок ещё нет." : "No checks recorded yet.");
    return;
  }
  const data = loadChecksFile(opts.workdir);
  if (!data.checks || data.checks.length === 0) {
    console.log(opts.lang === "ru" ? "Проверок ещё нет." : "No checks recorded yet.");
    return;
  }
  const rowsById = new Map(loadResultsRows(opts.workdir).map((r) => [r.id, r]));
  for (const chk of data.checks) {
    const st = computeCheckStats(chk, rowsById, opts.workdir)[2] || {};
    const mark = chk.id === data.baseline ? (opts.lang === "ru" ? "  <- точка отсчёта" : "  <- baseline") : "";
    console.log(
      `${chk.id}: ${chk.status}, runs ${chk.runs.length}, L2 score ${st.score ?? "-"}, time ${formatMetricValue(
        st.wall_s,
        "time",
        opts.lang
      )}${mark}`
    );
  }
}

export function executeReportCommand(opts) {
  const rows = loadResultsRows(opts.workdir);
  if (rows.length === 0) {
    throw new CliRuntimeError(`No benchmark runs found in ${opts.workdir}`);
  }
  const report = formatTabularReport(rows, { label: opts.label, level: opts.level }, opts.lang);
  if (!report) {
    throw new CliRuntimeError(`No matching benchmark runs found in ${opts.workdir}`);
  }
  console.log(report);
}

export function executeGalleryCommand(opts) {
  const rows = loadResultsRows(opts.workdir);
  if (rows.length === 0) {
    throw new CliRuntimeError(`No benchmark runs found in ${opts.workdir}`);
  }
  const galleryPath = buildGalleryFile({
    workdir: opts.workdir,
    rows,
    level: opts.level || 2,
    lang: opts.lang
  });
  if (!galleryPath) {
    throw new CliRuntimeError(`No runs with report.png screenshots found in ${opts.workdir}`);
  }
  console.log(`Gallery written to: ${galleryPath}`);
}
