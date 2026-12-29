import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { selftestLevel } from "./evaluate.mjs";
import { PACKAGE_ROOT, validateLang } from "./i18n.mjs";
import { CliRuntimeError, CliUsageError, resolveAgentSpec } from "./presets.mjs";
import {
  executeBaselineCommand,
  executeCheckCommand,
  executeChecksListCommand,
  executeCompareCommand,
  executeGalleryCommand,
  executeReportCommand,
  executeRunCommand
} from "./runner.mjs";

const PLAYWRIGHT_PIN = "1.65.2";

const SUBCOMMANDS = new Set([
  "selftest",
  "check",
  "run",
  "baseline",
  "compare",
  "checks",
  "report",
  "gallery"
]);

function checkPlatformAndNode() {
  const platform = process.env.SHIP_BENCH_TEST_PLATFORM || process.platform;
  if (platform === "win32") {
    throw new CliUsageError(
      "Native Windows (win32) is not supported. Run ship-bench inside WSL2 (Linux) or on macOS."
    );
  }

  const rawVersion = process.env.SHIP_BENCH_TEST_NODE_VERSION || process.versions.node;
  const parts = String(rawVersion).split(".").map((n) => Number.parseInt(n, 10));
  const major = parts[0] || 0;
  const minor = parts[1] || 0;
  if (major < 22 || (major === 22 && minor < 18)) {
    throw new CliUsageError(
      `Node.js >= 22.18.0 is required for native TypeScript execution (detected v${rawVersion}).`
    );
  }
}

function checkChromiumInstalled() {
  let execPath = "";
  try {
    execPath = chromium.executablePath();
  } catch {
    execPath = "";
  }
  if (!execPath || !fs.existsSync(execPath)) {
    throw new CliUsageError(
      `Playwright Chromium browser binary was not found. Install it with:\n  npx playwright@${PLAYWRIGHT_PIN} install chromium`
    );
  }
}

function printHelp() {
  console.log(`ship-bench v1.0.0 - Visual two-tier TypeScript benchmark for coding agents

Usage:
  ship-bench selftest [--level 1|2] [--lang en|ru]
  ship-bench check [--preset claude | --agent-cmd "<cli args>"] [--label NAME] [--repeat 3] [--api-base URL] [--no-speed] [--workdir DIR] [--lang en|ru]
  ship-bench run --label NAME [--preset claude | --agent-cmd "<cli args>"] [--level 1|2] [--repeat 1] [--timeout SEC] [--api-base URL] [--no-speed] [--keep] [--workdir DIR] [--lang en|ru]
  ship-bench baseline [--check ID] [--workdir DIR]
  ship-bench compare [--before ID] [--after ID] [--workdir DIR] [--lang en|ru]
  ship-bench checks [--workdir DIR] [--lang en|ru]
  ship-bench report [--level 1|2] [--label NAME] [--workdir DIR] [--lang en|ru]
  ship-bench gallery [--level 2] [--workdir DIR] [--lang en|ru]
`);
}

function parsePositiveInt(raw, flagName, allowedSet = null) {
  if (!/^\d+$/.test(String(raw))) {
    throw new CliUsageError(`${flagName} expects a positive integer, got "${raw}"`);
  }
  const val = Number.parseInt(raw, 10);
  if (val < 1) {
    throw new CliUsageError(`${flagName} must be >= 1`);
  }
  if (allowedSet && !allowedSet.has(val)) {
    throw new CliUsageError(`${flagName} must be one of ${[...allowedSet].join(", ")}, got ${val}`);
  }
  return val;
}

export function parseCliArgs(argv) {
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    return { help: true };
  }
  if (argv.length === 1 && (argv[0] === "--version" || argv[0] === "-v")) {
    return { version: true };
  }

  const subcmd = argv[0];
  if (!SUBCOMMANDS.has(subcmd)) {
    throw new CliUsageError(`Unknown subcommand "${subcmd}". Expected one of: ${[...SUBCOMMANDS].join(", ")}`);
  }

  const opts = {
    subcmd,
    lang: "en",
    workdir: path.resolve(process.cwd(), ".ship-bench"),
    level: null,
    repeat: null,
    label: null,
    preset: null,
    agentCmd: null,
    apiBase: null,
    noSpeed: false,
    timeout: null,
    keep: false,
    check: null,
    before: null,
    after: null
  };

  const takeValue = (flag, idx) => {
    const next = argv[idx + 1];
    if (next === undefined || next.startsWith("--")) {
      throw new CliUsageError(`${flag} requires a value`);
    }
    return next;
  };

  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--lang") {
      opts.lang = takeValue(arg, i);
      i += 1;
      if (!validateLang(opts.lang)) {
        throw new CliUsageError(`Invalid --lang "${opts.lang}". Supported languages: en, ru`);
      }
    } else if (arg === "--workdir") {
      opts.workdir = path.resolve(process.cwd(), takeValue(arg, i));
      i += 1;
    } else if (arg === "--level") {
      opts.level = parsePositiveInt(takeValue(arg, i), "--level", new Set([1, 2]));
      i += 1;
    } else if (arg === "--repeat") {
      opts.repeat = parsePositiveInt(takeValue(arg, i), "--repeat");
      i += 1;
    } else if (arg === "--timeout") {
      opts.timeout = parsePositiveInt(takeValue(arg, i), "--timeout");
      i += 1;
    } else if (arg === "--label") {
      opts.label = takeValue(arg, i);
      i += 1;
    } else if (arg === "--preset") {
      opts.preset = takeValue(arg, i);
      i += 1;
    } else if (arg === "--agent-cmd" || arg === "--cmd") {
      opts.agentCmd = takeValue(arg, i);
      i += 1;
    } else if (arg === "--api-base") {
      const rawUrl = takeValue(arg, i);
      i += 1;
      let parsedUrl;
      try {
        parsedUrl = new URL(rawUrl);
      } catch {
        throw new CliUsageError(`Invalid --api-base URL "${rawUrl}"`);
      }
      if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
        throw new CliUsageError(`--api-base must use http:// or https://, got "${parsedUrl.protocol}"`);
      }
      opts.apiBase = rawUrl;
    } else if (arg === "--no-speed") {
      opts.noSpeed = true;
    } else if (arg === "--keep") {
      opts.keep = true;
    } else if (arg === "--check" && subcmd === "baseline") {
      opts.check = takeValue(arg, i);
      i += 1;
    } else if (arg === "--before" && subcmd === "compare") {
      opts.before = takeValue(arg, i);
      i += 1;
    } else if (arg === "--after" && subcmd === "compare") {
      opts.after = takeValue(arg, i);
      i += 1;
    } else {
      throw new CliUsageError(`Unknown or unsupported flag "${arg}" for subcommand "${subcmd}"`);
    }
  }

  if (subcmd === "run") {
    if (!opts.label) {
      throw new CliUsageError('Subcommand "run" requires --label <name>');
    }
    if (opts.level === null) opts.level = 1;
    if (opts.repeat === null) opts.repeat = 1;
  } else if (subcmd === "check") {
    if (opts.repeat === null) opts.repeat = 3;
  }

  return opts;
}

export async function runCli(argv = process.argv.slice(2)) {
  try {
    checkPlatformAndNode();
    const opts = parseCliArgs(argv);

    if (opts.help) {
      printHelp();
      return 0;
    }
    if (opts.version) {
      const pkg = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf8"));
      console.log(pkg.version);
      return 0;
    }

    let agentSpec = null;
    if (opts.subcmd === "run" || opts.subcmd === "check") {
      agentSpec = resolveAgentSpec({
        preset: opts.preset,
        agentCmd: opts.agentCmd,
        env: process.env
      });
    }

    if (["selftest", "run", "check", "compare"].includes(opts.subcmd)) {
      checkChromiumInstalled();
    }

    if (opts.subcmd === "selftest") {
      const levels = opts.level ? [opts.level] : [1, 2];
      let allOk = true;
      for (const lv of levels) {
        if (!selftestLevel(lv, opts.lang)) {
          allOk = false;
        }
      }
      if (!allOk) {
        process.exitCode = 1;
        return 1;
      }
      return 0;
    }

    if (opts.subcmd === "run") {
      await executeRunCommand(opts, agentSpec);
      return 0;
    }
    if (opts.subcmd === "check") {
      await executeCheckCommand(opts, agentSpec);
      return 0;
    }
    if (opts.subcmd === "baseline") {
      executeBaselineCommand(opts);
      return 0;
    }
    if (opts.subcmd === "compare") {
      executeCompareCommand(opts);
      return 0;
    }
    if (opts.subcmd === "checks") {
      executeChecksListCommand(opts);
      return 0;
    }
    if (opts.subcmd === "report") {
      executeReportCommand(opts);
      return 0;
    }
    if (opts.subcmd === "gallery") {
      executeGalleryCommand(opts);
      return 0;
    }
    return 0;
  } catch (err) {
    if (err instanceof CliUsageError) {
      console.error(`[ship-bench] ${err.message}`);
      process.exitCode = 2;
      return 2;
    }
    if (err instanceof CliRuntimeError) {
      console.error(`[ship-bench] ${err.message}`);
      process.exitCode = 1;
      return 1;
    }
    console.error(`[ship-bench] Fatal error: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
    return 1;
  }
}
