// Offline report screenshot and DOM geometry probe:
// node tools/shot.cjs <report.html> <report.png>
// Uses pathToFileURL so directories with spaces or '#' load reliably.
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

(async () => {
  const [, , html, png] = process.argv;
  const out = { ok: false };
  let browser;
  try {
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, offline: true });
    const page = await ctx.newPage();
    const targetUrl = pathToFileURL(path.resolve(html)).href;
    await page.goto(targetUrl, { waitUntil: "load", timeout: 15000 });
    await page.waitForTimeout(300);
    Object.assign(
      out,
      await page.evaluate(() => {
        const box = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { w: Math.round(r.width), h: Math.round(r.height) };
        };
        const kpis = [...document.querySelectorAll("[data-kpi]")].map((el) => {
          const r = el.getBoundingClientRect();
          return { w: r.width, h: r.height, fs: parseFloat(getComputedStyle(el).fontSize) };
        });
        const td = document.querySelector('table[data-table="operators"] td');
        return {
          scrollWidth: document.documentElement.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
          chart: box('svg[data-chart="daily"]'),
          table: box('table[data-table="operators"]'),
          kpis: kpis.length,
          kpisVisible: kpis.filter((k) => k.w > 0 && k.h > 0).length,
          kpiMinFont: kpis.length ? Math.min(...kpis.map((k) => k.fs)) : 0,
          cellFont: td ? parseFloat(getComputedStyle(td).fontSize) : 0,
        };
      })
    );
    const h = Math.min(out.scrollHeight || 800, 8000);
    await page.screenshot({ path: png, fullPage: true, clip: { x: 0, y: 0, width: 1280, height: h } });
    out.ok = true;
  } catch (err) {
    out.error = String(err).slice(0, 300);
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
  if (!out.ok) {
    process.exitCode = 1;
  }
  console.log(JSON.stringify(out));
})();
