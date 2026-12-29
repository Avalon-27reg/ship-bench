// Monthly call-center HTML report renderer. Specification: docs/SPEC-report.md ("Report Page").
import type { ReportData } from "../domain/types.ts";

export function renderReport(data: ReportData): string {
  void data;
  throw new Error("Benchmark task: implement renderReport per README.md");
}
