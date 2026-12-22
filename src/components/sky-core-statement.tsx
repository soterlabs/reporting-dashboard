"use client";
import { useState, type CSSProperties } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { FinancialNumber } from "./financial-number";
import { StatementSectionRow } from "./statement-section-row";
import { StatementTableHeader } from "./statement-table-header";
import { collapsedStatementGroups, type Month, type StatementLine } from "@/lib/prime-reports";
import { visibleStatementLines } from "@/lib/statement-layout";
import {
  skyCoreAmount,
  skyCoreDisplayValue,
  skyCoreMetricDetail,
  skyCoreMetricEvidence,
} from "@/lib/sky-core-reports";
import type { SkyCoreLine, SkyCoreMetric, SkyCoreReport } from "@/lib/sky-core-api";

// Sky Core statements render through the same statement-table convention as
// the prime statements: API-supplied rows, expandable groups, MTD-free closed
// months, Latest stocks that are never summed and TBD that never becomes 0.
function SkyCoreCell({
  cell,
  retained,
  coverageLabel,
}: {
  cell?: SkyCoreMetric | null;
  retained?: boolean;
  coverageLabel?: string;
}) {
  const detail = skyCoreMetricDetail(cell);
  const plain = skyCoreDisplayValue(cell);
  if (plain !== null)
    return (
      <span className="financial-number" title={detail}>
        {plain}
        {cell?.quality === "estimate" && (
          <sup aria-label="Estimated or provisional">*</sup>
        )}
      </span>
    );
  return (
    <FinancialNumber
      value={skyCoreAmount(cell)}
      evidence={skyCoreMetricEvidence(cell)}
      future={cell?.status === "future"}
      uncertainReason={retained ? "Retained Sky publication" : undefined}
      detail={detail}
      coverageLabel={coverageLabel}
    />
  );
}

function SkyCoreTable({
  report,
  rows,
  lines,
  months,
  title,
  note,
  retained,
}: {
  report: SkyCoreReport | null;
  rows: StatementLine[];
  lines: SkyCoreLine[];
  months: Month[];
  title: string;
  note: string;
  retained?: boolean;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const groups = collapsedStatementGroups(rows);
  const collapsed = new Set([...groups].filter((id) => !expanded.has(id)));
  const byId = new Map(lines.map((line) => [line.id, line]));
  const totalLabel = report ? lines[0]?.total.display ?? "Latest" : "YTD";
  function toggle(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  const hasChildren = (id: string) => groups.has(id);
  return (
    <section className="panel statement-panel">
      <div className="panel-heading">
        <div>
          <h2 className="statement-title">{title}</h2>
        </div>
        {report && (
          <button
            className="button"
            onClick={() => setExpanded(collapsed.size ? new Set(groups) : new Set())}
          >
            {collapsed.size ? "Expand all" : "Collapse all"}
          </button>
        )}
      </div>
      {report ? (
        <div
          className="table-wrap financial-wrap"
          tabIndex={0}
          role="region"
          aria-label={`${title}; scroll horizontally for all months`}
        >
          <table className="financial-table">
            <StatementTableHeader months={months} label="Statement categories and items" totalLabel={totalLabel} />
            <tbody>
              {visibleStatementLines(rows, collapsed).map((row) => row.kind === "section" ? (
                <StatementSectionRow key={row.id} id={row.id} depth={row.level} columns={months.length + 2}>
                  {hasChildren(row.id) ? (
                    <button className="row-toggle statement-label" aria-expanded={!collapsed.has(row.id)} onClick={() => toggle(row.id)}>
                      {collapsed.has(row.id) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                      <span>{row.label}</span>
                    </button>
                  ) : row.label}
                </StatementSectionRow>
              ) : (
                <tr
                  key={row.id}
                  data-row-id={row.id}
                  data-depth={row.level}
                  className={row.kind || (hasChildren(row.id) ? "group" : "")}
                >
                  <th
                    scope="row"
                    style={{ "--statement-depth": row.level } as CSSProperties}
                    title={byId.get(row.metricId ?? row.id)?.notes.join(" ") || undefined}
                  >
                    {hasChildren(row.id) ? (
                      <button
                        className="row-toggle statement-label"
                        aria-expanded={!collapsed.has(row.id)}
                        onClick={() => toggle(row.id)}
                      >
                        {collapsed.has(row.id) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                        <span>{row.label}</span>
                      </button>
                    ) : (
                      <span className="statement-label">
                        <span className="row-toggle-spacer" aria-hidden="true" />
                        <span>{row.label}</span>
                      </span>
                    )}
                  </th>
                  {months.map((month) => {
                    const cell = byId.get(row.metricId ?? row.id)?.values[month.key];
                    return (
                      <td key={month.key} title={skyCoreMetricDetail(cell)}>
                        <SkyCoreCell cell={cell} retained={retained} coverageLabel={`${row.label} · ${month.label}`} />
                      </td>
                    );
                  })}
                  <td className="year-total" title={skyCoreMetricDetail(byId.get(row.metricId ?? row.id)?.total)}>
                    <SkyCoreCell cell={byId.get(row.metricId ?? row.id)?.total} retained={retained} coverageLabel={`${row.label} · ${totalLabel}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="panel-note">Sky reporting is not yet available.</p>
      )}
      {report && <p className="panel-note">{note}</p>}
    </section>
  );
}

export function SkyCoreStatement({ report, rows, months, retained }: {
  report: SkyCoreReport | null;
  rows: StatementLine[];
  months: Month[];
  retained?: boolean;
}) {
  return (
    <SkyCoreTable
      report={report}
      rows={rows}
      lines={report?.lines ?? []}
      months={months}
      title="Sky balance sheet statement"
      note="Closing balances from the operator workbook, including principal. Latest shows the most recent period; stocks are never summed. Unsourced balances stay TBD, never zero."
      retained={retained}
    />
  );
}

export function SkyCoreIncomeStatement({ report, rows, months, retained }: {
  report: SkyCoreReport | null;
  rows: StatementLine[];
  months: Month[];
  retained?: boolean;
}) {
  return (
    <SkyCoreTable
      report={report}
      rows={rows}
      lines={report?.lines ?? []}
      months={months}
      title="Sky income statement"
      note="Operator workbook figures. YTD totals available months only; a month with workbook TBD cells keeps its known total and shows TBD cells, never zero."
      retained={retained}
    />
  );
}

// Memos are disclosures outside the balance sheet totals: Latest stocks in
// their own labelled block, never added into the statement.
export function SkyCoreMemos({ report, rows, months, retained }: {
  report: SkyCoreReport | null;
  rows: StatementLine[];
  months: Month[];
  retained?: boolean;
}) {
  if (!report?.memos?.length) return null;
  return (
    <SkyCoreTable
      report={report}
      rows={rows}
      lines={report.memos}
      months={months}
      title="Balance sheet memos — not part of the balance sheet totals"
      note="Memo disclosures outside the balance sheet. Latest shows the most recent period; memo stocks are never summed into the statement."
      retained={retained}
    />
  );
}

// Cash flow: flows, YTD totals like the income statement. The Check 1 block
// is reconciliation, not a statement line, and stays out of the table.
export function SkyCoreCashFlow({ report, rows, months, retained }: {
  report: SkyCoreReport | null;
  rows: StatementLine[];
  months: Month[];
  retained?: boolean;
}) {
  return (
    <SkyCoreTable
      report={report}
      rows={rows}
      lines={report?.lines ?? []}
      months={months}
      title="Sky cash flow statement"
      note="Operator workbook figures, indirect method. Explains the month's change in four balances together: the surplus buffer, genesis capital in the SubProxies, cash, and Sky's own USDS, sUSDS and DAI. Moving money between them is not a row. YTD sums the published months."
      retained={retained}
    />
  );
}
