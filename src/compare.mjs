import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { SHOT_SCRIPT, computePassAtK } from "./evaluate.mjs";
import { PACKAGE_ROOT, formatMetricValue, formatTemplate, loadUiMessages } from "./i18n.mjs";
import { CliRuntimeError } from "./presets.mjs";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function writeFileAtomic(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, content, "utf8");
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore missing tmp file on write failure
    }
    throw err;
  }
}

export function isSafeRunId(rid) {
  return (
    typeof rid === "string" &&
    rid.length > 0 &&
    !rid.startsWith(".") &&
    !rid.includes("..") &&
    /^[A-Za-z0-9._-]+$/.test(rid)
  );
}

let cachedFontCss = null;

function getInlineFontCss() {
  if (cachedFontCss !== null) return cachedFontCss;
  const cyrPath = path.join(PACKAGE_ROOT, "assets", "fonts", "montserrat-cyrillic-wght.woff2");
  const latPath = path.join(PACKAGE_ROOT, "assets", "fonts", "montserrat-latin-wght.woff2");
  const cyrB64 = fs.readFileSync(cyrPath).toString("base64");
  const latB64 = fs.readFileSync(latPath).toString("base64");
  cachedFontCss = [
    `@font-face{font-family:"Montserrat";src:url("data:font/woff2;base64,${cyrB64}") format("woff2");font-weight:100 900;font-style:normal;unicode-range:U+0400-045F}`,
    `@font-face{font-family:"Montserrat";src:url("data:font/woff2;base64,${latB64}") format("woff2");font-weight:100 900;font-style:normal;unicode-range:U+0020-007E,U+00A0-00FF,U+2010-2027,U+20BD,U+2116,U+2190-2193,U+2212}`
  ].join("\n");
  return cachedFontCss;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function median(values) {
  const nums = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
  if (nums.length === 0) return null;
  const mid = Math.floor(nums.length / 2);
  const raw = nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
  return Math.round(raw * 10) / 10;
}

export function summarizeRunList(runs) {
  const totalRuns = runs.length;
  const infraErrors = runs.filter((r) => Boolean(r.infra_error)).length;
  const validList = runs.filter((r) => !r.infra_error);
  const validRuns = validList.length;
  const passedRuns = validList.filter((r) => Boolean(r.passed)).length;
  const timeouts = validList.filter((r) => Boolean(r.timed_out)).length;
  const violations = runs.filter((r) => Array.isArray(r.violations) && r.violations.length > 0).length;

  return {
    total_runs: totalRuns,
    valid_runs: validRuns,
    passed_runs: passedRuns,
    timeouts,
    infra_errors: infraErrors,
    violations,
    "pass@1": computePassAtK(validRuns, passedRuns, 1),
    "pass@3": computePassAtK(validRuns, passedRuns, 3)
  };
}

export function buildSummaryPayload({ runs, currentCheckId = null, baselineCheckId = null, beforeRuns = null }) {
  const totals = summarizeRunList(runs);
  const levels = {};
  for (const lv of [1, 2]) {
    const lvRuns = runs.filter((r) => (r.level || 1) === lv);
    if (lvRuns.length === 0) continue;
    const base = summarizeRunList(lvRuns);
    const validOrAll = lvRuns.filter((r) => !r.infra_error);
    const sample = validOrAll.length > 0 ? validOrAll : lvRuns;
    levels[String(lv)] = {
      ...base,
      median_score: median(sample.map((r) => r.score)),
      median_wall_s: median(sample.map((r) => r.wall_s))
    };
  }

  let before = null;
  if (beforeRuns && beforeRuns.length > 0) {
    const bTotals = summarizeRunList(beforeRuns);
    const bLevels = {};
    for (const lv of [1, 2]) {
      const lvRuns = beforeRuns.filter((r) => (r.level || 1) === lv);
      if (lvRuns.length === 0) continue;
      const base = summarizeRunList(lvRuns);
      const validOrAll = lvRuns.filter((r) => !r.infra_error);
      const sample = validOrAll.length > 0 ? validOrAll : lvRuns;
      bLevels[String(lv)] = {
        ...base,
        median_score: median(sample.map((r) => r.score)),
        median_wall_s: median(sample.map((r) => r.wall_s))
      };
    }
    before = {
      checkId: baselineCheckId,
      totals: bTotals,
      levels: bLevels
    };
  }

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    baselineCheckId,
    currentCheckId,
    ...totals,
    totals,
    levels,
    before
  };
}

export function writeWorkdirSummary(workdir, payload) {
  const summaryPath = path.join(workdir, "summary.json");
  writeFileAtomic(summaryPath, JSON.stringify(payload, null, 2) + "\n");
  return summaryPath;
}

const METRIC_SPECS = [
  { key: "score", kind: "score", better: "up", levels: [1, 2], rel: null },
  { key: "pass_at_1", kind: "ratio", better: "up", levels: [1, 2], rel: null },
  { key: "pass_at_3", kind: "ratio", better: "up", levels: [2], rel: null },
  { key: "hidden_pct", kind: "pct", better: "up", levels: [1, 2], rel: null },
  { key: "visual_pass", kind: "of", better: "up", levels: [2], rel: null },
  { key: "contradictions_found", kind: "of", better: "up", levels: [2], rel: null },
  { key: "timeouts", kind: "count", better: "down", levels: [1, 2], rel: null },
  { key: "infra_errors", kind: "count", better: "down", levels: [1, 2], rel: null },
  { key: "violations", kind: "count", better: "down", levels: [1, 2], rel: null },
  { key: "wall_s", kind: "time", better: "down", levels: [1, 2], rel: 0.05 },
  { key: "num_turns", kind: "int", better: "down", levels: [1, 2], rel: 0.05 },
  { key: "tool_calls", kind: "int", better: "down", levels: [1, 2], rel: 0.05 },
  { key: "tool_errors", kind: "count", better: "down", levels: [1, 2], rel: null },
  { key: "input_tokens", kind: "tokens", better: "down", levels: [1, 2], rel: 0.05 },
  { key: "output_tokens", kind: "tokens", better: "down", levels: [1, 2], rel: 0.05 },
  { key: "decode_tps", kind: "int", better: "up", levels: [1, 2], rel: 0.05 },
  { key: "prefill_tps", kind: "int", better: "up", levels: [1, 2], rel: 0.05 }
];

export function computeCheckStats(checkObj, rowsById, workdir) {
  const out = {};
  const runsDir = path.join(workdir, "runs");
  for (const level of [1, 2]) {
    const every = (checkObj.runs || [])
      .map((id) => rowsById.get(id))
      .filter((r) => r && (r.level || 1) === level);
    if (every.length === 0) continue;

    const summary = summarizeRunList(every);
    const valid = every.filter((r) => !r.infra_error);
    const complete = valid.filter((r) => !r.timed_out);
    const sample = valid.length > 0 ? valid : every;

    const st = {
      runs: every.length,
      valid: valid.length,
      complete: complete.length,
      timeouts: summary.timeouts,
      infra_errors: summary.infra_errors,
      violations: summary.violations,
      pass_at_1: summary["pass@1"],
      pass_at_3: summary["pass@3"]
    };

    for (const key of [
      "score",
      "hidden_pct",
      "visual_pass",
      "contradictions_found",
      "wall_s",
      "num_turns",
      "tool_calls",
      "tool_errors",
      "input_tokens",
      "output_tokens"
    ]) {
      st[key] = median(sample.map((r) => r[key]));
    }
    st.decode_tps = median(sample.map((r) => r.speed?.decode_tps));
    st.prefill_tps = median(sample.map((r) => r.speed?.prefill_tps));
    st.visual_total = sample[0]?.visual_total ?? null;
    st.contradictions_total = sample[0]?.contradictions_total ?? null;
    st.failed_known = sample.every((r) => Array.isArray(r.hidden_failed));
    st.failed = {};
    for (const r of sample) {
      for (const name of r.hidden_failed || []) {
        st.failed[name] = (st.failed[name] || 0) + 1;
      }
    }

    const shots = sample
      .filter((r) => isSafeRunId(r.id) && fs.existsSync(path.join(runsDir, r.id, "report.png")))
      .sort((a, b) => a.score - b.score || a.id.localeCompare(b.id));
    st.showcase = shots.length > 0 ? shots[Math.floor(shots.length / 2)].id : null;
    st.shots = shots.map((r) => [r.id, r.score]);
    out[level] = st;
  }
  return out;
}

function compareMetricDelta(beforeVal, afterVal, better, rel, kind, lang) {
  if (beforeVal === null || beforeVal === undefined || afterVal === null || afterVal === undefined) {
    return { cls: "same", text: "" };
  }
  const diff = afterVal - beforeVal;
  if (rel !== null) {
    const share = beforeVal !== 0 ? diff / beforeVal : diff === 0 ? 0 : 1;
    if (Math.abs(share) < rel) {
      return { cls: "same", text: "~" };
    }
    const pct = Math.round(share * 100);
    const sign = pct > 0 ? "+" : "";
    return {
      cls: (diff > 0 ? better === "up" : better === "down") ? "better" : "worse",
      text: lang === "ru" ? `${sign}${pct} %` : `${sign}${pct}%`
    };
  }
  if (diff === 0) {
    return { cls: "same", text: "=" };
  }
  const scaledDiff = kind === "ratio" ? diff * 100 : diff;
  const sign = scaledDiff > 0 ? "+" : "";
  let text;
  if (Number.isInteger(scaledDiff) && kind !== "score" && kind !== "pct" && kind !== "ratio") {
    text = `${sign}${scaledDiff}`;
  } else {
    const fixed = scaledDiff.toFixed(1).replace(/\.0$/, "");
    text = `${sign}${lang === "ru" ? fixed.replace(".", ",") : fixed}${kind === "ratio" ? "%" : ""}`;
  }
  const isGood = better === "up" ? diff > 0 : diff < 0;
  return { cls: isGood ? "better" : "worse", text };
}

function buildVerdictLines(sb, sa, ui, lang) {
  const lines = [];
  const levels = Object.keys(sa).map(Number).sort((a, b) => a - b);
  for (const level of levels) {
    const aSt = sa[level];
    const head = formatTemplate(ui.verdictLevelHead, {
      level,
      valid: aSt.valid,
      total: aSt.runs
    });
    if (!sb || !sb[level]) {
      lines.push(
        `${head}: ${ui.metrics.score.toLowerCase()} ${formatMetricValue(aSt.score, "score", lang)}, ` +
          `${ui.metrics.wall_s.toLowerCase()} ${formatMetricValue(aSt.wall_s, "time", lang)}.`
      );
      continue;
    }
    const bSt = sb[level];
    const parts = [];
    for (const spec of METRIC_SPECS) {
      if (!["score", "wall_s", "input_tokens"].includes(spec.key)) continue;
      const { cls } = compareMetricDelta(bSt[spec.key], aSt[spec.key], spec.better, spec.rel, spec.kind, lang);
      const word = cls === "better" ? ui.betterWord : cls === "worse" ? ui.worseWord : ui.sameWord;
      parts.push(
        `${ui.metrics[spec.key].toLowerCase()} ${formatMetricValue(bSt[spec.key], spec.kind, lang)} -> ${formatMetricValue(aSt[spec.key], spec.kind, lang)} (${word})`
      );
    }
    lines.push(`${head}: ${parts.join("; ")}.`);
  }

  const mainLv = sa[2] ? 2 : 1;
  if (sb && sb[mainLv] && sa[mainLv]) {
    const qDiff = (sa[mainLv].score || 0) - (sb[mainLv].score || 0);
    const tRatio = sb[mainLv].wall_s ? (sa[mainLv].wall_s || 0) / sb[mainLv].wall_s - 1 : 0;
    const quality = qDiff >= 2 ? ui.qualityUp : qDiff <= -2 ? ui.qualityDown : ui.qualitySame;
    const pace = tRatio <= -0.1 ? ui.paceFaster : tRatio >= 0.1 ? ui.paceSlower : ui.paceSame;
    lines.push(formatTemplate(ui.verdictOverall, { level: mainLv, quality, pace }));
  }
  return lines;
}

export function buildCompareArtifacts({ workdir, checksData, rows, beforeId, afterId, lang = "en" }) {
  const ui = loadUiMessages(lang);
  const rowsById = new Map(rows.map((r) => [r.id, r]));
  const afterCheck = checksData.checks.find((c) => c.id === afterId);
  if (!afterCheck) {
    throw new Error(`Check not found: ${afterId}`);
  }
  const beforeCheck = beforeId ? checksData.checks.find((c) => c.id === beforeId) : null;
  if (beforeId && !beforeCheck) {
    throw new Error(`Baseline check not found: ${beforeId}`);
  }

  const sa = computeCheckStats(afterCheck, rowsById, workdir);
  const sb = beforeCheck ? computeCheckStats(beforeCheck, rowsById, workdir) : null;
  const verdictLines = buildVerdictLines(sb, sa, ui, lang);

  // Write machine-readable summary.json
  const afterRuns = (afterCheck.runs || []).map((id) => rowsById.get(id)).filter(Boolean);
  const beforeRuns = beforeCheck ? (beforeCheck.runs || []).map((id) => rowsById.get(id)).filter(Boolean) : null;
  const summaryPayload = buildSummaryPayload({
    runs: afterRuns,
    currentCheckId: afterCheck.id,
    baselineCheckId: beforeCheck ? beforeCheck.id : checksData.baseline || afterCheck.id,
    beforeRuns
  });
  writeWorkdirSummary(workdir, summaryPayload);

  const e = escapeHtml;
  const imgRel = (rid) => `runs/${rid}/report.png`;
  const pageRel = (rid) => `runs/${rid}/report.html`;
  const describeWho = (chk) => {
    const m = chk.model || {};
    const mName = m.served || m.id || chk.label || "agent";
    const ctxPart = m.max_model_len ? ` | ${ui.contextWord} ${e(m.max_model_len)}` : "";
    return `${e(String(chk.date || "").slice(0, 16).replace("T", " "))} | ${ui.modelWord} ${e(mName)}${ctxPart}`;
  };

  const cols = beforeCheck ? [ui.beforeLabel, ui.afterLabel, ui.deltaLabel] : [ui.valueLabel];
  const allLevels = [...new Set([...Object.keys(sa), ...Object.keys(sb || {})])].map(Number).sort((a, b) => a - b);
  const sections = [];

  for (const level of allLevels) {
    const aSt = sa[level] || {};
    const bSt = (sb && sb[level]) || {};
    const trs = [];
    for (const spec of METRIC_SPECS) {
      if (!spec.levels.includes(level)) continue;
      const total =
        spec.kind === "of"
          ? aSt[spec.key.replace("_found", "_total").replace("_pass", "_total")] ??
            bSt[spec.key.replace("_found", "_total").replace("_pass", "_total")]
          : null;
      const av = formatMetricValue(aSt[spec.key], spec.kind, lang, total);
      const label = ui.metrics[spec.key] || spec.key;
      if (beforeCheck) {
        const bv = formatMetricValue(bSt[spec.key], spec.kind, lang, total);
        const { cls, text } = compareMetricDelta(bSt[spec.key], aSt[spec.key], spec.better, spec.rel, spec.kind, lang);
        trs.push(`<tr><td>${e(label)}</td><td>${e(bv)}</td><td>${e(av)}</td><td class="${cls}">${e(text)}</td></tr>`);
      } else {
        trs.push(`<tr><td>${e(label)}</td><td>${e(av)}</td></tr>`);
      }
    }

    const ths = [ui.metricHeader, ...cols].map((c) => `<th>${e(c)}</th>`).join("");
    const medNote = beforeCheck
      ? formatTemplate(ui.mediansNoteBeforeAfter, {
          bc: bSt.valid ?? 0,
          br: bSt.runs ?? 0,
          ac: aSt.valid ?? 0,
          ar: aSt.runs ?? 0
        })
      : formatTemplate(ui.mediansNoteSingle, { ac: aSt.valid ?? 0, ar: aSt.runs ?? 0 });

    const parts = [
      `<section><h2>${e(ui.levelHeading)} ${level}</h2><p class="muted">${e(medNote)}</p>` +
        `<table><thead><tr>${ths}</tr></thead><tbody>${trs.join("")}</tbody></table>`
    ];

    const fa = aSt.failed || {};
    const fb = bSt.failed || {};
    const known = Boolean(aSt.failed_known) && (beforeCheck ? Boolean(bSt.failed_known) : true);
    const groups = beforeCheck
      ? [
          [ui.regressedHeading, "worse", Object.keys(fa).filter((n) => !(n in fb)), fa, aSt.valid || aSt.runs || 0],
          [ui.fixedHeading, "better", Object.keys(fb).filter((n) => !(n in fa)), fb, bSt.valid || bSt.runs || 0],
          [ui.stillFailingHeading, "same", Object.keys(fa).filter((n) => n in fb), fa, aSt.valid || aSt.runs || 0]
        ]
      : [[ui.failingSingleHeading, "worse", Object.keys(fa), fa, aSt.valid || aSt.runs || 0]];

    if (!known) {
      parts.push(`<p class="muted">${e(ui.missingFailedNames)}</p>`);
    } else {
      const groupHtml = [];
      for (const [gTitle, cls, names, srcMap, tot] of groups) {
        if (names.length > 0) {
          const lis = names
            .sort()
            .map((n) => `<li>${e(n)} <span class="muted">(${srcMap[n]} ${e(ui.ofWord)} ${tot})</span></li>`)
            .join("");
          groupHtml.push(`<h3 class="${cls}">${e(gTitle)}</h3><ul>${lis}</ul>`);
        }
      }
      parts.push(groupHtml.join("") || `<p class="better">${e(ui.allHiddenGreen)}</p>`);
    }

    if (aSt.showcase || bSt.showcase) {
      const figs = [];
      const sides = beforeCheck
        ? [
            [ui.beforeLabel, bSt],
            [ui.afterLabel, aSt]
          ]
        : [[ui.afterLabel, aSt]];
      for (const [sideTitle, st] of sides) {
        const rid = st.showcase;
        if (!rid) {
          figs.push(`<figure><figcaption><b>${e(sideTitle)}</b>: ${e(ui.noScreenshot)}</figcaption></figure>`);
          continue;
        }
        const thumbs = (st.shots || [])
          .map(
            ([r, s]) =>
              `<a href="${e(pageRel(r))}" title="${e(r)}"><img class="thumb" src="${e(imgRel(r))}"><span>${e(
                formatMetricValue(s, "score", lang)
              )}</span></a>`
          )
          .join("");
        const rowScore = rowsById.get(rid)?.score ?? null;
        figs.push(
          `<figure><figcaption><b>${e(sideTitle)}</b> | ${e(ui.medianRunScore)} ${e(
            formatMetricValue(rowScore, "score", lang)
          )} | <a href="${e(pageRel(rid))}">${e(ui.openReport)}</a></figcaption>` +
            `<a href="${e(pageRel(rid))}"><img src="${e(imgRel(rid))}"></a><div class="thumbs">${thumbs}</div></figure>`
        );
      }
      parts.push(`<h3>${e(ui.reportPreviewHeading)}</h3><div class="shots">${figs.join("")}</div>`);
    }

    sections.push(`${parts.join("")}</section>`);
  }

  const docTitle = beforeCheck ? ui.compareTitleDiff : ui.compareTitleBase;
  const hdrHtml = beforeCheck
    ? `<p><b>${e(ui.beforeLabel)}:</b> ${e(beforeCheck.id)} | ${describeWho(beforeCheck)}<br>` +
      `<b>${e(ui.afterLabel)}:</b> ${e(afterCheck.id)} | ${describeWho(afterCheck)}</p>`
    : `<p><b>${e(ui.checkLabel)}:</b> ${e(afterCheck.id)} | ${describeWho(afterCheck)}. ${e(ui.baselineNote)}</p>`;

  const fontCss = getInlineFontCss();
  const htmlDoc = `<!DOCTYPE html>
<html lang="${e(ui.htmlLang)}"><head><meta charset="utf-8"><title>${e(docTitle)}</title>
<style>
${fontCss}
body{margin:0;background:#f5f6f8;color:#1d2433;font:15px/1.45 "Montserrat",-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
main{max-width:1200px;margin:0 auto;padding:28px 24px 40px}
h1{font-size:26px;margin:0 0 8px} h2{font-size:20px;margin:0 0 4px} h3{font-size:16px;margin:18px 0 6px}
.verdict{background:#fff;border:1px solid #dfe3ea;border-radius:8px;padding:14px 18px;margin:16px 0 20px}
.verdict p{margin:4px 0}
section{background:#fff;border:1px solid #dfe3ea;border-radius:8px;padding:18px 20px;margin-bottom:20px}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th,td{padding:7px 10px;border-bottom:1px solid #eceff3;text-align:right}
th:first-child,td:first-child{text-align:left} th{color:#5d6678;font-size:13px}
.better{color:#1f7a3a} .worse{color:#b42318} .same{color:#6b7280}
td.better,td.worse{font-weight:600}
.muted{color:#6b7280;font-size:13px}
ul{margin:4px 0 0;padding-left:20px}
.shots{display:grid;grid-template-columns:1fr 1fr;gap:16px}
figure{margin:0} figcaption{margin-bottom:6px}
figure img{width:100%;border:1px solid #dfe3ea;border-radius:4px}
.thumbs{display:flex;gap:8px;margin-top:8px} .thumbs a{text-align:center;font-size:12px;color:#5d6678;text-decoration:none}
.thumbs img.thumb{width:90px;display:block}
</style></head><body><main>
<h1>${e(docTitle)}</h1>${hdrHtml}
<div class="verdict">${verdictLines.map((l) => `<p>${e(l)}</p>`).join("")}</div>
${sections.join("")}
<p class="muted">${e(ui.footerNote)}</p>
</main></body></html>
`;

  const compareHtmlPath = path.join(workdir, "compare.html");
  const comparePngPath = path.join(workdir, "compare.png");
  const tmpPngPath = path.join(workdir, `compare.${process.pid}.${Date.now()}.tmp.png`);
  writeFileAtomic(compareHtmlPath, htmlDoc);

  const shotRes = spawnSync(process.execPath, [SHOT_SCRIPT, path.resolve(compareHtmlPath), path.resolve(tmpPngPath)], {
    cwd: workdir,
    encoding: "utf8",
    timeout: 120_000,
    env: process.env
  });

  let parsedShot = null;
  const lastShotLine = (shotRes.stdout || "").trim().split(/\r?\n/).pop() || "";
  if (lastShotLine) {
    try {
      parsedShot = JSON.parse(lastShotLine);
    } catch {
      parsedShot = null;
    }
  }

  let validPng = false;
  const tmpExists = fs.existsSync(tmpPngPath);
  if (tmpExists) {
    try {
      const pngBuf = fs.readFileSync(tmpPngPath);
      validPng = pngBuf.length >= 8 && pngBuf.subarray(0, 8).equals(PNG_SIGNATURE);
    } catch {
      validPng = false;
    }
  }

  const cleanupFailedPng = () => {
    try {
      fs.unlinkSync(tmpPngPath);
    } catch {
      // ignore missing tmp screenshot
    }
    try {
      fs.unlinkSync(comparePngPath);
    } catch {
      // ignore missing stale compare.png
    }
  };

  if (shotRes.error || shotRes.status !== 0 || parsedShot?.ok !== true || !validPng) {
    const reason =
      parsedShot?.error ||
      (shotRes.error ? shotRes.error.message : "") ||
      (shotRes.stderr || "").trim() ||
      (shotRes.stdout || "").trim() ||
      (tmpExists && !validPng ? "invalid PNG signature" : "") ||
      `shot.cjs exited with code ${shotRes.status}`;
    cleanupFailedPng();
    throw new CliRuntimeError(
      `Failed to render scorecard PNG (${comparePngPath}): ${String(reason).slice(0, 300)}`
    );
  }

  try {
    fs.renameSync(tmpPngPath, comparePngPath);
  } catch (renameErr) {
    cleanupFailedPng();
    throw new CliRuntimeError(
      `Failed to finalize scorecard PNG (${comparePngPath}): ${renameErr instanceof Error ? renameErr.message : String(renameErr)}`
    );
  }

  return {
    verdictText: verdictLines.join("\n"),
    compareHtmlPath,
    comparePngPath
  };
}

export function buildGalleryFile({ workdir, rows, level = 2, lang = "en" }) {
  const ui = loadUiMessages(lang);
  const runsDir = path.join(workdir, "runs");
  const matching = rows.filter(
    (r) => (r.level || 1) === level && isSafeRunId(r.id) && fs.existsSync(path.join(runsDir, r.id, "report.png"))
  );
  if (matching.length === 0) {
    return null;
  }

  const e = escapeHtml;
  const labels = [...new Set(matching.map((r) => r.label))];
  const blocks = [];

  for (const lb of labels) {
    const cards = matching
      .filter((r) => r.label === lb)
      .map((r) => {
        const failedVis = Object.entries(r.visual_checks || {})
          .filter(([, v]) => !v)
          .map(([k]) => k);
        const failHtml =
          failedVis.length > 0 ? `<br><span class="bad">failed: ${e(failedVis.join(", "))}</span>` : "";
        return (
          `<figure><figcaption><b>${e(r.id)}</b><br>` +
          `score ${e(r.score)} | hidden ${e(r.hidden_pass)}/${e(r.hidden_total)} | ` +
          `visual ${e(r.visual_pass ?? 0)}/${e(r.visual_total ?? 0)} | ` +
          `contradictions ${e(r.contradictions_found ?? 0)}/${e(r.contradictions_total ?? 0)} | ` +
          `${e(Math.round((Number(r.wall_s) || 0) / 60))}m${failHtml}</figcaption>` +
          `<a href="runs/${e(r.id)}/report.html"><img src="runs/${e(r.id)}/report.png" loading="lazy"></a></figure>`
        );
      });
    blocks.push(`<h2>${e(lb)}</h2><div class="row">${cards.join("")}</div>`);
  }

  const galleryPath = path.join(workdir, "gallery.html");
  const fontCss = getInlineFontCss();
  writeFileAtomic(
    galleryPath,
    `<!DOCTYPE html><html lang="${e(ui.htmlLang)}"><head><meta charset="utf-8"><title>${e(ui.galleryTitle)}</title>` +
      `<style>${fontCss}body{font:14px/1.4 "Montserrat",system-ui,sans-serif;margin:24px;background:#f4f5f7;color:#1d2433}` +
      `.row{display:flex;gap:16px;overflow-x:auto;align-items:flex-start;padding-bottom:12px}` +
      `figure{margin:0;flex:0 0 520px;background:#fff;border:1px solid #dde1e8;border-radius:8px;padding:10px}` +
      `figcaption{margin-bottom:8px}img{width:100%;border:1px solid #e3e6ec}.bad{color:#a12a2a}</style></head><body>` +
      `<h1>${e(ui.galleryTitle)}</h1><p>${e(ui.gallerySubtitle)}</p>${blocks.join("")}</body></html>\n`
  );
  return galleryPath;
}

export function formatTabularReport(rows, { label = null, level = null } = {}, lang = "en") {
  let filtered = rows;
  if (label) filtered = filtered.filter((r) => r.label === label);
  if (level) filtered = filtered.filter((r) => (r.level || 1) === level);
  if (filtered.length === 0) return null;

  const lines = [];
  const levels = [...new Set(filtered.map((r) => r.level || 1))].sort((a, b) => a - b);
  for (const lv of levels) {
    const lrows = filtered.filter((r) => (r.level || 1) === lv);
    lines.push(`\n=== ${lang === "ru" ? "Уровень" : "Level"} ${lv} ===`);
    const cols = ["label", "runs", "pass@1", "pass@3", "score", "hidden%", "timeouts", "infra_err", "wall_s", "turns", "violations"];
    const table = [];
    const labels = [...new Set(lrows.map((r) => r.label))];
    for (const lb of labels) {
      const every = lrows.filter((r) => r.label === lb);
      const sum = summarizeRunList(every);
      const valid = every.filter((r) => !r.infra_error);
      const sample = valid.length > 0 ? valid : every;
      table.push([
        lb,
        every.length,
        sum["pass@1"] ?? "-",
        sum["pass@3"] ?? "-",
        median(sample.map((r) => r.score)) ?? "-",
        median(sample.map((r) => r.hidden_pct)) ?? "-",
        sum.timeouts,
        sum.infra_errors,
        median(sample.map((r) => r.wall_s)) ?? "-",
        median(sample.map((r) => r.num_turns)) ?? "-",
        sum.violations
      ]);
    }
    const widths = cols.map((c, idx) => Math.max(c.length, ...table.map((row) => String(row[idx]).length)));
    lines.push(cols.map((c, idx) => c.padEnd(widths[idx])).join(" | "));
    lines.push(widths.map((w) => "-".repeat(w)).join("-+-"));
    for (const row of table) {
      lines.push(row.map((v, idx) => String(v).padEnd(widths[idx])).join(" | "));
    }
  }
  return lines.join("\n");
}
