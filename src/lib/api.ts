import { createHash } from "node:crypto";
import {validateMargins, validateSharedExpenses, type MarginReport} from "./margins.ts";
import {validateBalanceSheet,type BalanceSheetReport} from "./balance-sheet-api.ts";
import { validateCashFlow, type CashFlowReport } from "./cash-flow-api.ts";
import {
  validateSkyCoreReport,
  type SkyCoreKind,
  type SkyCoreReport,
} from "./sky-core-api.ts";
import {
  validateStatement,
  validatePortfolio,
  type FinancialStatement,
  type FinancialPortfolio,
  type FinancialRead,
} from "./financial.ts";
import { validateReport, type Prime, type ReadResult } from "./reporting.ts";

const BASE = (
  process.env.REPORTING_API_URL ||
  "https://settle-api-production.up.railway.app"
).replace(/\/+$/, "");
// Only these read-only reporting paths are used; no settlement, RPC or database access.
const cache = new Map<
  string,
  { value: unknown; until: number; verifiedAt: string }
>();
const pending = new Map<
  string,
  Promise<{ value: unknown; retained: boolean; verifiedAt: string }>
>();
function errorMessage(status: number) {
  return status === 409
    ? "Reporting view not yet published"
    : status === 404
      ? "No publication for this date"
      : "Reporting API unavailable";
}
async function read(path: string, validate: (v: unknown) => unknown, contentRevision?: string) {
  const previous = cache.get(path);
  const url = new URL(path, "https://reporting.invalid");
  const pinned = !!contentRevision || url.searchParams.has("revision");
  const slowSparkRead =
    url.searchParams.get("prime") === "spark" &&
    ["/v3/reporting/statements", "/v3/reporting/balance-sheet", "/v3/reporting/margins"].includes(url.pathname);
  if (pinned && previous && previous.until > Date.now())
    return {
      value: previous.value,
      retained: false,
      verifiedAt: previous.verifiedAt,
    };
  const inFlight = pending.get(path);
  if (inFlight) return inFlight;
  const work = (async () => {
    try {
      const response = await fetch(`${BASE}${path}`, {
        signal: AbortSignal.timeout(slowSparkRead ? 30000 : 12000),
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error(errorMessage(response.status));
      const body = await response.text();
      if (contentRevision && createHash("sha256").update(body).digest("hex") !== contentRevision)
        throw new Error("Dashboard publication hash mismatch");
      const value = validate(JSON.parse(body));
      const verifiedAt = new Date().toISOString();
      cache.delete(path);
      cache.set(path, { value, until: contentRevision ? Infinity : Date.now() + 300000, verifiedAt });
      if (cache.size > 150) cache.delete(cache.keys().next().value!);
      return { value, retained: false, verifiedAt };
    } catch (e) {
      if (previous)
        return {
          value: previous.value,
          retained: true,
          verifiedAt: previous.verifiedAt,
        };
      throw e;
    }
  })();
  pending.set(path, work);
  try {
    return await work;
  } finally {
    pending.delete(path);
  }
}
export async function report(
  prime: Prime,
  cutoff: string,
  revision?: string,
): Promise<ReadResult> {
  try {
    const r = await read(
      `/v2/reporting/${prime}/at/${cutoff}${revision ? `?${new URLSearchParams({ revision })}` : ""}`,
      (value) => {
        const doc = validateReport(value, prime);
        if (
          doc.data.cutoff !== cutoff ||
          (revision && doc.data.revision_id !== revision)
        )
          throw new Error("Reporting date mismatch");
        return doc;
      },
    );
    return {
      report: r.value as ReturnType<typeof validateReport>,
      retained: r.retained,
      verifiedAt: r.verifiedAt,
      message: r.retained
        ? "Refresh failed; showing last verified publication"
        : null,
    };
  } catch (e) {
    return {
      report: null,
      retained: false,
      verifiedAt: null,
      message: e instanceof Error ? e.message : "Reporting API unavailable",
    };
  }
}
export async function latestReport(prime: Prime): Promise<ReadResult> {
  try {
    const r = await read(`/v2/reporting/${prime}/latest`, (value) =>
      validateReport(value, prime),
    );
    return {
      report: r.value as ReturnType<typeof validateReport>,
      retained: r.retained,
      verifiedAt: r.verifiedAt,
      message: r.retained
        ? "Refresh failed; showing last checked publication"
        : null,
    };
  } catch (e) {
    return {
      report: null,
      retained: false,
      verifiedAt: null,
      message: e instanceof Error ? e.message : "Reporting API unavailable",
    };
  }
}

export type DashboardView = "income" | "cash-flow" | "balance-sheet";
type DashboardRead<T> = FinancialRead<T> & { dashboardRevision?: string };
const latestVerifiedDashboard = new Map<string, string>();
const revisionHash = /^[a-f0-9]{64}$/;

function dashboardPath(prime: Prime, year: number, view: DashboardView) {
  return `/v3/reporting/dashboard/${prime}/${year}/${view}`;
}

export async function latestDashboardRevision(prime: Prime, year: number, view: DashboardView) {
  const result = await financialRead<{ revision: string }>(
    `${dashboardPath(prime, year, view)}/latest`,
    value => {
      const row = value as { prime: Prime; year: number; view: DashboardView; revision: string };
      if (row?.prime !== prime || row.year !== year || row.view !== view || !revisionHash.test(row.revision))
        throw new Error("Dashboard publication identity mismatch");
      return row;
    },
  );
  return { revision: result.report?.revision ?? null, retained: result.retained, message: result.message };
}

async function dashboardReport<T>(
  prime: Prime, year: number, view: DashboardView, validate: (value: unknown) => T,
  pinned?: string, expectedSelection?: string,
): Promise<DashboardRead<T> | null> {
  const path = dashboardPath(prime, year, view);
  const last = latestVerifiedDashboard.get(path);
  const latest = pinned ? {revision: pinned, retained: false, message: null}
    : await latestDashboardRevision(prime, year, view);
  const revision = latest.revision ?? last;
  if (!revision) return null;
  if (!revisionHash.test(revision)) return { report: null, retained: false, message: "Invalid dashboard revision" };
  const load = (selected: string) => financialRead<T>(`${path}/${selected}`, value => {
    const envelope = value as { schema_version: string; view: DashboardView; report: unknown };
    if (envelope?.schema_version !== "dashboard-report.v1" || envelope.view !== view)
      throw new Error("Dashboard publication contract mismatch");
    return validate(envelope.report);
  }, selected);
  const result = await load(revision);
  if (result.report) {
    if (expectedSelection && (result.report as { selection?: string }).selection !== expectedSelection)
      return { report: null, retained: false, message: "Dashboard statement selection mismatch" };
    if (!pinned) latestVerifiedDashboard.set(path, revision);
    const retained = result.retained || latest.retained || latest.revision === null;
    return { ...result, retained, dashboardRevision: revision,
      message: retained ? "Refresh failed; showing retained financial publication" : null };
  }
  if (!pinned && last && last !== revision) {
    const previous = await load(last);
    if (previous.report) return { ...previous, retained: true, dashboardRevision: last,
      message: "Refresh failed; showing retained financial publication" };
  }
  return pinned ? result : null;
}

export async function financialStatements(
  prime: Prime,
  year: number,
  revision?: string,
  cutoff?: string,
  expenseRevision?: string,
  dashboardRevision?: string,
): Promise<DashboardRead<FinancialStatement>> {
  if (dashboardRevision || (!revision && !cutoff && year === 2026)) {
    const projected = await dashboardReport(prime, year, "income",
      value => {
        const report = validateStatement(value, prime, year, undefined, true);
        if (prime === "spark") validateSharedExpenses(report.shared_expense_input);
        return report;
      }, dashboardRevision, revision);
    if (projected) {
      if (expenseRevision && projected.report?.shared_expense_input?.revision_id !== expenseRevision)
        return {...projected, report:null, message:"Expense revision mismatch"};
      return projected;
    }
  }
  const includeExpenses = prime === "spark" && year === 2026 && (!revision || !!expenseRevision);
  const result = await financialRead<FinancialStatement>(
    `/v3/reporting/statements?${new URLSearchParams({ prime, year: String(year), ...(revision ? { revision } : {}), ...(!revision && prime === "spark" ? {accounting:"true",review:"true"} : {}), ...(!revision && cutoff ? {cutoff} : {}), ...(includeExpenses ? {include_expenses:"true", ...(expenseRevision ? {expense_revision:expenseRevision} : {})} : {}) })}`,
    v => {
      const report = validateStatement(v, prime, year, revision);
      if (report.shared_expense_input) {
        const source = validateSharedExpenses(report.shared_expense_input);
        if (expenseRevision && source.revision_id !== expenseRevision)
          throw new Error("Expense revision mismatch");
      }
      return report;
    },
  );
  if (includeExpenses && result.report && !result.report.shared_expense_input) {
    const expense = await sharedExpenseInput(expenseRevision);
    if (!expense.report) return {...result, report:{...result.report,shared_expense_error:expense.message || "Shared expense input unavailable"},
      message:"Expense input unavailable; retaining statement income and funding without the expense overlay"};
    result.report = {...result.report, shared_expense_input:expense.report};
    result.retained ||= expense.retained;
    if (expense.retained) result.message = "Refresh failed; showing retained expense publication";
  }
  return result;
}
export async function financialPortfolio(
  prime: Prime,
  month: string,
  source_revision?: string,
  cutoff?: string,
  revision?: string,
) {
  return financialRead<FinancialPortfolio>(
    `/v3/reporting/portfolio?${new URLSearchParams({ prime, month, ...(source_revision && !revision ? { source_revision } : {}), ...(cutoff ? { cutoff } : {}), ...(revision ? { revision } : {}) })}`,
    (v) =>
      validatePortfolio(v, prime, month, source_revision, cutoff, revision),
  );
}
async function financialRead<T>(
  path: string,
  validate: (v: unknown) => T,
  contentRevision?: string,
): Promise<FinancialRead<T>> {
  try {
    const result = await read(path, validate, contentRevision);
    return {
      report: result.value as T,
      retained: result.retained,
      message: result.retained
        ? "Refresh failed; showing retained financial publication"
        : null,
    };
  } catch (e) {
    return {
      report: null,
      retained: false,
      message:
        e instanceof Error ? e.message : "Financial reporting unavailable",
    };
  }
}


export async function cashFlowReport(prime: Prime, year: number, revision?: string, dashboardRevision?: string): Promise<DashboardRead<CashFlowReport>> {
  if (dashboardRevision || (!revision && year === 2026)) {
    const projected = await dashboardReport(prime, year, "cash-flow",
      value => validateCashFlow(value, prime, year, undefined, true), dashboardRevision, revision);
    if (projected) return projected;
  }
  return financialRead<CashFlowReport>(
    `/v3/reporting/cash-flow?${new URLSearchParams({prime,year:String(year),...(revision ? {revision} : prime === "spark" ? {review:"true"} : {})})}`,
    value => validateCashFlow(value,prime,year,revision),
  );
}

export async function balanceSheetReport(prime: Prime, year: number, revision?: string, dashboardRevision?: string): Promise<DashboardRead<BalanceSheetReport>> {
  if (dashboardRevision || (!revision && year === 2026)) {
    const projected = await dashboardReport(prime, year, "balance-sheet",
      value => validateBalanceSheet(value, prime, year, undefined, true), dashboardRevision, revision);
    if (projected) return projected;
  }
  return financialRead<BalanceSheetReport>(`/v3/reporting/balance-sheet?${new URLSearchParams({prime,year:String(year),...(revision?{revision}:{})})}`,v=>validateBalanceSheet(v,prime,year,revision));
}

// Sky Core statements: the perimeter is the path (no prime parameter). The
// cash-flow route deliberately 404s until the operator writes its sheet, so
// only the income and balance publications are fetched here.
export async function skyCoreReport(
  kind: SkyCoreKind,
  year: number,
  revision?: string,
): Promise<FinancialRead<SkyCoreReport>> {
  return financialRead<SkyCoreReport>(
    `/v3/reporting/sky-core/${kind === "income" ? "statements" : "balance-sheet"}?${new URLSearchParams({ year: String(year), ...(revision ? { revision } : {}) })}`,
    (value) => validateSkyCoreReport(value, kind, year, revision),
  );
}

// Sky Core has no dedicated latest-revision endpoint; the selection token of
// the cached statement is the revision the refresh poller compares against.
export async function latestSkyCoreRevision(kind: SkyCoreKind, year: number) {
  const result = await skyCoreReport(kind, year);
  return { revision: result.report?.selection ?? null, retained: result.retained };
}

export async function marginsReport(prime: Prime, year:number, revision?:string){
 return financialRead<MarginReport>(`/v3/reporting/margins?${new URLSearchParams({prime,year:String(year),...(revision?{revision}:{})})}`,v=>validateMargins(v,prime,year,revision));
}

export async function sharedExpenseInput(revision?:string){
 return financialRead(`/v3/reporting/expenses?${new URLSearchParams({prime:"spark",year:"2026",...(revision?{revision}:{})})}`,v=>{
   const value=validateSharedExpenses(v);
   if(revision && value.revision_id!==revision)throw new Error("Expense revision mismatch");
   return value;
 });
}
