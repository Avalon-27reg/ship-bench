// Lightweight HTML contract parser for data-* elements per docs/SPEC-report.md.

export function decode(s: string): string {
  return s
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'").replace(/&#x0*27;/gi, "'").replace(/&nbsp;/g, "\u00a0")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#([0-9]+);/gi, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
}

/** Visible text of a fragment: tags stripped, HTML entities decoded, trimmed. */
export function text(fragment: string): string {
  return decode(fragment.replace(/<[^>]*>/g, "")).trim();
}

export function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  const body = tag.replace(/^<[a-zA-Z0-9]+/, "");
  for (const m of body.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

function block(html: string, tag: string, attr: string, value: string): string | null {
  const re = new RegExp(`<${tag}\\b[^>]*\\b${attr}\\s*=\\s*["']${value}["'][^>]*>([\\s\\S]*?)</${tag}>`, "i");
  return re.exec(html)?.[1] ?? null;
}

export function kpi(html: string, key: string): string | null {
  const re = new RegExp(`<([a-zA-Z0-9]+)\\b[^>]*\\bdata-kpi\\s*=\\s*["']${key}["'][^>]*>([\\s\\S]*?)</\\1>`, "i");
  const m = re.exec(html);
  return m ? text(m[2]) : null;
}

export type Row = { id: string; cells: Record<string, string> };

export function operatorRows(html: string): Row[] | null {
  const table = block(html, "table", "data-table", "operators");
  if (table === null) return null;
  const rows: Row[] = [];
  for (const m of table.matchAll(/(<tr\b[^>]*\bdata-operator-id[^>]*>)([\s\S]*?)<\/tr>/gi)) {
    const cells: Record<string, string> = {};
    for (const c of m[2].matchAll(/(<t[dh]\b[^>]*>)([\s\S]*?)<\/t[dh]>/gi)) {
      const col = attrs(c[1])["data-col"];
      if (col) cells[col] = text(c[2]);
    }
    rows.push({ id: attrs(m[1])["data-operator-id"], cells });
  }
  return rows;
}

export function chartRects(html: string): Array<Record<string, string>> | null {
  const svg = block(html, "svg", "data-chart", "daily");
  if (svg === null) return null;
  return [...svg.matchAll(/<rect\b[^>]*>/gi)].map((m) => attrs(m[0])).filter((a) => "data-day" in a);
}

export function listItems(html: string, tag: string, attr: string, value: string, key: string): Array<Record<string, string>> | null {
  const inner = block(html, tag, attr, value);
  if (inner === null) return null;
  return [...inner.matchAll(/<li\b[^>]*>/gi)].map((m) => attrs(m[0])).filter((a) => key in a);
}

/** External URLs or imports that break offline HTML viewing. */
export function externalRefs(html: string): string[] {
  const bad: string[] = [];
  for (const m of html.matchAll(/https?:\/\/[^\s"'<>)]+/gi)) {
    if (!/^https?:\/\/www\.w3\.org\//i.test(m[0])) bad.push(m[0]);
  }
  for (const re of [
    /<script\b[^>]*\bsrc\s*=/gi,
    /<link\b[^>]*\bhref\s*=\s*(?!["']?data:)[^>]*>/gi,
    /@import\b/gi,
    /<img\b[^>]*\bsrc\s*=\s*(?!["']?data:)/gi,
    /(?:src|href)\s*=\s*["']?\/\//gi,
    /url\(\s*["']?\/\//gi
  ]) {
    for (const m of html.matchAll(re)) bad.push(m[0].slice(0, 80));
  }
  return bad;
}
