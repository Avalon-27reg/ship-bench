import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { REPO_ROOT, buildIsolatedEnv, createTempWorkspace } from "./helpers.mjs";

let ws;

before(() => {
  ws = createTempWorkspace("ship-bench-tarball-");
});

after(() => {
  ws?.cleanup();
});

test("skills/ship-bench/SKILL.md complies with agentskills.io frontmatter and safe GitHub npx invocation", () => {
  const skillPath = path.join(REPO_ROOT, "skills", "ship-bench", "SKILL.md");
  assert.ok(fs.existsSync(skillPath), "Missing skills/ship-bench/SKILL.md");
  const raw = fs.readFileSync(skillPath, "utf8");

  const fmMatch = /^---\n([\s\S]*?)\n---\n/.exec(raw);
  assert.ok(fmMatch, "SKILL.md must start with YAML frontmatter");
  assert.match(fmMatch[1], /^name:\s*ship-bench\s*$/m);
  assert.match(fmMatch[1], /^description:\s*\S+/m);

  assert.match(raw, /npx --yes skills add Avalon-27reg\/ship-bench/);
  assert.match(raw, /npx --yes github:Avalon-27reg\/ship-bench/);
  assert.doesNotMatch(raw, /npx(?:\s+--yes)?\s+ship-bench\b/, "Must not advertise unpublished short npx ship-bench");
});

test("npm pack tarball enforces strict files whitelist and runs CLI from unpacked directory outside git", () => {
  const packDir = path.join(ws.root, "pack");
  const unpackDir = path.join(ws.root, "unpacked");
  const runCwd = path.join(ws.root, "outside-git-cwd");
  fs.mkdirSync(packDir, { recursive: true });
  fs.mkdirSync(unpackDir, { recursive: true });
  fs.mkdirSync(runCwd, { recursive: true });

  const packRes = spawnSync("npm", ["pack", "--pack-destination", packDir], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: buildIsolatedEnv(ws)
  });
  assert.equal(packRes.status, 0, `npm pack failed: ${packRes.stderr}`);
  const tgzName = packRes.stdout.trim().split("\n").pop().trim();
  const tgzPath = path.join(packDir, tgzName);
  assert.ok(fs.existsSync(tgzPath), `Tarball not found: ${tgzPath}`);

  const listRes = spawnSync("tar", ["-tzf", tgzPath], { encoding: "utf8" });
  assert.equal(listRes.status, 0);
  const entries = listRes.stdout.trim().split("\n");

  for (const required of [
    "package/package.json",
    "package/LICENSE",
    "package/CREDITS.md",
    "package/README.md",
    "package/README.ru.md",
    "package/README.zh-CN.md",
    "package/README.es.md",
    "package/bin/ship-bench.mjs",
    "package/tools/shot.cjs",
    "package/assets/fonts/OFL.txt",
    "package/skills/ship-bench/SKILL.md"
  ]) {
    assert.ok(entries.includes(required), `Missing required tarball entry: ${required}`);
  }

  for (const forbiddenPrefix of [
    "package/.oss-policy.json",
    "package/.githooks/",
    "package/tests/",
    "package/scripts/",
    "package/.ship-bench/"
  ]) {
    assert.equal(
      entries.some((e) => e === forbiddenPrefix || e.startsWith(forbiddenPrefix)),
      false,
      `Forbidden entry leaked into npm tarball: ${forbiddenPrefix}`
    );
  }

  const untarRes = spawnSync("tar", ["-xzf", tgzPath, "-C", unpackDir], { encoding: "utf8" });
  assert.equal(untarRes.status, 0);

  const pkgRoot = path.join(unpackDir, "package");
  const repoNodeModules = path.join(REPO_ROOT, "node_modules");
  fs.symlinkSync(repoNodeModules, path.join(pkgRoot, "node_modules"), "dir");

  const cliRes = spawnSync(
    process.execPath,
    [path.join(pkgRoot, "bin", "ship-bench.mjs"), "selftest", "--level", "1", "--lang", "en"],
    {
      cwd: runCwd,
      encoding: "utf8",
      env: buildIsolatedEnv(ws)
    }
  );
  assert.equal(cliRes.status, 0, `Unpacked tarball CLI failed:\n${cliRes.stdout}\n${cliRes.stderr}`);
  assert.match(cliRes.stdout, /46\/46/);
});
