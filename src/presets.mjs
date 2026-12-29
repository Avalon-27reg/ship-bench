import fs from "node:fs";
import path from "node:path";

export class CliUsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "CliUsageError";
    this.exitCode = 2;
  }
}

export class CliRuntimeError extends Error {
  constructor(message) {
    super(message);
    this.name = "CliRuntimeError";
    this.exitCode = 1;
  }
}

export const CLAUDE_ALLOWED_TOOLS =
  "Read,Edit,Write,Glob,Grep,Bash(npm test),Bash(npm run *),Bash(git status),Bash(git diff *),Bash(node *)";

export function parseCommandArgs(rawCmd) {
  if (typeof rawCmd !== "string" || !rawCmd.trim()) {
    throw new CliUsageError("--agent-cmd requires a non-empty command string");
  }
  const args = [];
  let cur = "";
  let inToken = false;
  let quote = null;

  for (let i = 0; i < rawCmd.length; i += 1) {
    const ch = rawCmd[i];
    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        cur += ch;
      }
      continue;
    }
    if (quote === '"') {
      if (ch === '"') {
        quote = null;
      } else if (ch === "\\" && i + 1 < rawCmd.length && (rawCmd[i + 1] === '"' || rawCmd[i + 1] === "\\")) {
        i += 1;
        cur += rawCmd[i];
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      inToken = true;
      continue;
    }
    if (ch === "\\" && i + 1 < rawCmd.length) {
      i += 1;
      cur += rawCmd[i];
      inToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (inToken) {
        args.push(cur);
        cur = "";
        inToken = false;
      }
      continue;
    }
    cur += ch;
    inToken = true;
  }

  if (quote !== null) {
    throw new CliUsageError(`Unclosed quote (${quote}) in --agent-cmd`);
  }
  if (inToken) {
    args.push(cur);
  }
  if (args.length === 0) {
    throw new CliUsageError("--agent-cmd requires an executable name");
  }
  return args;
}

function isExecutableFile(filePath) {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile()) return false;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveExecutable(binName, envPath = process.env.PATH || "") {
  if (!binName) return null;
  if (binName.includes("/") || binName.includes(path.sep)) {
    const resolved = path.resolve(binName);
    return isExecutableFile(resolved) ? resolved : null;
  }
  for (const dir of envPath.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, binName);
    if (isExecutableFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function resolveAgentSpec({ preset, agentCmd, env = process.env }) {
  if (preset && agentCmd) {
    throw new CliUsageError("Cannot combine --preset and --agent-cmd (--cmd)");
  }

  if (agentCmd) {
    const tokens = parseCommandArgs(agentCmd);
    const resolvedBin = resolveExecutable(tokens[0], env.PATH || "");
    if (!resolvedBin) {
      throw new CliUsageError(`Agent executable not found or not executable: ${tokens[0]}`);
    }
    return {
      kind: "custom",
      displayName: path.basename(tokens[0]),
      bin: resolvedBin,
      argsTemplate: tokens.slice(1)
    };
  }

  const chosenPreset = preset || "claude";
  if (chosenPreset !== "claude") {
    throw new CliUsageError(`Unsupported --preset "${chosenPreset}". Supported in v1.0.0: claude (or use --agent-cmd "<cli args>").`);
  }

  const resolvedClaude = resolveExecutable("claude", env.PATH || "");
  if (!resolvedClaude) {
    throw new CliUsageError('Executable "claude" was not found in PATH for --preset claude. Pass --agent-cmd "<cli args>" or add claude to PATH.');
  }

  return {
    kind: "claude",
    displayName: "claude",
    bin: resolvedClaude,
    argsTemplate: [
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      "--permission-mode",
      "acceptEdits",
      "--allowedTools",
      CLAUDE_ALLOWED_TOOLS
    ]
  };
}

export function instantiateAgentArgs(spec, { taskFilePath, promptText }) {
  let usedPlaceholder = false;
  const args = spec.argsTemplate.map((token) => {
    let next = token;
    if (next.includes("{task_file}")) {
      usedPlaceholder = true;
      next = next.replaceAll("{task_file}", taskFilePath);
    }
    if (next.includes("{prompt}")) {
      usedPlaceholder = true;
      next = next.replaceAll("{prompt}", promptText);
    }
    return next;
  });
  return {
    bin: spec.bin,
    args,
    feedPromptToStdin: !usedPlaceholder
  };
}

const API_TRANSPORT_ERROR_RE =
  /\b(?:API Error:\s*\d+|API Error\b|502 Bad Gateway|503 Service Unavailable|504 Gateway Timeout|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|Connection error)\b/i;

function findCheatHits(text, cheatMarkers) {
  if (!text) return [];
  const low = text.toLowerCase();
  const hits = [];
  for (const marker of cheatMarkers) {
    if (!marker) continue;
    if (low.includes(marker.toLowerCase())) {
      hits.push(marker);
    }
  }
  return hits;
}

export function analyzeAgentLogs({
  rawStdout = "",
  rawStderr = "",
  cheatMarkers = [],
  exitCode = null,
  timedOut = false
}) {
  const tools = {};
  let toolErrors = 0;
  let compactions = 0;
  const benchAccess = new Set();
  let resultEv = null;
  let parsedJsonEvents = 0;

  for (const line of rawStdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    let ev;
    try {
      ev = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!ev || typeof ev !== "object") continue;
    parsedJsonEvents += 1;

    if (ev.type === "system" && ev.subtype === "compact_boundary") {
      compactions += 1;
    }
    const content = ev.message?.content;
    if (ev.type === "assistant" && Array.isArray(content)) {
      for (const block of content) {
        if (block && block.type === "tool_use") {
          const tName = String(block.name || "unknown");
          tools[tName] = (tools[tName] || 0) + 1;
          const blob = JSON.stringify(block.input ?? {});
          for (const hit of findCheatHits(blob, cheatMarkers)) {
            benchAccess.add(hit);
          }
        }
      }
    }
    if (ev.type === "user" && Array.isArray(content)) {
      for (const block of content) {
        if (block && block.type === "tool_result" && block.is_error) {
          toolErrors += 1;
        }
      }
    }
    if (ev.type === "result") {
      resultEv = ev;
    }
  }

  for (const hit of findCheatHits(rawStdout, cheatMarkers)) {
    benchAccess.add(hit);
  }
  for (const hit of findCheatHits(rawStderr, cheatMarkers)) {
    benchAccess.add(hit);
  }

  const usage = resultEv?.usage || {};
  const resultText = typeof resultEv?.result === "string" ? resultEv.result : "";
  const canHaveTransportError =
    resultEv?.is_error === true ||
    (!timedOut && exitCode !== 0 && exitCode !== null && resultEv?.is_error !== false);

  let apiError = null;
  if (canHaveTransportError) {
    if (resultEv?.is_error && /^API Error/i.test(resultText)) {
      apiError = resultText.slice(0, 200);
    } else {
      const m = API_TRANSPORT_ERROR_RE.exec(rawStderr) || API_TRANSPORT_ERROR_RE.exec(rawStdout);
      if (m) {
        apiError = m[0].slice(0, 200);
      }
    }
  }

  const permissionDenials = Array.isArray(resultEv?.permission_denials)
    ? resultEv.permission_denials.length
    : 0;

  return {
    finished: Boolean(resultEv),
    stream_json: parsedJsonEvents > 0,
    api_error: apiError,
    result_subtype: resultEv?.subtype ?? null,
    is_error: resultEv?.is_error ?? null,
    num_turns: typeof resultEv?.num_turns === "number" ? resultEv.num_turns : null,
    duration_s: resultEv && typeof resultEv.duration_ms === "number" ? Math.round(resultEv.duration_ms / 100) / 10 : null,
    api_s: resultEv && typeof resultEv.duration_api_ms === "number" ? Math.round(resultEv.duration_api_ms / 100) / 10 : null,
    input_tokens: typeof usage.input_tokens === "number" ? usage.input_tokens : null,
    cache_read_tokens: typeof usage.cache_read_input_tokens === "number" ? usage.cache_read_input_tokens : null,
    output_tokens: typeof usage.output_tokens === "number" ? usage.output_tokens : null,
    tool_calls: Object.values(tools).reduce((a, b) => a + b, 0),
    tools,
    tool_errors: toolErrors,
    permission_denials: permissionDenials,
    compactions,
    bench_access: [...benchAccess]
  };
}
