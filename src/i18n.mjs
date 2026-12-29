import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PACKAGE_ROOT = path.resolve(__dirname, "..");

export const SUPPORTED_LANGS = new Set(["en", "ru"]);

const uiCache = new Map();

export function validateLang(lang) {
  if (!SUPPORTED_LANGS.has(lang)) {
    return false;
  }
  return true;
}

export function loadUiMessages(lang = "en") {
  const safeLang = SUPPORTED_LANGS.has(lang) ? lang : "en";
  if (!uiCache.has(safeLang)) {
    const filePath = path.join(PACKAGE_ROOT, "locales", safeLang, "ui", "messages.json");
    uiCache.set(safeLang, JSON.parse(fs.readFileSync(filePath, "utf8")));
  }
  return uiCache.get(safeLang);
}

export function formatTemplate(template, vars = {}) {
  return String(template).replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
}

export function formatMetricValue(val, kind, lang = "en", total = null) {
  if (val === null || val === undefined || Number.isNaN(val)) {
    return "-";
  }
  const comma = lang === "ru";
  const dec = (num, digits = 1) => {
    const s = Number(num).toFixed(digits);
    return comma ? s.replace(".", ",") : s;
  };

  if (kind === "time") {
    const rounded = Math.round(val);
    const m = Math.floor(rounded / 60);
    const s = rounded % 60;
    if (lang === "ru") {
      return m > 0 ? `${m} мин ${String(s).padStart(2, "0")} с` : `${s} с`;
    }
    return m > 0 ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`;
  }
  if (kind === "tokens") {
    if (val >= 1e6) {
      return lang === "ru" ? `${dec(val / 1e6, 2)} млн` : `${dec(val / 1e6, 2)}M`;
    }
    return lang === "ru" ? `${Math.round(val / 1000)} тыс.` : `${Math.round(val / 1000)}k`;
  }
  if (kind === "pct") {
    return lang === "ru" ? `${dec(val, 1)} %` : `${dec(val, 1)}%`;
  }
  if (kind === "ratio") {
    return lang === "ru" ? `${dec(val * 100, 1)} %` : `${dec(val * 100, 1)}%`;
  }
  if (kind === "score") {
    return dec(val, 1);
  }
  if (kind === "of") {
    const vStr = Number.isInteger(val) ? String(val) : dec(val, 1);
    if (total !== null && total !== undefined) {
      return lang === "ru" ? `${vStr} из ${total}` : `${vStr} / ${total}`;
    }
    return vStr;
  }
  return Math.round(val).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}
