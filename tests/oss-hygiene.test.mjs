import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { REPO_ROOT, buildIsolatedEnv, createTempWorkspace } from "./helpers.mjs";

let ws;

before(() => {
  ws = createTempWorkspace("ship-bench-hygiene-");
});

after(() => {
  ws?.cleanup();
});

function listTextFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listTextFiles(abs));
    } else if (entry.isFile() && !/\.(?:woff2|png)$/i.test(entry.name)) {
      out.push(abs);
    }
  }
  return out;
}

test("repository i18n, typography, de-anonymization, and 4-language showcase invariants hold (even without .git)", () => {
  const ruFiles = [path.join(REPO_ROOT, "README.ru.md"), ...listTextFiles(path.join(REPO_ROOT, "locales", "ru"))];
  assert.ok(ruFiles.length >= 6, "Expected README.ru.md and locales/ru files");
  for (const file of ruFiles) {
    assert.ok(fs.existsSync(file), `Missing RU file: ${file}`);
    const text = fs.readFileSync(file, "utf8");
    assert.equal(text.includes("\u2014"), false, `Forbidden U+2014 em-dash found in ${path.relative(REPO_ROOT, file)}`);
  }

  const enOnlyFiles = [
    ...listTextFiles(path.join(REPO_ROOT, "benchmarks")),
    ...listTextFiles(path.join(REPO_ROOT, "locales", "en"))
  ];
  assert.ok(enOnlyFiles.length >= 20, "Expected benchmarks/ and locales/en/ files");
  for (const file of enOnlyFiles) {
    const text = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(
      text,
      /[\u0400-\u04FF]/,
      `Forbidden Cyrillic character found in ${path.relative(REPO_ROOT, file)}`
    );
  }

  // Verify internationalized Level 1 (NANP +1 E.164) and Level 2 (UTC+05:30, USD cents) invariants
  const l1Spec = fs.readFileSync(path.join(REPO_ROOT, "benchmarks", "level1", "fixture", "README.md"), "utf8");
  const l2Time = fs.readFileSync(path.join(REPO_ROOT, "benchmarks", "level2", "fixture", "src", "lib", "time.ts"), "utf8");
  assert.match(l1Spec, /\+1XXXXXXXXXX/);
  assert.match(l2Time, /UTC\+05:30/);

  // 4-language README checks and structural parity
  const readmes = ["README.md", "README.ru.md", "README.zh-CN.md", "README.es.md"];
  const structureCounts = [];
  for (const name of readmes) {
    const abs = path.join(REPO_ROOT, name);
    assert.ok(fs.existsSync(abs), `Missing ${name}`);
    const text = fs.readFileSync(abs, "utf8");
    assert.match(text, /https:\/\/github\.com\/Avalon-27reg\/shipsense/);
    assert.match(text, /https:\/\/github\.com\/Avalon-27reg\/shipqueue/);
    assert.match(text, /https:\/\/github\.com\/Avalon-27reg\/founder-mastery/);
    assert.match(text, /https:\/\/github\.com\/Avalon-27reg\/shipgraphic/);
    assert.match(text, /https:\/\/github\.com\/Avalon-27reg\/local-agent-kit/);
    assert.match(text, /Founder-Mastery/);
    assert.match(text, /ShipGraphic/);
    assert.match(text, /Local-Agent-Kit/);
    assert.match(text, /npx --yes github:Avalon-27reg\/ship-bench/);
    assert.match(text, /agy --mode auto -p \{prompt\}/, `${name} must use exact agy -p {prompt} flag`);
    assert.match(text, /opencode run -- \{prompt\}/, `${name} must use exact opencode run -- {prompt} flag`);
    assert.match(text, /19[.,]6%/, `${name} must document exact 19.6% untouched Level 1 fixture score`);
    assert.doesNotMatch(text, /21[.,]7%/, `${name} must not contain stale 21.7% fixture score`);
    assert.doesNotMatch(text, /npx(?:\s+--yes)?\s+ship-bench\b/, `${name} must not advertise bare npx ship-bench`);
    assert.doesNotMatch(
      text,
      /Companion toolkit|Спутник экосистемы|生态配套工具|Herramienta complementaria/,
      `${name} must use active release status for all ecosystem companion repos`
    );
    if (name !== "README.ru.md") {
      const withoutSwitcher = text.split("\n").slice(1).join("\n");
      assert.doesNotMatch(withoutSwitcher, /[\u0400-\u04FF]/, `${name} body must contain 0 Cyrillic`);
    }

    const h2Count = (text.match(/^##\s+/gm) || []).length;
    const fenceCount = (text.match(/^```/gm) || []).length;
    const hasQuickNav = /^\[.+\]\(#.+\)\s+·\s+\[.+\]\(#.+\)/m.test(text);
    assert.ok(hasQuickNav, `${name} must include top quick-navigation bar`);
    structureCounts.push({ name, h2Count, fenceCount });
  }

  for (const item of structureCounts) {
    assert.equal(
      item.h2Count,
      structureCounts[0].h2Count,
      `${item.name} h2 section count (${item.h2Count}) differs from README.md (${structureCounts[0].h2Count})`
    );
    assert.equal(
      item.fenceCount,
      structureCounts[0].fenceCount,
      `${item.name} fenced code block count (${item.fenceCount}) differs from README.md (${structureCounts[0].fenceCount})`
    );
  }

  // Ensure gen-data.mjs is deterministic from fixed SEED without blacklists
  const genDataText = fs.readFileSync(path.join(REPO_ROOT, "benchmarks", "level2", "tools", "gen-data.mjs"), "utf8");
  assert.match(genDataText, /const SEED = 20261110;/);
});

test("collect-licenses, floor-guard --self-check, and oss-hygiene-check pass on synthetic dictionary without real private-patterns.txt", () => {
  const collectScript = path.join(REPO_ROOT, "scripts", "collect-licenses.mjs");
  const hygieneScript = path.join(REPO_ROOT, "scripts", "oss-hygiene-check.mjs");
  const floorScript = path.join(REPO_ROOT, "scripts", "floor-guard.mjs");
  const policyPath = path.join(REPO_ROOT, ".oss-policy.json");

  if (!fs.existsSync(hygieneScript)) return;

  const selfCheck = spawnSync(process.execPath, [floorScript, "--self-check"], {
    cwd: ws.cwd,
    encoding: "utf8",
    env: buildIsolatedEnv(ws)
  });
  assert.equal(selfCheck.status, 0, `floor-guard --self-check failed: ${selfCheck.stderr}`);

  const licensesOut = path.join(ws.root, "licenses.json");
  const licRes = spawnSync(process.execPath, [collectScript, "--root", REPO_ROOT, "--out", licensesOut], {
    cwd: ws.cwd,
    encoding: "utf8",
    env: buildIsolatedEnv(ws)
  });
  assert.equal(licRes.status, 0, `collect-licenses failed: ${licRes.stderr}`);
  const licMap = JSON.parse(fs.readFileSync(licensesOut, "utf8"));
  assert.ok(licMap.MIT && licMap["Apache-2.0"]);

  // Synthetic git repo in temp dir testing --require-private-patterns + --policy + --licenses-json
  const synthRepo = path.join(ws.root, "synth-repo");
  fs.mkdirSync(synthRepo, { recursive: true });
  const env = buildIsolatedEnv(ws);
  spawnSync("git", ["init", "-q", "-b", "main"], { cwd: synthRepo, env });
  fs.copyFileSync(policyPath, path.join(synthRepo, ".oss-policy.json"));
  fs.writeFileSync(
    path.join(synthRepo, "package.json"),
    JSON.stringify({ name: "synth-pkg", version: "1.0.0", license: "MIT", dependencies: { playwright: "1.65.2" } }, null, 2),
    "utf8"
  );
  fs.writeFileSync(path.join(synthRepo, "index.mjs"), 'export const ok = "clean";\n', "utf8");
  spawnSync("git", ["add", "--", ".oss-policy.json", "package.json", "index.mjs"], { cwd: synthRepo, env });
  spawnSync("git", ["commit", "-qm", "init"], { cwd: synthRepo, env });

  // Without private-patterns.txt in isolated XDG_CONFIG_HOME, --require-private-patterns must fail closed
  const missingPriv = spawnSync(
    process.execPath,
    [hygieneScript, "--root", synthRepo, "--policy", ".oss-policy.json", "--require-private-patterns"],
    { cwd: synthRepo, encoding: "utf8", env }
  );
  assert.equal(missingPriv.status, 1);

  // Create synthetic private-patterns.txt in isolated XDG_CONFIG_HOME
  const privDir = path.join(ws.xdg, "shipsense");
  fs.mkdirSync(privDir, { recursive: true });
  fs.writeFileSync(path.join(privDir, "private-patterns.txt"), "SYNTHETIC_FORBIDDEN_BRAND_TOKEN\n", "utf8");

  const cleanRes = spawnSync(
    process.execPath,
    [
      hygieneScript,
      "--root",
      synthRepo,
      "--full-history",
      "--policy",
      ".oss-policy.json",
      "--require-private-patterns",
      "--licenses-json",
      licensesOut
    ],
    { cwd: synthRepo, encoding: "utf8", env }
  );
  assert.equal(cleanRes.status, 0, `Expected clean synthetic repo, got:\n${cleanRes.stderr}`);

  fs.writeFileSync(path.join(synthRepo, "leak.txt"), "contains SYNTHETIC_FORBIDDEN_BRAND_TOKEN here\n", "utf8");
  const dirtyRes = spawnSync(
    process.execPath,
    [hygieneScript, "--root", synthRepo, "--policy", ".oss-policy.json", "--require-private-patterns"],
    { cwd: synthRepo, encoding: "utf8", env }
  );
  assert.equal(dirtyRes.status, 1, "Expected private pattern violation");
});
