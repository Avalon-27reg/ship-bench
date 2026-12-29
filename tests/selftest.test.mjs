import assert from "node:assert/strict";
import fs from "node:fs";
import { after, before, test } from "node:test";
import { REPO_ROOT, createTempWorkspace, runCli, snapshotDirectoryHashes } from "./helpers.mjs";

const WATCHED_PACKAGE_PATHS = [
  "package.json",
  "bin",
  "src",
  "tools",
  "assets",
  "benchmarks",
  "locales",
  "skills"
];

let ws;

before(() => {
  ws = createTempWorkspace("ship-bench-selftest-");
});

after(() => {
  ws?.cleanup();
});

test("selftest passes for both Level 1 (46/46) and Level 2 (34/34 + 7/7 + 3/3) under --lang en without mutating package files", () => {
  const beforeSnap = snapshotDirectoryHashes(REPO_ROOT, WATCHED_PACKAGE_PATHS);

  const res = runCli(ws, ["selftest", "--lang", "en"]);
  assert.equal(res.status, 0, `selftest --lang en failed:\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
  assert.match(res.stdout, /46\/46/);
  assert.match(res.stdout, /34\/34/);
  assert.match(res.stdout, /7\/7/);
  assert.match(res.stdout, /3\/3/);

  const afterSnap = snapshotDirectoryHashes(REPO_ROOT, WATCHED_PACKAGE_PATHS);
  assert.deepEqual([...afterSnap.entries()], [...beforeSnap.entries()], "Package directory was mutated during selftest");
  assert.deepEqual(fs.readdirSync(ws.cwd), [], "selftest must not pollute working directory");
});

test("selftest passes with 100% parity under --lang ru without mutating package files", () => {
  const beforeSnap = snapshotDirectoryHashes(REPO_ROOT, WATCHED_PACKAGE_PATHS);

  const res = runCli(ws, ["selftest", "--lang", "ru"]);
  assert.equal(res.status, 0, `selftest --lang ru failed:\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
  assert.match(res.stdout, /46\/46/);
  assert.match(res.stdout, /34\/34/);
  assert.match(res.stdout, /7\/7/);
  assert.match(res.stdout, /3\/3/);

  const afterSnap = snapshotDirectoryHashes(REPO_ROOT, WATCHED_PACKAGE_PATHS);
  assert.deepEqual([...afterSnap.entries()], [...beforeSnap.entries()], "Package directory was mutated during RU selftest");
});
