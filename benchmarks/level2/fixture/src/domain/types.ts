// Call-center monthly report types. Contract: aggregateMonth -> renderReport.
// Field semantics and counting rules: docs/SPEC-report.md.

export type CallStatus = "answered" | "missed" | "busy" | "cancelled";

/** Validated call record. Raw JSON export entries may be malformed - see specification. */
export type Call = {
  id: string;
  operatorId: string;
  phone: string | null;
  startedAt: string;
  durationSec: number;
  status: CallStatus;
  source: string;
  leadCreated: boolean;
  dealAmountCents: number | null;
};

export type Operator = {
  id: string;
  name: string;
  team: string;
  active: boolean;
};

export type SkipReason = "invalid" | "duplicate" | "unknown_operator" | "out_of_month";

export type OperatorStats = {
  id: string;
  name: string;
  calls: number;
  answered: number;
  leads: number;
  talkSec: number;
  revenueCents: number;
};

export type DayStats = {
  /** Local date in UTC+05:30, "YYYY-MM-DD". */
  date: string;
  calls: number;
  answered: number;
};

export type SourceStats = {
  source: string;
  leads: number;
};

export type ReportData = {
  /** "YYYY-MM" */
  month: string;
  totals: {
    calls: number;
    answered: number;
    leads: number;
    talkSec: number;
    revenueCents: number;
    uniqueClients: number;
  };
  operators: OperatorStats[];
  days: DayStats[];
  topSources: SourceStats[];
  skipped: Record<SkipReason, number>;
};
