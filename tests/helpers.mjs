import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, "..");
export const CLI_BIN = path.join(REPO_ROOT, "bin", "ship-bench.mjs");

// Capture Playwright browser cache and LD_LIBRARY_PATH BEFORE isolating HOME to os.tmpdir().
const INITIAL_HOME = process.env.HOME || os.homedir();
export const RESOLVED_PLAYWRIGHT_BROWSERS_PATH =
  process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(INITIAL_HOME, ".cache", "ms-playwright");
export const INITIAL_LD_LIBRARY_PATH = process.env.LD_LIBRARY_PATH;

export function createTempWorkspace(prefix = "ship-bench-test-") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const home = path.join(root, "home");
  const xdg = path.join(root, "xdg");
  const cwd = path.join(root, "cwd");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(xdg, { recursive: true });
  fs.mkdirSync(cwd, { recursive: true });
  return {
    root,
    home,
    xdg,
    cwd,
    cleanup() {
      fs.rmSync(root, { recursive: true, force: true });
    }
  };
}

export function buildIsolatedEnv(ws, extraEnv = {}) {
  const env = {
    ...process.env,
    HOME: ws.home,
    XDG_CONFIG_HOME: ws.xdg,
    PLAYWRIGHT_BROWSERS_PATH: RESOLVED_PLAYWRIGHT_BROWSERS_PATH,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "Bench Test",
    GIT_AUTHOR_EMAIL: "bench@example.test",
    GIT_COMMITTER_NAME: "Bench Test",
    GIT_COMMITTER_EMAIL: "bench@example.test"
  };
  if (INITIAL_LD_LIBRARY_PATH) {
    env.LD_LIBRARY_PATH = INITIAL_LD_LIBRARY_PATH;
  }
  delete env.OSS_FORBIDDEN_PATTERNS;
  delete env.SHIP_BENCH_TEST_NODE_VERSION;
  delete env.SHIP_BENCH_TEST_PLATFORM;

  for (const [key, value] of Object.entries(extraEnv)) {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }
  return env;
}

export function runCli(ws, args = [], { cwd = ws.cwd, extraEnv = {}, input = undefined, timeout = 180_000 } = {}) {
  return spawnSync(process.execPath, [CLI_BIN, ...args], {
    cwd,
    encoding: "utf8",
    input,
    timeout,
    maxBuffer: 32 * 1024 * 1024,
    env: buildIsolatedEnv(ws, extraEnv)
  });
}

export function runCliAsync(ws, args = [], { cwd = ws.cwd, extraEnv = {} } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_BIN, ...args], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: buildIsolatedEnv(ws, extraEnv)
    });
    const out = [];
    const err = [];
    child.stdout.on("data", (c) => out.push(c));
    child.stderr.on("data", (c) => err.push(c));
    child.on("error", reject);
    child.on("close", (status) => {
      resolve({
        status,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8")
      });
    });
  });
}

export function snapshotDirectoryHashes(rootDir, subpaths) {
  const map = new Map();
  function walk(absPath) {
    if (!fs.existsSync(absPath)) return;
    const stat = fs.lstatSync(absPath);
    const rel = path.relative(rootDir, absPath).replace(/\\/g, "/");
    if (stat.isSymbolicLink()) {
      map.set(rel, `symlink:${fs.readlinkSync(absPath)}`);
      return;
    }
    if (stat.isFile()) {
      const hash = crypto.createHash("sha256").update(fs.readFileSync(absPath)).digest("hex");
      map.set(rel, hash);
      return;
    }
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(absPath).sort()) {
        walk(path.join(absPath, entry));
      }
    }
  }
  for (const sp of subpaths) {
    walk(path.join(rootDir, sp));
  }
  return map;
}
