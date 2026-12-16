import {validateEntityReport,entityPrime,type EntityPolicy} from "./entity-report.ts";
import { statementDisplayLabel } from "./statement-labels.ts";
import {cashFlowStatementRows} from "./cash-flow-rows.ts";
// Server-side validation of the stored cash-flow API contract. Workbook values
// are not substituted when the API is absent; legacy exports remain separate.
import { createHash } from "node:crypto";
import Decimal from "decimal.js";
import { metricAmount, metricExportValue, type Metric } from "./financial.ts";
import type { Prime } from "./reporting.ts";
import type { StatementLine } from "./prime-reports.ts";

export interface CashFlowReport {
  schema_version: "cash-flow.v1";
  policy_version: "spark-cash-flow.events.v1" | "spark-cash-flow.events.v2" | EntityPolicy;
  prime: Prime;
  year: number;
  as_of: string;
  selection: string;
  report_hash: string;
  periods: { key: string; state: "complete" | "partial" | "future"; expected_cutoff: string | null; actual_cutoff: string | null; revision: string | null; stale: boolean }[];
  lines: { id: string; label: string; parent: string | null; depth: number; kind: StatementLine["kind"] | null; check: boolean; aggregation: "sum" | "first" | "last"; values: Record<string, Metric>; total: Metric }[];
  source_manifest: Record<string, { cutoff: string; computed_at: string; document_hash: string; evidence_hash: string; code_version: string; configuration_revision: string }>;
  monthly_coverage: Record<string, { missing_chains: string[]; partial_chains?: string[]; token_registry_gaps?: string[]; classification_complete?: boolean; unclassified_events: number; savings_failures: Record<string, unknown>; allocation_basis_failures?: Record<string, unknown> } | null>;
  methodology: Record<string, unknown>;
  source_note: string;
}
const D = Decimal.clone({ precision: 150 });
// Reviewed cash-flow totals use Python Decimal(prec=100, ROUND_HALF_EVEN).
// Match each addition exactly: a higher-precision client sum can otherwise
// reject valid recurring-decimal MTD accruals at the last significant digit.
const ReviewedCashArithmetic = Decimal.clone({ precision: 100, rounding: Decimal.ROUND_HALF_EVEN });
const hash = /^[a-f0-9]{64}$/;
const decimal = /^-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?$/;
const requireValue = (ok: unknown, message: string) => { if (!ok) throw new Error(`Invalid cash-flow report: ${message}`); };
// Python's canonical digest uses sorted keys, ASCII strings and default JSON
// separators. Preserve that exact representation when validating the hash.
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(", ")}]`;
  if (v && typeof v === "object") return `{${Object.entries(v).sort(([a],[b])=>a < b ? -1 : a > b ? 1 : 0).map(([k,x])=>`${canonical(k)}: ${canonical(x)}`).join(", ")}}`;
  return JSON.stringify(v).replace(/[\u007f-\uffff]/g,c=>`\\u${c.charCodeAt(0).toString(16).padStart(4,"0")}`);
}
function checkMetric(cell: Metric, future = false) {
  requireValue(cell && ["available","partial","unavailable","future"].includes(cell.status) && cell.unit === "USD" && ["supported","estimate"].includes(cell.quality || "") && typeof cell.recognition === "string" && typeof cell.basis === "string" && Array.isArray(cell.source_paths),"metric metadata");
  for (const v of [cell.value, cell.known_value]) requireValue(v === null || typeof v === "string" && decimal.test(v) && new D(v).isFinite(),"decimal");
  requireValue(cell.status !== "available" || cell.value !== null && cell.known_value === null,"available metric");
  requireValue(cell.status !== "partial" || cell.value === null && cell.known_value !== null,"partial metric");
  requireValue(!["unavailable","future"].includes(cell.status) || cell.value === null && cell.known_value === null,"missing value");
  requireValue(!future || cell.status === "future","future metric");
}
function sum(cells: Metric[], arithmetic: typeof Decimal = D) {
  const known = cells.filter(c=>metricAmount(c)!==null);
  return { amount: known.length ? known.reduce((s,c)=>s.plus(metricAmount(c)!),new arithmetic(0)).toString() : null, status: cells.length && cells.every(c=>c.status==="available") ? "available" : known.length ? "partial" : "unavailable" };
}
export function validateCashSubtotal(cell: Metric, cells: Metric[], policy: CashFlowReport["policy_version"]) {
  const expected = sum(cells, policy === "spark-cash-flow.events.v2" ? ReviewedCashArithmetic : D),actual=metricAmount(cell);
  requireValue(cell.status===expected.status && (actual===null ? expected.amount===null : expected.amount!==null && new D(actual).equals(expected.amount)),"subtotal or coverage");
}
const children: Record<string,string[]> = {
  "non-cash":["issuer-rewards-noncash","token-incentives","contributor-spk","non-stable-gains","non-stable-transfers","other-non-cash","allocation-yield-kept"], receivables:["earned-not-received","sky-allocation-receipts","sky-demand-receipts","external-receipts"], payables:["expenses-booked","expenses-paid","partner-share-paid","savings-interest-paid","sky-settlement-noncash"],
  "net-operating":["net-income","non-cash","receivables","payables"],"net-investing":["allocation-changes","investments","sky-direct-deployments","treasury-disposals"],"net-financing":["usds-drawn","deposits","sky-contributions","funds-from-offchain","buybacks"],"net-cash-change":["net-operating","net-investing","net-financing"],
};
// Positive approved MSC earnings; separate treasury income is never owed by Sky.
export function mscEarnedEntitlement(doc: Pick<CashFlowReport, "methodology">, bridge: Metric): Metric {
  if (doc.methodology.msc_receivable_basis === "approved_msc_component" &&
      ("sky_staking_income_component" in bridge || "steakhouse_income_component" in bridge)) {
    const approved = (bridge as Metric & { approved_msc_component?: Metric }).approved_msc_component;
    if (approved) { checkMetric(approved); return approved; }
    return {...bridge, value:null, known_value:null, status:"unavailable", source_paths:[],
      reason:"Approved MSC entitlement is missing from the income-to-cash bridge"};
  }
  return {...bridge, value:bridge.value === null ? null : new D(bridge.value).negated().toString(),
    known_value:bridge.known_value === null ? null : new D(bridge.known_value).negated().toString()};
}

export function validateCashFlow(value: unknown, prime: Prime, year: number, revision?: string, publicationVerified = false): CashFlowReport {
  if (entityPrime(prime) && (value as {entity_reporting?:boolean})?.entity_reporting) return validateEntityReport(value,prime,year,"cash",revision,publicationVerified) as CashFlowReport;
  const doc=value as CashFlowReport;
  requireValue(doc?.schema_version==="cash-flow.v1" && ["spark-cash-flow.events.v1","spark-cash-flow.events.v2"].includes(doc.policy_version) && doc.prime===prime && prime==="spark" && doc.year===year && year===2026,"identity");
  requireValue(doc.methodology?.msc_receivable_basis === undefined ||
    doc.methodology.msc_receivable_basis === "approved_msc_component", "MSC receivable basis");
  const checkSum = (cell: Metric, cells: Metric[]) => validateCashSubtotal(cell, cells, doc.policy_version);
  requireValue(hash.test(doc.report_hash) && typeof doc.selection==="string" && (!revision || doc.selection===revision),"selection");
  const {report_hash: reportHash,...body}=doc;
  requireValue(publicationVerified || createHash("sha256").update(canonical(body)).digest("hex")===reportHash,"report hash");
  const selected=JSON.parse(Buffer.from(doc.selection,"base64url").toString());
  requireValue(selected.prime===prime && selected.year===year && selected.as_of===doc.as_of && selected.policy_version===doc.policy_version && Array.isArray(selected.revisions) && selected.revisions.length===12,"selected perimeter");
  requireValue(/^2026-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.test(doc.as_of) && new Date(doc.as_of+"T00:00:00Z").toISOString().slice(0,10)===doc.as_of,"as-of date");
  requireValue(Object.keys(selected).sort().join(",")==="as_of,policy_version,prime,revisions,year" && selected.revisions.every((v:unknown)=>v===null || typeof v==="string" && hash.test(v)),"selection structure");
  requireValue(doc.methodology?.opening_msc_receivable==="7071339","opening MSC receivable");
  requireValue(Array.isArray(doc.periods) && doc.periods.length===12 && Array.isArray(doc.lines) && doc.source_manifest && doc.monthly_coverage,"structure");
  const byId=new Map(doc.lines.map(r=>[r.id,r]));
  requireValue(byId.size===doc.lines.length && Object.entries(children).every(([p,cs])=>byId.has(p) && cs.every(id=>byId.has(id) || ["issuer-rewards-noncash","contributor-spk","savings-interest-paid","sky-direct-deployments","treasury-disposals","allocation-yield-kept","sky-settlement-noncash","funds-from-offchain","partner-share-paid"].includes(id))),"line identities");
  doc.periods.forEach((p,i)=>{
    requireValue(p.key===`${year}-${String(i+1).padStart(2,"0")}` && p.revision===selected.revisions[i] && ["complete","partial","future"].includes(p.state),"period identity");
    const first=p.key+"-01",last=new Date(Date.UTC(year,i+1,0)).toISOString().slice(0,10);
    const expectedState=first>doc.as_of ? "future" : last>doc.as_of ? "partial" : "complete";
    requireValue(p.state===expectedState && p.expected_cutoff===(expectedState==="future" ? null : expectedState==="partial" ? doc.as_of : last) && p.stale===Boolean(p.actual_cutoff && p.expected_cutoff && p.actual_cutoff<p.expected_cutoff),"period calendar");
    if (p.revision) {
      const source=doc.source_manifest[p.revision];
      requireValue(hash.test(p.revision) && source && source.cutoff===p.actual_cutoff && source.cutoff.slice(0,7)===p.key && p.expected_cutoff && source.cutoff<=p.expected_cutoff && hash.test(source.document_hash) && hash.test(source.evidence_hash),"period source");
      requireValue(doc.monthly_coverage[p.key] && Array.isArray(doc.monthly_coverage[p.key]!.missing_chains),"monthly coverage");
    } else requireValue(p.actual_cutoff===null && doc.monthly_coverage[p.key]===null,"absent source");
    if(p.state==="future") requireValue(!p.revision && p.expected_cutoff===null,"future publication");
    if(p.state==="complete")requireValue(p.expected_cutoff===new Date(Date.UTC(year,i+1,0)).toISOString().slice(0,10) && (!p.actual_cutoff || p.actual_cutoff===p.expected_cutoff),"month-end cutoff");
  });
  requireValue(Object.keys(doc.source_manifest).sort().join(",") === [...new Set(doc.periods.map(p=>p.revision).filter(Boolean))].sort().join(","),"source manifest perimeter");
  for(const row of doc.lines){
    requireValue(typeof row.label==="string" && Number.isInteger(row.depth) && row.depth>=0 && typeof row.check==="boolean" && ["sum","first","last"].includes(row.aggregation),"row metadata");
    if(row.parent){const parent=byId.get(row.parent);requireValue(parent && parent.depth+1===row.depth,"hierarchy");}
    requireValue(Object.keys(row.values).length===12,"monthly values");
    for(const p of doc.periods){
      const cell=row.values[p.key];checkMetric(cell,p.state==="future");
      if(p.stale && metricAmount(cell)!==null && !["cumulative-gap","msc-receivable"].includes(row.id))requireValue(cell.status==="partial","stale coverage");
      if(metricAmount(cell)!==null && !["cumulative-gap","msc-receivable"].includes(row.id))requireValue(p.revision && cell.source_ref===p.revision,"amount source");
    }
    checkMetric(row.total);
    if(!["cumulative-gap","msc-receivable"].includes(row.id)){
      const elapsed=doc.periods.filter(p=>p.state!=="future");
      const chosen=row.aggregation==="first" ? elapsed.slice(0,1) : row.aggregation==="last" ? elapsed.slice(-1) : elapsed;
      checkSum(row.total,chosen.map(p=>row.values[p.key]));
    }
  }
  for(const [parent,ids] of Object.entries(children)) for(const p of doc.periods.filter(p=>p.state!=="future")) checkSum(byId.get(parent)!.values[p.key],ids.filter(id=>byId.has(id)).map(id=>byId.get(id)!.values[p.key]));
  for(const [id,opening,parts] of [
    ["cumulative-gap","0",[["reconciliation-gap",1]]],
    ["msc-receivable","7071339",[["earned-not-received",-1],["sky-allocation-receipts",-1],["sky-demand-receipts",-1]]],
  ] as const){
    const row=byId.get(id);requireValue(row,"cumulative row");
    let running={value:opening,known_value:null,status:"available"} as Metric;
    for(const p of doc.periods.filter(p=>p.state!=="future")){
      const terms=[running,...parts.map(([part,sign])=>{
        const cell=byId.get(part)!.values[p.key];
        if(id === "msc-receivable" && part === "earned-not-received") return mscEarnedEntitlement(doc,cell);
        return {...cell,value:cell.value===null ? null : new D(cell.value).mul(sign).toString(),known_value:cell.known_value===null ? null : new D(cell.known_value).mul(sign).toString()};
      })];
      checkSum(row!.values[p.key],terms);running=row!.values[p.key];
    }
    checkSum(row!.total,[running]);
  }
  return doc;
}

export function cashFlowApiCsv(doc: CashFlowReport): unknown[][] {
  const visible=new Set(cashFlowStatementRows(doc,true).map(row=>row.id));
  return [["Line item",...doc.periods.map(p=>p.key),"YTD","Row ID","Parent row ID","Depth","Section","Report hash","Selection","Monthly coverage","Sources","Monthly quality","Monthly source references"],
    ...doc.lines.filter(row=>visible.has(row.id)).map(row=>[statementDisplayLabel(row.id,row.label),...doc.periods.map(p=>row.kind==="section" ? "" : p.state==="future" ? "—" : metricExportValue(row.values[p.key])),row.kind==="section" ? "" : metricExportValue(row.total),row.id,row.parent || "",row.depth,row.check ? "Reconciliation" : "Statement",doc.report_hash,doc.selection,JSON.stringify(Object.fromEntries(doc.periods.map(p=>[p.key,row.values[p.key].status]))),JSON.stringify(doc.source_manifest),JSON.stringify(Object.fromEntries(doc.periods.map(p=>[p.key,row.values[p.key].quality]))),JSON.stringify(Object.fromEntries(doc.periods.map(p=>[p.key,row.values[p.key].source_ref || null])))])];
}
