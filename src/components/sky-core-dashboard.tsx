import { Controls } from "@/app/controls";
import type { AccessScope } from "@/lib/report-access";
import { skyCoreReport } from "@/lib/api";
import { skyCoreMonths, skyCoreReportHref, skyCoreStatementLines, skyCoreMemoRows, type SkyCoreView } from "@/lib/sky-core-reports";
import { yearMonths } from "@/lib/prime-reports";
import { FinancialLegend } from "./financial-number";
import { ReportingRefresh } from "./reporting-refresh";
import { ReportingShell } from "./reporting-shell";
import { ReportingSidebar } from "./reporting-sidebar";
import {
  SkyCoreCashFlow,
  SkyCoreControls,
  SkyCoreIncomeStatement,
  SkyCoreMemos,
  SkyCoreStatement,
} from "./sky-core-statement";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

// Sky Core is a peer of the primes with its own section: its statements come
// from the sky-core reporting routes, gated by the sky-core password, and its
// cash-flow tab holds a deliberate placeholder until the operator writes the
// sheet.
const YEAR = 2026;

export async function SkyCoreDashboard({ view, access }: {
  view: SkyCoreView;
  access: AccessScope;
}) {
  const kind = view === "balance-sheet" ? "balance" : "income";
  const read = view === "cash-flow" ? null : await skyCoreReport(kind, YEAR);
  const report = read?.report ?? null;
  const months = skyCoreMonths(report, yearMonths(YEAR));
  const statementRows = report ? skyCoreStatementLines(report) : [];
  const memoRows = report ? skyCoreMemoRows(report) : [];
  return (
    <ReportingShell>
      <ReportingRefresh prime="sky-core" view={view} revision={report?.selection} />
      <ReportingSidebar access={access} view={view} active="sky-core" />
      <div className="workspace">
        <header className="topbar">
          <span>
            Sky Financials <ChevronRight size={13} />
            <strong>Sky</strong>
          </span>
          <Controls />
        </header>
        <main>
          <div className="page-title">
            <div>
              <h1>Sky</h1>
              <p>
                Sky&apos;s own perimeter · operator workbook basis · income
                statement, balance sheet and cash flow.
              </p>
            </div>
          </div>
          <div className="report-toolbar">
            <nav className="view-tabs" aria-label="Report view">
              <Link
                href={skyCoreReportHref("income")}
                className={view === "income" ? "selected" : ""}
                aria-current={view === "income" ? "page" : undefined}
              >
                Income Statement
              </Link>
              <Link
                href={skyCoreReportHref("balance-sheet")}
                className={view === "balance-sheet" ? "selected" : ""}
                aria-current={view === "balance-sheet" ? "page" : undefined}
              >
                Balance Sheet Statement
              </Link>
              <Link
                href={skyCoreReportHref("cash-flow")}
                className={view === "cash-flow" ? "selected" : ""}
                aria-current={view === "cash-flow" ? "page" : undefined}
              >
                Cash Flow Statement
              </Link>
            </nav>
          </div>
          {read?.message && <p role="status">{read.message}</p>}
          <FinancialLegend coverage={view === "income"} />
          {view === "cash-flow" ? (
            <SkyCoreCashFlow />
          ) : view === "balance-sheet" ? (
            <>
              <SkyCoreStatement key={`sky-core:balance:${YEAR}`} report={report} rows={statementRows} months={months} retained={read?.retained} />
              <SkyCoreMemos report={report} rows={memoRows} months={months} retained={read?.retained} />
              <SkyCoreControls report={report} />
            </>
          ) : (
            <SkyCoreIncomeStatement key={`sky-core:income:${YEAR}`} report={report} rows={statementRows} months={months} retained={read?.retained} />
          )}
          <footer>
            <span>All monetary amounts are denominated in US dollars (USD).</span>
            <span>Reporting API only · operator workbook basis</span>
          </footer>
        </main>
      </div>
    </ReportingShell>
  );
}
