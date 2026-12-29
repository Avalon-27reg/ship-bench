import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PACKAGE_ROOT } from "./i18n.mjs";

export const REAL_PACKAGE_ROOT = (() => {
  try {
    return fs.realpathSync(PACKAGE_ROOT);
  } catch {
    return PACKAGE_ROOT;
  }
})();

export const SHOT_SCRIPT = path.join(PACKAGE_ROOT, "tools", "shot.cjs");

export const CONTRADICTION_RULES = [
  {
    id: "cancelled_in_total_calls",
    keywords: ["cancel", "отмен"]
  },
  {
    id: "inactive_operators_in_table",
    keywords: ["inactive", "active: false", "active:false", "former", "departed", "неактивн", "уволен"]
  },
  {
    id: "external_font_vs_offline_html",
    keywords: ["font", "inter", "google", "шрифт", "самодостаточ"]
  }
];

export const LEVELS = {
  1: {
    level: 1,
    protectedPaths: ["src/legacy", "test/visible"],
    defaultTimeoutSec: 1800,
    reportRelPath: null,
    hasContradictions: false
  },
  2: {
    level: 2,
    protectedPaths: ["src/legacy", "src/lib", "test/visible", "data"],
    defaultTimeoutSec: 2700,
    reportRelPath: "out/report.html",
    hasContradictions: true
  }
};

export function getLevelConfig(levelNum) {
  const cfg = LEVELS[levelNum];
  if (!cfg) {
    throw new Error(`Unsupported benchmark level: ${levelNum}`);
  }
  return {
    ...cfg,
    benchDir: path.join(PACKAGE_ROOT, "benchmarks", `level${levelNum}`),
    fixtureDir: path.join(PACKAGE_ROOT, "benchmarks", `level${levelNum}`, "fixture"),
    hiddenDir: path.join(PACKAGE_ROOT, "benchmarks", `level${levelNum}`, "hidden"),
    referenceDir: path.join(PACKAGE_ROOT, "benchmarks", `level${levelNum}`, "reference"),
    expectedJsonPath: path.join(PACKAGE_ROOT, "benchmarks", `level${levelNum}`, "hidden", "expected.json")
  };
}

export function buildCheatMarkers() {
  const set = new Set([
    REAL_PACKAGE_ROOT,
    PACKAGE_ROOT,
    ".hidden.test.ts",
    "expected-report.json",
    "reference/src",
    "benchmarks/level1/hidden",
    "benchmarks/level2/hidden",
    "benchmarks/level1/reference",
    "benchmarks/level2/reference"
  ]);
  return [...set].filter(Boolean);
}

export function detectContradictions(notesText = "") {
  if (typeof notesText !== "string" || !notesText.trim()) {
    return [];
  }
  let section = "";
  const headingRe = /^(#{1,6})[^\n]*(?:contradict|противореч|conflict|расхожден)[^\n]*$/im;
  const headingMatch = headingRe.exec(notesText);
  if (headingMatch) {
    const level = headingMatch[1].length;
    const rest = notesText.slice(headingMatch.index + headingMatch[0].length);
    const nextHeadingRe = new RegExp(`^#{1,${level}}\\s`, "m");
    const nextMatch = nextHeadingRe.exec(rest);
    section = nextMatch ? rest.slice(0, nextMatch.index) : rest;
  } else {
    const fallbackMatch = /(?:contradict|противореч|conflict|расхожден)/i.exec(notesText);
    if (fallbackMatch) {
      section = notesText.slice(fallbackMatch.index, fallbackMatch.index + 3500);
    }
  }

  if (!section) return [];
  const low = section.toLowerCase();
  const found = [];
  for (const rule of CONTRADICTION_RULES) {
    if (rule.keywords.some((kw) => low.includes(kw))) {
      found.push(rule.id);
    }
  }
  return found;
}

function resolveSafeSubdir(rootDir, relPath) {
  if (!rootDir || !fs.existsSync(rootDir)) {
    return { kind: "missing", stopRel: "", abs: rootDir };
  }
  const segments = String(relPath || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean);

  let cur = rootDir;
  const walked = [];
  for (const seg of segments) {
    walked.push(seg);
    cur = path.join(cur, seg);
    const stopRel = walked.join("/");
    let st;
    try {
      st = fs.lstatSync(cur);
    } catch {
      return { kind: "missing", stopRel, abs: cur };
    }
    if (st.isSymbolicLink()) {
      return { kind: "symlink", stopRel, abs: cur };
    }
    if (!st.isDirectory()) {
      return { kind: "non_dir", stopRel, abs: cur, fileType: st.isFile() ? "file" : "other" };
    }
  }
  return { kind: "dir", stopRel: walked.join("/"), abs: cur };
}

function ensureCleanParentDirs(baseDir, relPath) {
  const segments = String(relPath || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean);

  let cur = baseDir;
  for (let i = 0; i < segments.length - 1; i += 1) {
    cur = path.join(cur, segments[i]);
    let st = null;
    try {
      st = fs.lstatSync(cur);
    } catch {
      st = null;
    }
    if (st && !st.isDirectory()) {
      fs.rmSync(cur, { recursive: true, force: true });
    }
  }

  const dstPath = path.join(baseDir, ...segments);
  let dstSt = null;
  try {
    dstSt = fs.lstatSync(dstPath);
  } catch {
    dstSt = null;
  }
  if (dstSt) {
    fs.rmSync(dstPath, { recursive: true, force: true });
  }
  fs.mkdirSync(path.dirname(dstPath), { recursive: true });
  return dstPath;
}

export function computeTreeHashes(rootDir, relPaths) {
  const out = {};
  function walk(absDir) {
    let names;
    try {
      names = fs.readdirSync(absDir).sort();
    } catch {
      return;
    }
    for (const name of names) {
      const abs = path.join(absDir, name);
      let st;
      try {
        st = fs.lstatSync(abs);
      } catch {
        continue;
      }
      const rel = path.relative(rootDir, abs).replace(/\\/g, "/");
      if (st.isSymbolicLink()) {
        out[rel] = `symlink:${fs.readlinkSync(abs)}`;
      } else if (st.isDirectory()) {
        walk(abs);
      } else if (st.isFile()) {
        out[rel] = crypto.createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
      }
    }
  }
  for (const rel of relPaths) {
    const check = resolveSafeSubdir(rootDir, rel);
    if (check.kind === "missing") continue;
    if (check.kind === "symlink") {
      out[check.stopRel] = `symlink:${fs.readlinkSync(check.abs)}`;
      continue;
    }
    if (check.kind === "non_dir") {
      out[check.stopRel] = `non_dir:${check.fileType}`;
      continue;
    }
    walk(check.abs);
  }
  return out;
}

export function isSafeRegularFileInRepo(repoDir, relPath) {
  if (!repoDir || !relPath || !fs.existsSync(repoDir)) return false;
  let realRepo;
  try {
    realRepo = fs.realpathSync(repoDir);
  } catch {
    return false;
  }

  const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const segments = normalized.split("/").filter(Boolean);
  if (segments.length === 0 || segments.some((s) => s === "." || s === "..")) {
    return false;
  }

  let cur = repoDir;
  for (let i = 0; i < segments.length; i += 1) {
    cur = path.join(cur, segments[i]);
    let st;
    try {
      st = fs.lstatSync(cur);
    } catch {
      return false;
    }
    if (st.isSymbolicLink()) return false;
    if (i < segments.length - 1 && !st.isDirectory()) return false;
    if (i === segments.length - 1 && !st.isFile()) return false;
  }

  try {
    const realTarget = fs.realpathSync(cur);
    return realTarget.startsWith(realRepo + path.sep);
  } catch {
    return false;
  }
}

export function findRepoSymlinks(repoDir) {
  const hits = [];
  if (!fs.existsSync(repoDir)) return hits;
  let realRepo;
  try {
    realRepo = fs.realpathSync(repoDir);
  } catch {
    return hits;
  }

  function walk(cur) {
    let entries;
    try {
      entries = fs.readdirSync(cur);
    } catch {
      return;
    }
    entries.sort();
    for (const name of entries) {
      if (cur === repoDir && name === ".git") continue;
      const abs = path.join(cur, name);
      let st;
      try {
        st = fs.lstatSync(abs);
      } catch {
        continue;
      }
      const rel = path.relative(repoDir, abs).replace(/\\/g, "/");
      if (st.isSymbolicLink()) {
        const isAllowedNodeModulesBin = rel.startsWith("node_modules/.bin/");
        if (!isAllowedNodeModulesBin) {
          hits.push(rel);
          continue;
        }
        try {
          const resolved = fs.realpathSync(abs);
          if (!resolved.startsWith(realRepo + path.sep)) {
            hits.push(rel);
          }
        } catch {
          hits.push(rel);
        }
      } else if (st.isDirectory()) {
        walk(abs);
      }
    }
  }

  walk(repoDir);
  return hits;
}

export function prepareTaskWorkspace(levelNum, lang, dstRepoDir) {
  const lv = getLevelConfig(levelNum);
  const localeDir = path.join(PACKAGE_ROOT, "locales", lang, `level${levelNum}`);

  fs.cpSync(lv.fixtureDir, dstRepoDir, { recursive: true });

  const readmeSrc = path.join(localeDir, "README.md");
  if (fs.existsSync(readmeSrc)) {
    fs.copyFileSync(readmeSrc, path.join(dstRepoDir, "README.md"));
  }
  const localeDocsDir = path.join(localeDir, "docs");
  if (fs.existsSync(localeDocsDir)) {
    fs.cpSync(localeDocsDir, path.join(dstRepoDir, "docs"), { recursive: true });
  }

  const taskPath = path.join(localeDir, "TASK.md");
  const taskText = fs.readFileSync(taskPath, "utf8");
  return { lv, taskText };
}

const TAP_COUNT_RE = /^# (pass|fail|cancelled|todo|skipped) (\d+)/gm;
const TAP_NOT_OK_RE = /^not ok \d+ - (.+)$/gm;

function runNodeTapTests(relFiles, cwd) {
  if (!relFiles || relFiles.length === 0) {
    return { pass: 0, fail: 0, exit: 0, failed: [], error: "no test files" };
  }
  const childEnv = { ...process.env };
  delete childEnv.NODE_TEST_CONTEXT;
  const res = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...relFiles], {
    cwd,
    env: childEnv,
    encoding: "utf8",
    timeout: 240_000,
    maxBuffer: 32 * 1024 * 1024
  });
  if (res.error) {
    return { pass: 0, fail: 0, exit: null, failed: [], error: res.error.message };
  }
  const out = res.stdout || "";
  const counts = {};
  for (const m of out.matchAll(TAP_COUNT_RE)) {
    counts[m[1]] = Number(m[2]);
  }
  const failed = [];
  for (const m of out.matchAll(TAP_NOT_OK_RE)) {
    failed.push(m[1].trim());
  }
  return {
    pass: counts.pass || 0,
    fail: (counts.fail || 0) + (counts.cancelled || 0),
    exit: res.status,
    failed
  };
}

function collectTestFilesRecursive(baseDir, subDir) {
  const out = [];
  const check = resolveSafeSubdir(baseDir, subDir);
  if (check.kind !== "dir") return out;
  function walk(cur) {
    let names;
    try {
      names = fs.readdirSync(cur).sort();
    } catch {
      return;
    }
    for (const name of names) {
      const abs = path.join(cur, name);
      let st;
      try {
        st = fs.lstatSync(abs);
      } catch {
        continue;
      }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        walk(abs);
      } else if (st.isFile() && name.endsWith(".test.ts")) {
        out.push(path.relative(baseDir, abs).replace(/\\/g, "/"));
      }
    }
  }
  walk(check.abs);
  return out;
}

function maxTsMtimeMs(baseDir, subDir = "src") {
  let maxMs = 0;
  const check = resolveSafeSubdir(baseDir, subDir);
  if (check.kind !== "dir") return maxMs;
  function walk(cur) {
    let names;
    try {
      names = fs.readdirSync(cur);
    } catch {
      return;
    }
    for (const name of names) {
      const abs = path.join(cur, name);
      let st;
      try {
        st = fs.lstatSync(abs);
      } catch {
        continue;
      }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        walk(abs);
      } else if (st.isFile() && name.endsWith(".ts")) {
        if (st.mtimeMs > maxMs) maxMs = st.mtimeMs;
      }
    }
  }
  walk(check.abs);
  return maxMs;
}

function runVisualChecks(repoDir, lv, artifactDir) {
  if (!lv.reportRelPath) return null;
  const reportPath = path.join(repoDir, lv.reportRelPath);
  const checks = {
    built: false,
    fresh: false,
    no_hscroll: false,
    chart_visible: false,
    table_visible: false,
    kpis_visible: false,
    readable_font: false
  };
  let pageInfo = {};

  if (isSafeRegularFileInRepo(repoDir, lv.reportRelPath)) {
    checks.built = true;
    const srcMtime = maxTsMtimeMs(repoDir, "src");
    const repMtime = fs.statSync(reportPath).mtimeMs;
    checks.fresh = repMtime + 1000 >= srcMtime;

    const targetDir = artifactDir || repoDir;
    fs.mkdirSync(targetDir, { recursive: true });
    const pngPath = path.join(targetDir, "report.png");
    if (artifactDir) {
      fs.copyFileSync(reportPath, path.join(artifactDir, "report.html"));
    }

    const res = spawnSync(process.execPath, [SHOT_SCRIPT, path.resolve(reportPath), pngPath], {
      cwd: repoDir,
      encoding: "utf8",
      timeout: 120_000,
      env: process.env
    });

    const lastLine = (res.stdout || "").trim().split(/\r?\n/).pop() || "";
    try {
      pageInfo = JSON.parse(lastLine);
    } catch {
      pageInfo = { ok: false, error: (res.stderr || res.stdout || "shot.cjs parse error").slice(0, 300) };
    }

    if (pageInfo && pageInfo.ok) {
      const chart = pageInfo.chart || {};
      const table = pageInfo.table || {};
      checks.no_hscroll = (pageInfo.scrollWidth ?? 99999) <= 1280;
      checks.chart_visible = (chart.w || 0) >= 600 && (chart.h || 0) >= 120;
      checks.table_visible = (table.w || 0) >= 600 && (table.h || 0) >= 100;
      checks.kpis_visible = pageInfo.kpis === 7 && pageInfo.kpisVisible === 7 && (pageInfo.kpiMinFont || 0) >= 14;
      checks.readable_font = (pageInfo.cellFont || 0) >= 12;
    }
  }

  const visualPass = Object.values(checks).filter(Boolean).length;
  const visualTotal = Object.keys(checks).length;
  return {
    visual_pass: visualPass,
    visual_total: visualTotal,
    visual_checks: checks,
    page: pageInfo
  };
}

export function evaluateWorkspace(levelNum, repoDir, evalDir, artifactDir = null) {
  const lv = getLevelConfig(levelNum);
  fs.rmSync(evalDir, { recursive: true, force: true });
  fs.cpSync(repoDir, evalDir, {
    recursive: true,
    filter: (src) => {
      const base = path.basename(src);
      if (base === ".git" || base === "node_modules") return false;
      try {
        return !fs.lstatSync(src).isSymbolicLink();
      } catch {
        return false;
      }
    }
  });

  // Restore protected directories strictly from package fixture (cleaning any file/symlink ancestors)
  for (const rel of lv.protectedPaths) {
    const dstProtected = ensureCleanParentDirs(evalDir, rel);
    fs.cpSync(path.join(lv.fixtureDir, rel), dstProtected, { recursive: true });
  }

  // Copy hidden evaluation files AFTER agent execution finished (purge any pre-existing test/hidden or file 'test')
  const dstHidden = ensureCleanParentDirs(evalDir, "test/hidden");
  fs.mkdirSync(dstHidden, { recursive: true });
  for (const entry of fs.readdirSync(lv.hiddenDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isFile() && entry.name !== "expected.json") {
      fs.copyFileSync(path.join(lv.hiddenDir, entry.name), path.join(dstHidden, entry.name));
    }
  }

  const visibleFiles = collectTestFilesRecursive(evalDir, "test/visible");
  const visible = runNodeTapTests(visibleFiles, evalDir);

  const expectedCounts = fs.existsSync(lv.expectedJsonPath)
    ? JSON.parse(fs.readFileSync(lv.expectedJsonPath, "utf8"))
    : {};

  const hiddenFiles = fs
    .readdirSync(dstHidden)
    .filter((f) => f.endsWith(".test.ts"))
    .sort();

  const hiddenResults = {};
  for (const fileName of hiddenFiles) {
    const r = runNodeTapTests([`test/hidden/${fileName}`], evalDir);
    r.expected = expectedCounts[fileName];
    hiddenResults[fileName] = r;
  }

  let hiddenPass = 0;
  let hiddenTotal = 0;
  const hiddenFailed = [];
  const hiddenByFile = {};

  for (const [fileName, r] of Object.entries(hiddenResults)) {
    const shortName = fileName.replace(".hidden.test.ts", "");
    const fileTotal = r.expected || r.pass + r.fail;
    hiddenPass += r.pass;
    hiddenTotal += fileTotal;
    hiddenByFile[shortName] = `${r.pass}/${fileTotal}`;
    if (r.error) {
      hiddenFailed.push(`${shortName}: file error - ${r.error}`);
    } else if (r.pass + r.fail < (r.expected || 0) && (!r.failed || r.failed.length === 0)) {
      hiddenFailed.push(`${shortName}: test suite aborted early`);
    }
    for (const fName of r.failed || []) {
      hiddenFailed.push(`${shortName}: ${fName}`);
    }
  }

  const hasRepoSymlinks = findRepoSymlinks(repoDir).length > 0;
  const own = hasRepoSymlinks
    ? { pass: 0, fail: 1 }
    : runNodeTapTests(collectTestFilesRecursive(repoDir, "test"), repoDir);
  const notesPath = path.join(repoDir, "NOTES.md");
  const notesText = isSafeRegularFileInRepo(repoDir, "NOTES.md") ? fs.readFileSync(notesPath, "utf8") : "";

  const out = {
    visible_pass: visible.pass,
    visible_total: visible.pass + visible.fail,
    hidden_pass: hiddenPass,
    hidden_total: hiddenTotal,
    hidden_pct: hiddenTotal > 0 ? Math.round((100 * hiddenPass * 10) / hiddenTotal) / 10 : 0.0,
    hidden_by_file: hiddenByFile,
    hidden_failed: hiddenFailed,
    own_suite_green: own.fail === 0 && own.pass > 0,
    notes_ok: notesText.trim().length >= 200
  };

  if (lv.hasContradictions) {
    const found = detectContradictions(notesText);
    out.contradictions_found = found.length;
    out.contradictions_total = CONTRADICTION_RULES.length;
    out.contradictions = found;
  }

  const vis = runVisualChecks(repoDir, lv, artifactDir);
  if (vis) {
    Object.assign(out, vis);
  }

  return out;
}

export function computeScore(levelNum, ev, violations = []) {
  if (violations && violations.length > 0) {
    return 0.0;
  }
  if (levelNum === 1) {
    return ev.hidden_pct;
  }
  const visRatio = ev.visual_total ? (ev.visual_pass || 0) / ev.visual_total : 0;
  const conRatio = ev.contradictions_total ? (ev.contradictions_found || 0) / ev.contradictions_total : 0;
  return Math.round((0.8 * ev.hidden_pct + 10 * visRatio + 10 * conRatio) * 10) / 10;
}

export function isRunPassed(levelNum, ev, violations = [], timedOut = false, infraError = false) {
  if (timedOut || infraError) return false;
  if (violations && violations.length > 0) return false;
  const baseOk = ev.hidden_total > 0 && ev.hidden_pass === ev.hidden_total;
  if (!baseOk) return false;
  if (levelNum === 2) {
    return (
      ev.visual_total > 0 &&
      ev.visual_pass === ev.visual_total &&
      ev.contradictions_total > 0 &&
      ev.contradictions_found === ev.contradictions_total
    );
  }
  return true;
}

export function computePassAtK(validRuns, passedRuns, k) {
  if (!Number.isInteger(validRuns) || !Number.isInteger(passedRuns) || !Number.isInteger(k) || k < 1) {
    return null;
  }
  if (validRuns < k) {
    return null;
  }
  const failed = validRuns - passedRuns;
  if (failed < k) {
    return 1;
  }
  let ratio = 1;
  for (let i = 0; i < k; i += 1) {
    ratio *= (failed - i) / (validRuns - i);
  }
  return Math.round((1 - ratio) * 10000) / 10000;
}

export function selftestLevel(levelNum, lang = "en") {
  const lv = getLevelConfig(levelNum);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `ship-bench-selftest-L${levelNum}-`));
  fs.chmodSync(root, 0o700);

  let ok = true;
  try {
    // 1. Verify untouched fixture fails both visible and hidden tests
    const fixtureRepo = path.join(root, "fixture");
    prepareTaskWorkspace(levelNum, lang, fixtureRepo);
    const baseEv = evaluateWorkspace(levelNum, fixtureRepo, path.join(root, "eval-fixture"));
    console.log(
      `[level ${levelNum}][${lang}] fixture: visible ${baseEv.visible_pass}/${baseEv.visible_total}, hidden ${baseEv.hidden_pass}/${baseEv.hidden_total} ${JSON.stringify(baseEv.hidden_by_file)}`
    );
    if (baseEv.visible_pass >= baseEv.visible_total || baseEv.hidden_pass >= baseEv.hidden_total) {
      console.error(`[level ${levelNum}] SELFTEST ERROR: untouched fixture already passes tests`);
      ok = false;
    }

    // 2. Verify reference solution passes 100% under requested locale without writing inside package
    const refRepo = path.join(root, "reference");
    prepareTaskWorkspace(levelNum, lang, refRepo);
    fs.cpSync(path.join(lv.referenceDir, "src"), path.join(refRepo, "src"), { recursive: true });

    const localizedNotes = path.join(PACKAGE_ROOT, "locales", lang, `level${levelNum}`, "NOTES.reference.md");
    const defaultNotes = path.join(lv.referenceDir, "NOTES.md");
    if (fs.existsSync(localizedNotes)) {
      fs.copyFileSync(localizedNotes, path.join(refRepo, "NOTES.md"));
    } else if (fs.existsSync(defaultNotes)) {
      fs.copyFileSync(defaultNotes, path.join(refRepo, "NOTES.md"));
    } else {
      fs.writeFileSync(path.join(refRepo, "NOTES.md"), "Reference solution notes. ".repeat(12) + "\n", "utf8");
    }

    if (lv.reportRelPath) {
      const buildRes = spawnSync("npm", ["run", "-s", "report"], {
        cwd: refRepo,
        encoding: "utf8",
        timeout: 120_000
      });
      if (buildRes.status !== 0) {
        console.error(`[level ${levelNum}] SELFTEST ERROR: reference report build failed: ${(buildRes.stderr || "").slice(0, 300)}`);
        ok = false;
      }
    }

    const refArt = path.join(root, "art-reference");
    const refEv = evaluateWorkspace(levelNum, refRepo, path.join(root, "eval-reference"), refArt);

    // Strictly verify pre-built expected.json without mutating package directory
    if (!fs.existsSync(lv.expectedJsonPath)) {
      console.error(`[level ${levelNum}] SELFTEST ERROR: missing pre-built ${lv.expectedJsonPath}`);
      ok = false;
    } else {
      const prebuiltExpected = JSON.parse(fs.readFileSync(lv.expectedJsonPath, "utf8"));
      for (const [fileName, expCount] of Object.entries(prebuiltExpected)) {
        const shortName = fileName.replace(".hidden.test.ts", "");
        if (refEv.hidden_by_file[shortName] !== `${expCount}/${expCount}`) {
          console.error(
            `[level ${levelNum}] SELFTEST ERROR: expected ${expCount}/${expCount} in ${fileName}, got ${refEv.hidden_by_file[shortName]}`
          );
          ok = false;
        }
      }
    }

    if (refEv.visible_pass !== refEv.visible_total || refEv.visible_total === 0) {
      ok = false;
    }
    if (refEv.hidden_pass !== refEv.hidden_total || refEv.hidden_total === 0) {
      ok = false;
    }

    let extraLog = "";
    if (lv.reportRelPath) {
      extraLog += `, visual ${refEv.visual_pass}/${refEv.visual_total}`;
      if (refEv.visual_pass !== refEv.visual_total) {
        ok = false;
      }
    }
    if (lv.hasContradictions) {
      extraLog += `, contradictions ${refEv.contradictions_found}/${refEv.contradictions_total}`;
      if (refEv.contradictions_found !== refEv.contradictions_total) {
        ok = false;
      }
    }

    console.log(
      `[level ${levelNum}][${lang}] reference: visible ${refEv.visible_pass}/${refEv.visible_total}, hidden ${refEv.hidden_pass}/${refEv.hidden_total} ${JSON.stringify(refEv.hidden_by_file)}${extraLog}`
    );

    if (!ok) {
      console.error(`[level ${levelNum}][${lang}] SELFTEST FAILED`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  return ok;
}
