import { statementFinancialLine } from "./statement-values.ts";
import {
  statementMonths,
  statementTotalLabel,
  positionAccruedIncome,
  metricExplanation,
  metricAmount,
  metricExportValue,
  type FinancialPortfolio,
  type FinancialRead,
  type FinancialStatement,
  type Metric,
} from "./financial.ts";
import {
  statementLines,
  totalLabel,
  type Month,
  type Scope,
  type PortfolioRow,
} from "./prime-reports.ts";
import { amount, loanIncomeBalances, type Prime } from "./reporting.ts";

export function statementCsvRows(
  prime: Prime,
  scope: Scope,
  year: number,
  selectedMonth: string,
  calendarMonths: Month[],
  report?: FinancialStatement | null,
): unknown[][] {
  const composition = report?.dashboard_composition;
  const months = statementMonths(report, calendarMonths);
  const layout = statementLines(
    scope === "combined" ? null : prime,
    scope,
    report,
  );
  const labels = Object.fromEntries(layout.map((row) => [row.id, row.label]));
  return [
    [
      "Scope",
      "Prime agent",
      "Line item",
      ...months.map(
        (m) => `${m.label} ${year}${m.state === "partial" ? " MTD" : ""}`,
      ),
      statementTotalLabel(report, totalLabel(months)),
      "Accounting basis",
      "Actual monthly cutoffs UTC",
      "Financial report hash",
      "Financial report selection",
      "Source manifest",
      "Monthly metric source references",
      "Monthly coverage",
      "Monthly known components USD",
      "Total coverage",
      "Total known components USD",
      "Coverage explanation",
      "Monthly estimates and earning cutoffs",
      "Total includes estimates",
      "Row ID",
      "Parent row ID",
      "Depth",
      "Subtotal derivation",
      "Subtotal source metric IDs",
      ...(composition ? ["Dashboard composition policy", "Dashboard display hash", "Expense snapshot revision", "Expense source", "Dashboard signed components", "YTD cutoff UTC"] : []),
    ],
    ...layout.map((row) => {
      const line = statementFinancialLine(report, row);
      const local = !!line && !!composition?.local_metric_ids.includes(line.id);
      return [
        scope,
        scope === "combined" ? "All prime agents" : prime,
        row.label,
        ...months.map((m) =>
          row.kind === "section" || row.structural
            ? ""
            : m.state === "future"
              ? "—"
              : metricExportValue(line?.values[m.key]),
        ),
        row.kind === "section" || row.structural
          ? ""
          : metricExportValue(line?.total),
        (line
          ? [
              ...new Set(
                Object.values(line.values)
                  .filter((v) => v.value !== null || v.known_value !== null)
                  .map((v) => v.basis),
              ),
            ].join("; ")
          : "") ||
          line?.values[selectedMonth]?.reason ||
          "Classification or inputs not yet available",
        JSON.stringify(
          report?.periods.map((p) => ({
            month: p.key,
            cutoff: p.actual_cutoff,
          })) || [],
        ),
        report?.report_hash,
        report?.selection,
        JSON.stringify(report?.source_manifest || {}),
        JSON.stringify(
          Object.fromEntries(
            months.map((m) => [
              m.key,
              line?.values[m.key]?.source_refs ||
                line?.values[m.key]?.source_ref ||
                null,
            ]),
          ),
        ),
        JSON.stringify(
          Object.fromEntries(
            months.map((m) => [
              m.key,
              line?.values[m.key]?.status || "unavailable",
            ]),
          ),
        ),
        JSON.stringify(
          Object.fromEntries(
            months.map((m) => [
              m.key,
              line?.values[m.key]?.known_value ?? null,
            ]),
          ),
        ),
        line?.total.status || "unavailable",
        line?.total.known_value ?? "",
        JSON.stringify({
          months: Object.fromEntries(
            months.map((m) => [
              m.key,
              metricExplanation(line?.values[m.key], report, labels),
            ]),
          ),
          total: metricExplanation(line?.total, report, labels),
        }),
        JSON.stringify(
          Object.fromEntries(
            months.map((m) => [
              m.key,
              {
                quality: line?.values[m.key]?.quality || null,
                through: line?.values[m.key]?.period_end || null,
              },
            ]),
          ),
        ),
        line?.total.quality === "estimate" ? "yes" : "no",
        row.id,
        row.parent || "",
        row.level,
        composition?.totals_through
          ? `YTD sums monthly values through ${composition.totals_through}; monthly API values and provisional workbook expenses retain their own sources`
          : local
          ? line!.id === "dashboard.net_income"
            ? "Dashboard net revenue less provisional expenses, summed over matching months"
            : "Provisional workbook expense; subtotals use disjoint leaf amounts"
          : row.sources
            ? "Dashboard sum of published metrics; report hash identifies the API input"
            : "Published API metric or unavailable",
        JSON.stringify(local ? (line?.components || []).map(c => c.id) : row.sources || []),
        ...(composition ? [composition.policy_version, composition.display_hash, composition.expense_revision,
          JSON.stringify(composition.expense_source), JSON.stringify(local ? line?.components || [] : []), composition.totals_through || report?.as_of] : []),
      ];
    }),
  ];
}

export const FINANCIAL_EXPORT_HEADERS = [
  "Record type",
  "Financial revision",
  "Financial report hash",
  "Financial policy",
  "Financial source revision",
  "Financial source result hash",
  "Financial cutoff UTC",
  "Financial refresh status",
  "Recognition basis",
  "Known portion closing value USD",
  "Perimeter ID",
  "Expected position IDs",
  "Excluded venue IDs",
  "Source venue ID",
  "Position ID",
];
export function financialExportMetadata(
  read: FinancialRead<FinancialPortfolio> | null,
  kind: "position" | "portfolio_summary",
  metric?: Metric,
  member?: { sourceVenueId: string; positionId?: string },
): unknown[] {
  const report = read?.report;
  return [
    kind,
    report?.financial_revision,
    report?.report_hash,
    report?.policy_version,
    report?.source.revision_id,
    report?.source.result_hash,
    report?.cutoff,
    read?.retained
      ? "Refresh failed; retained financial publication"
      : report?.source_lag
        ? "Newer source awaiting financial publication"
        : report?.freshness.stale
          ? "Delayed financial publication"
          : report
            ? "Published"
            : read?.message || "Unavailable",
    metric?.basis,
    kind === "portfolio_summary"
      ? report?.portfolio.closing_value.known_value
      : "",
    report?.portfolio.perimeter_id,
    report?.portfolio.expected_position_ids.join("; "),
    report?.portfolio.excluded_source_venue_ids.join("; "),
    member?.sourceVenueId || "",
    member?.positionId || "",
  ];
}
export function portfolioSummaryCsv(
  scope: Scope,
  prime: Prime,
  month: string,
  read: FinancialRead<FinancialPortfolio> | null,
  sourceMetadata: unknown[],
): unknown[] {
  const doc = read?.report;
  const closing = doc?.portfolio.closing_value;
  return [
    scope,
    "Reviewed tracked allocations; entity assets and NAV unavailable",
    prime,
    month,
    doc?.cutoff,
    "Tracked allocations (portfolio summary)",
    doc?.portfolio.opening_value.value,
    metricAmount(closing),
    ...Array(6).fill(null),
    closing?.status || "unavailable",
    closing?.reason ||
      read?.message ||
      (doc ? "" : "Financial publication unavailable for the selected screen"),
    ...sourceMetadata,
    ...financialExportMetadata(read, "portfolio_summary", closing),
  ];
}

export function positionCsvRow(
  scope: Scope,
  month: string,
  row: PortfolioRow,
  financial: FinancialRead<FinancialPortfolio> | null,
  sourceMetadata: unknown[],
): unknown[] {
  const v = row.venue;
  const position = financial?.report?.portfolio.positions.find(
    (p) => p.source_venue_id === v.venue_id,
  );
  const income =
    position?.income ||
    financial?.report?.claims?.find((p) => p.source_venue_id === v.venue_id)
      ?.income;
  return [
    scope,
    "Unconsolidated source position; entity attribution unconfirmed",
    row.prime,
    month,
    row.actualCutoff,
    v.label,
    amount(v, "opening_position_value_usd"),
    amount(v, "position_value_usd"),
    positionAccruedIncome(financial?.report, v),
    loanIncomeBalances(v).interestReceivable,
    loanIncomeBalances(v).incomeReceivedInAdvance,
    amount(v, "cash_received_usd"),
    "TBD",
    "TBD",
    v.status,
    v.reason || "",
    ...sourceMetadata,
    ...financialExportMetadata(financial, "position", income, {
      sourceVenueId: v.venue_id,
      positionId: position?.position_id,
    }),
  ];
}

export function offchainCsvRows(report: FinancialStatement): unknown[][] {
  const keys = [
    "opening_principal",
    "principal_additions",
    "principal_returns",
    "closing_principal",
    "earned_income",
    "cash_received",
    "opening_receivable",
    "closing_receivable",
    "fees",
    "adjustments",
    "valuation_changes",
  ];
  return [
    [
      "Prime",
      "Venue",
      "Allocation",
      "Month",
      "Through",
      ...keys.map((key) => `${key} USD`),
      "Metric quality",
      "Metric coverage",
      "Source revision",
      "Source manifest",
      "Report selection",
    ],
    ...(report.offchain_positions || []).flatMap((position) =>
      Object.entries(position.values).map(([month, row]) => [
        report.prime,
        position.source_venue_id,
        position.label,
        month,
        row.period_end,
        ...keys.map((key) => metricAmount(row.metrics[key]) ?? "TBD"),
        JSON.stringify(
          Object.fromEntries(
            keys.map((key) => [key, row.metrics[key].quality]),
          ),
        ),
        JSON.stringify(
          Object.fromEntries(keys.map((key) => [key, row.metrics[key].status])),
        ),
        row.metrics.earned_income.source_ref,
        JSON.stringify(report.source_manifest),
        report.selection,
      ]),
    ),
  ];
}

export function archiveCsvRows(report: FinancialStatement): unknown[][] {
  return [
    [
      "Prime",
      "Allocation",
      "Month",
      "Amount USD",
      "Recognition",
      "Quality",
      "Included in statement",
      "Source currency",
      "Conversion",
      "Earning period end",
      "Coverage",
      "Balances (not extra income)",
      "Source revision",
      "Source manifest",
      "Report selection",
    ],
    ...(report.archive_income || []).map((row) => [
      report.prime,
      row.label,
      row.month,
      metricAmount(row.metric) ?? "TBD",
      row.metric.recognition,
      row.metric.quality,
      row.included_in_totals ? "yes" : "no",
      row.metric.source_currency,
      row.metric.conversion,
      row.metric.period_end,
      row.metric.status,
      JSON.stringify(row.balances || {}),
      row.metric.source_ref,
      JSON.stringify(report.source_manifest),
      report.selection,
    ]),
  ];
}
