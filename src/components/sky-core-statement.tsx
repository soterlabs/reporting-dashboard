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
  skyCoreControlPercent,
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

// Check 1 is a control the API recomputes from the imported lines; it is
// labelled as a control, never presented as a statement row.
export function SkyCoreControls({ report }: { report: SkyCoreReport | null }) {
  if (!report?.controls?.length) return null;
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Check 1 — balance control (not part of the balance sheet)</h2>
          <p>
            Total assets less total liabilities and equity, recomputed by the
            reporting API from the imported lines · good ≤ 1%, okay &lt; 3%, bad
            ≥ 3% of total equity
          </p>
        </div>
      </div>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Check 1 balance control by month">
        <table>
          <thead>
            <tr>
              <th>Month</th>
              <th>Period</th>
              <th>Gap · USD</th>
              <th>Gap % of equity</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {report.controls.map((control) => {
              const workbook = control.workbook;
              const cached = workbook
                ? [
                    workbook["balance.control.total_assets_less_total_liabilities_and_equity"],
                    workbook["balance.control.gap_as_of_total_equity"],
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : null;
              return (
                <tr key={control.month}>
                  <td>{control.month}</td>
                  <td>{control.state.replaceAll("_", " ")}</td>
                  <td>
                    <FinancialNumber
                      value={control.gap ?? null}
                      evidence={{ status: control.gap !== undefined ? "available" : "unavailable", basis: "operator_workbook" }}
                      detail={cached ? `Workbook control cells: ${cached}` : undefined}
                    />
                  </td>
                  <td>{skyCoreControlPercent(control) ?? "—"}</td>
                  <td>{control.status ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="panel-note">
        The gap is the balance sheet&apos;s own control on assets against
        liabilities and equity; the workbook&apos;s cached control cells are kept
        for comparison in the amount details.
      </div>
    </section>
  );
}

// The cash-flow tab keeps the three-tab shape of the prime sections. The
// reporting API deliberately returns no Sky Core cash flow publication yet.
export function SkyCoreCashFlow() {
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2 className="statement-title">Sky cash flow statement</h2>
        </div>
      </div>
      <p className="panel-note">
        <span className="tbd">TBD</span> · Not yet available. Sky's cash flow
        sheet is not yet written (SC-001, SC-002); the reporting API returns no
        cash flow publication for Sky.
      </p>
    </section>
  );
}
