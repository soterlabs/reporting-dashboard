"use client";
import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  statementMonths,
  statementTotalLabel,
  metricExplanation,
  metricAmount,
  type FinancialStatement,
} from "@/lib/financial";
import { StatementTableHeader } from "./statement-table-header";
import { FinancialNumber } from "./financial-number";
import { StatementSectionRow } from "./statement-section-row";
import {
  statementFinancialLine,
  statementRowUncertainty,
} from "@/lib/statement-values";
import { visibleStatementLines } from "@/lib/statement-layout";
import type { CSSProperties } from "react";
import {
  totalLabel,
  collapsedStatementGroups,
  type Month,
  type StatementLine,
} from "@/lib/prime-reports";

export function IncomeStatement({
  rows,
  months: calendarMonths,
  title,
  financial,
  retained = false,
}: {
  rows: StatementLine[];
  months: Month[];
  title: string;
  financial?: FinancialStatement | null;
  retained?: boolean;
}) {
  const months = statementMonths(financial, calendarMonths);
  const values = new Map(
    rows.map((row) => [row.id, statementFinancialLine(financial, row)]),
  );
  const labels = Object.fromEntries(rows.flatMap(row => {
    const line = values.get(row.id);
    return line ? [[row.id, row.label], [line.id, row.label]] : [[row.id, row.label]];
  }));
  const apiLabels = new Map(financial?.lines.map(line => [line.id, line.label]));
  for (const row of rows) {
    for (const { id } of values.get(row.id)?.components || []) {
      const label = apiLabels.get(id);
      if (label && !Object.hasOwn(labels, id)) labels[id] = `${row.label} (${label})`;
    }
  }
  const total = statementTotalLabel(financial, totalLabel(months));
  // Expanded IDs keep newly arriving API groups collapsed by default.
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const groups = collapsedStatementGroups(rows);
  const collapsed = new Set([...groups].filter((id) => !expanded.has(id)));
  const hasChildren = (id: string) => groups.has(id);
  function toggle(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  return (
    <section className="panel statement-panel">
      <div className="panel-heading">
        <div>
          <h2 className="statement-title">{title} income statement</h2>
        </div>
        <button
          className="button"
          onClick={() =>
            setExpanded(collapsed.size ? new Set(groups) : new Set())
          }
        >
          {collapsed.size ? "Expand all" : "Collapse all"}
        </button>
      </div>
      <div
        className="table-wrap financial-wrap"
        tabIndex={0}
        role="region"
        aria-label={`${title} annual income statement; scroll horizontally for all months`}
      >
        <table className="financial-table">
          <StatementTableHeader months={months} label="Income statement categories and items"
            totalLabel={total}
            totalsThrough={financial?.dashboard_composition?.totals_through} />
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
                >
                  {hasChildren(row.id) ? (
                    <button
                      className="row-toggle statement-label"
                      aria-expanded={!collapsed.has(row.id)}
                      onClick={() => toggle(row.id)}
                    >
                      {collapsed.has(row.id) ? (
                        <ChevronRight size={13} />
                      ) : (
                        <ChevronDown size={13} />
                      )}
                      <span>{row.label}</span>
                    </button>
                  ) : (
                    <span className="statement-label">
                      <span className="row-toggle-spacer" aria-hidden="true" />
                      <span>
                        {row.label}
                        {row.id === "net-income" && (
                          <small className="net-income-formula">
                            Total net revenue − Total noninterest expense
                          </small>
                        )}
                      </span>
                    </span>
                  )}
                </th>
                {months.map((m) => {
                  const line = values.get(row.id);
                  const item = line?.values[m.key];
                  return (
                    <td
                      key={m.key}
                      title={metricExplanation(item, financial, labels)}
                    >
                      {!row.structural && (
                        <FinancialNumber
                          value={metricAmount(item)}
                          evidence={item}
                          future={m.state === "future"}
                          uncertainReason={statementRowUncertainty(
                            financial,
                            row,
                            m.key,
                            retained,
                          )}
                          detail={metricExplanation(item, financial, labels)}
                          coverageLabel={`${row.label} · ${m.label}`}
                        />
                      )}
                    </td>
                  );
                })}
                <td
                  className="year-total"
                  title={metricExplanation(
                    values.get(row.id)?.total,
                    financial,
                    labels,
                  )}
                >
                  {!row.structural && (
                    <FinancialNumber
                      value={metricAmount(values.get(row.id)?.total)}
                      evidence={values.get(row.id)?.total}
                      uncertainReason={statementRowUncertainty(
                        financial,
                        row,
                        undefined,
                        retained,
                      )}
                      detail={metricExplanation(
                        values.get(row.id)?.total,
                        financial,
                        labels,
                      )}
                      coverageLabel={`${row.label} · ${total}`}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="panel-note">
        {financial?.dashboard_composition && "Expenses: provisional workbook figures through Oct 2026. "}
        Hover over amounts for sources and coverage.
      </div>
    </section>
  );
}
