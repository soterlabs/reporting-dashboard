// Presentation helpers for the Sky Core section. Client-safe: types only are
// imported from the server validator so statement components can render the
import type {
  SkyCoreKind,
  SkyCoreMetric,
  SkyCoreReport,
} from "./sky-core-api.ts";
import { statementDisplayLabel } from "./statement-labels.ts";
import { nonemptyStatementRows } from "./statement-row-visibility.ts";
import type { Evidence } from "./number-confidence.ts";
import type { Metric } from "./financial.ts";
import type { Month, StatementLine } from "./prime-reports.ts";

export type SkyCoreView = "income" | "balance-sheet" | "cash-flow";

// Sky Core has its own view whitelist: no margins, positions or
// reconciliation, and no prime parameter anywhere in the section.
export function skyCoreReportView(view: unknown): SkyCoreView {
  return view === "balance-sheet" || view === "cash-flow" ? view : "income";
}

export function skyCoreKind(view: SkyCoreView): SkyCoreKind {
  return view === "balance-sheet" ? "balance" : view === "cash-flow" ? "cash_flow" : "income";
}

export function skyCoreReportHref(view?: unknown) {
  return `/sky-core?view=${skyCoreReportView(view)}`;
}

// Sky Core periods keep the report's own calendar. A workbook month with TBD
// cells is closed, not month-to-date, so partial months render without the
// MTD note and the missing cells carry the signal; pre-inception and
// unpublished months show no data of their own.
export function skyCoreMonths(
  report: SkyCoreReport | null | undefined,
  fallback: Month[],
): Month[] {
  if (!report) return fallback;
  return fallback.map((month, index) => {
    const period = report.periods[index];
    return period && period.key === month.key
      ? {
          ...month,
          state:
            period.state === "future" ||
            period.state === "not_applicable"
              ? "future"
              : "complete",
          cutoff: period.month_end,
        }
      : month;
  });
}

const statementRowKind = (kind: SkyCoreReport["statement_rows"][number]["kind"]) =>
  kind === "section" || kind === "subtotal" || kind === "total"
    ? kind
    : undefined;

// The shared row-visibility filter reads the prime contract's Metric shape
// (source_paths, four statuses). Sky Core's own metric keeps source_refs,
// non-USD units and not_applicable; adapt only for the filter, never for
// display.
function sharedMetric(m: SkyCoreMetric | undefined): Metric {
  return {
    value: m?.value ?? null,
    known_value: m?.known_value ?? null,
    status:
      m?.status === "not_applicable" || !m ? "unavailable" : m.status,
    applicability: m?.status === "not_applicable" ? ("not_applicable" as const) : undefined,
    unit: "USD",
    recognition: m?.recognition ?? "",
    basis: m?.basis ?? "",
    reason: m?.reason ?? null,
    source_paths: m?.source_refs ?? [],
  };
}

function sharedAmounts(line: SkyCoreReport["lines"][number] | undefined) {
  if (!line) return undefined;
  return {
    values: Object.fromEntries(
      Object.entries(line.values).map(([k, m]) => [k, sharedMetric(m)]),
    ),
    total: sharedMetric(line.total),
  };
}


// The API layout is the render order, the same statement_rows path the entity
// statements use: every layout row resolves to its own Sky Core line. The
// control-region section belongs to the dedicated Check 1 block instead.
export function skyCoreStatementLines(report: SkyCoreReport): StatementLine[] {
  const rows: StatementLine[] = report.statement_rows
    .filter(
      (row) => report.lines.find((line) => line.id === row.id)?.region !== "control",
    )
    .map((row) => ({
      id: row.id,
      label: statementDisplayLabel(row.id, row.label),
      parent: row.parent || undefined,
      level: row.depth,
      kind: statementRowKind(row.kind),
      metricId: row.id,
    }));
  return nonemptyStatementRows(
    rows,
    report.periods,
    (row) => sharedAmounts(report.lines.find((line) => line.id === row.id)),
  );
}

// Memo comparison rows and memo totals get the subtotal treatment: tinted
// and bold, so the reconciling figures stand out from the plain measures.
const highlightedMemo: Record<string, true> = {
  "balance.memo.total": true,
  "balance.memo.difference_from_total_assets_less_total_liabilities": true,
  "balance.memo.stablecoin_supply_on_chain": true,
  "balance.memo.stablecoin_supply_balance_sheet": true,
  "balance.memo.total_at_those_prices": true,
};
const highlightedMemoPattern = /^balance\.memo\.(spark|grove)_balance_sheet$/;
// Inside "Stablecoin supply: how it is built" every measure stays visible:
// the "less ..." components render as plain indented rows, never as
// collapsed dropdown groups.
const measuresComparedSection =
  "balance.memo.stablecoin_supply_how_it_is_built_not_part_of_the_balance_sheet";

export function skyCoreMemoRows(report: SkyCoreReport): StatementLine[] {
  let compared = false;
  const rows: StatementLine[] = (report.memos ?? []).map((line) => {
    if (line.kind === "section") compared = line.id === measuresComparedSection;
    const highlight =
      line.kind !== "section" &&
      (highlightedMemo[line.id] || highlightedMemoPattern.test(line.id));
    return {
      id: line.id,
      label: statementDisplayLabel(line.id, line.label),
      parent:
        compared && line.kind !== "section"
          ? undefined
          : line.parent || undefined,
      level: line.depth,
      kind: highlight
        ? "subtotal"
        : line.kind === "section"
          ? "section"
          : undefined,
      metricId: line.id,
    };
  });
  return nonemptyStatementRows(
    rows,
    report.periods,
    (row) => sharedAmounts(report.memos?.find((line) => line.id === row.id)),
  );
}

// Unavailable stays unavailable (TBD), never zero; partial keeps the known
// sum; future and pre-inception carry no amount at all.
export function skyCoreAmount(cell?: SkyCoreMetric | null): string | null {
  if (!cell || cell.status === "future" || cell.status === "not_applicable")
    return null;
  return cell.value ?? (cell.status === "partial" ? cell.known_value : null);
}

export function skyCoreMetricEvidence(
  cell?: SkyCoreMetric | null,
): Evidence {
  if (!cell) return {};
  return {
    status: cell.status === "not_applicable" ? "unavailable" : cell.status,
    recognition: cell.recognition ?? undefined,
    quality: cell.quality ?? undefined,
    basis: cell.basis,
    ...(cell.status === "not_applicable"
      ? { applicability: "not_applicable" as const }
      : {}),
  };
}

export function skyCoreMetricDetail(
  cell?: SkyCoreMetric | null,
): string {
  if (!cell) return "Classification or inputs not yet available";
  if (cell.status === "future") return "Future period; no forecast";
  if (cell.status === "not_applicable")
    return "Before the Sky Core workbook inception; not applicable";
  const estimate =
    cell.quality === "estimate" ? "Estimate — operator workbook. " : "";
  if (cell.status === "partial")
    return `${estimate}Sum of available amounts; this is not a complete total.`;
  const reason =
    cell.reason?.replaceAll("_", " ") || cell.basis.replaceAll("_", " ");
  return (
    estimate +
    reason +
    (cell.source_refs.length
      ? ` · Source: ${cell.source_refs.join(", ")}`
      : "")
  );
}

// Non-USD memo units (tokens, prices, ratios) keep their exact workbook
// precision; only dollar cells are rounded for display.
export function skyCoreDisplayValue(cell?: SkyCoreMetric | null): string | null {
  const value = skyCoreAmount(cell);
  return cell && cell.unit !== "USD" && value !== null ? value : null;
}

