// Monthly call-center report aggregation. Specification: docs/SPEC-report.md ("Counting Rules").
import type { Operator, ReportData } from "../domain/types.ts";

export function aggregateMonth(rawCalls: unknown[], operators: Operator[], month: string): ReportData {
  void rawCalls;
  void operators;
  void month;
  throw new Error("Benchmark task: implement aggregateMonth per README.md");
}
