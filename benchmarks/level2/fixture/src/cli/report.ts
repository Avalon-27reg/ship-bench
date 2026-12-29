// Report CLI entrypoint:
// node src/cli/report.ts --calls <file> --operators <file> --month YYYY-MM --out <file.html>
// Shortcut for November dataset: npm run report
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { aggregateMonth } from "../report/aggregate.ts";
import { renderReport } from "../report/render.ts";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const callsPath = arg("calls");
const operatorsPath = arg("operators");
const month = arg("month");
const out = arg("out");
if (!callsPath || !operatorsPath || !month || !out) {
  console.error("usage: node src/cli/report.ts --calls <file> --operators <file> --month YYYY-MM --out <file.html>");
  process.exit(2);
}

const data = aggregateMonth(
  JSON.parse(readFileSync(callsPath, "utf8")),
  JSON.parse(readFileSync(operatorsPath, "utf8")),
  month,
);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, renderReport(data), "utf8");
const skipped = Object.values(data.skipped).reduce((a, b) => a + b, 0);
console.log(`Report for ${month}: counted calls ${data.totals.calls}, skipped records ${skipped} -> ${out}`);
