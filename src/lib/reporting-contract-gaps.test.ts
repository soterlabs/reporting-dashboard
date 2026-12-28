import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import Decimal from "decimal.js";
import { createHash } from "node:crypto";
import { financialStatements } from "./api.ts";
import { balanceSheetHash, validateBalanceSheet, type BalanceSheetReport } from "./balance-sheet-api.ts";
import { balanceSheetCsv } from "./balance-sheet.ts";
import { validateStatement, metricAmount, type FinancialStatement } from "./financial.ts";
import { statementCsvRows } from "./financial-export.ts";
import { statementLines, yearMonths } from "./prime-reports.ts";
import { withPrimeExpenses, expenseReportingCutoff } from "./spark-expenses.ts";

const read = (name:string) => JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/${name}.json.gz`,import.meta.url))).toString());
const income = () => read("spark-launch-expense-december");
const balance = ():BalanceSheetReport => read("spark-opening-equity-december");
const shared = () => read("spark-shared-expenses-december");
const byId = (doc:FinancialStatement,id:string) => doc.lines.find(l=>l.id===id)!;
const D = Decimal.clone({precision:100});
const calendar = yearMonths(2026,new Date("2026-12-06T00:00:00Z"));

// Captured production contracts reproduce the incident: one new expense row
// rejected every Spark income cell; opening equity also rejected all stocks.
test("December Spark income accepts only the reviewed, sourced launch adjustment",()=>{
 const doc=validateStatement(income(),"spark",2026);
 assert.equal(byId(doc,"investment.sparklend.usds").values["2026-10"].status,"available");
 assert.equal(byId(doc,"expenses.launch_liquidity").values["2026-09"].value,"0");
 for(const field of ["basis","quality","source_ref","recognition"]){
  const bad=income();const row=bad.lines.find((l:{id:string})=>l.id==="expenses.launch_liquidity");
  row.values["2026-09"][field]=field==="quality"?"supported":field==="recognition"?"receipt":"unapproved";
  assert.throws(()=>validateStatement(bad,"spark",2026),field);
 }
 const bad=income();bad.lines.find((l:{id:string})=>l.id==="expenses.launch_liquidity").id="expenses.unreviewed";
 assert.throws(()=>validateStatement(bad,"spark",2026));
 assert.throws(()=>validateStatement(income(),"grove",2026));
});

test("launch expenses and return credits feed expense/net-income totals once and keep missing coverage",()=>{
 const api=validateStatement(income(),"spark",2026);
 const original=structuredClone(api);
 const baseline=structuredClone(api);baseline.lines=baseline.lines.filter(l=>l.id!=="expenses.launch_liquidity");
 const before=withPrimeExpenses("spark",2026,{...baseline,shared_expense_input:shared()},calendar)!;
 const changed=structuredClone(api);const launch=byId(changed,"expenses.launch_liquidity");
 for(const [month,amount] of [["2026-09","100"],["2026-10","-50"]]){
  const existing=launch.values["2026-09"];
  launch.values[month]={...existing,value:amount,source_ref:changed.periods.find(p=>p.key===month)!.offchain_revision!,period_start:month+"-01",period_end:changed.periods.find(p=>p.key===month)!.expected_cutoff!};
 }
 const after=withPrimeExpenses("spark",2026,{...changed,shared_expense_input:shared()},calendar)!;
 for(const [month,amount] of [["2026-09","100"],["2026-10","-50"]]){
  assert.ok(new D(metricAmount(byId(after,"expenses.total").values[month])!).minus(metricAmount(byId(before,"expenses.total").values[month])!).eq(amount));
  assert.ok(new D(metricAmount(byId(after,"dashboard.net_income").values[month])!).minus(metricAmount(byId(before,"dashboard.net_income").values[month])!).eq(new D(amount).negated()));
 }
 assert.equal(byId(after,"expenses.other").components!.filter(c=>c.id==="expenses.launch_liquidity").length,1);
 assert.equal(byId(after,"expenses.launch_liquidity").values["2026-01"].status,"unavailable");
 assert.equal(byId(after,"expenses.total").values["2026-01"].status,"partial");
 assert.deepEqual(byId(after,"expenses.launch_liquidity").values["2026-12"],byId(api,"expenses.launch_liquidity").values["2026-12"]);
 // As on the Sheet (L15c): launch liquidity is Token liquidity and listing costs › Cash, beside the SPK
 // (Prime tokens), and Token liquidity holds both; it is no longer a row of its own.
 const rows=statementLines("spark","individual",after);
 assert.ok(rows.some(r=>r.id==="expenses.liquidity"&&r.metricId==="dashboard.token_liquidity"));
 assert.ok(rows.some(r=>r.id==="liquidity.cash"&&r.parent==="expenses.liquidity"&&r.metricId==="expenses.launch_liquidity"));
 assert.ok(rows.some(r=>r.id==="liquidity.prime-tokens"&&r.parent==="expenses.liquidity"&&r.metricId==="expenses.liquidity"));
 assert.ok(!rows.some(r=>r.id==="expenses.launch_liquidity"));
 assert.ok(new D(metricAmount(byId(after,"dashboard.token_liquidity").values["2026-10"])!).eq(
   new D(metricAmount(byId(after,"expenses.launch_liquidity").values["2026-10"])!).plus(metricAmount(byId(after,"expenses.liquidity").values["2026-10"])!)));
 const csv=statementCsvRows("spark","individual",2026,"2026-10",calendar,after);
 assert.ok(csv.some(r=>r[2]==="Cash"&&r.includes("-50")));
 assert.equal(after.report_hash,api.report_hash);
 assert.deepEqual(api,original);
});

test("the live Spark loader and pinned income export composition retain API revenue and adjustment",async(t)=>{
 const requests:URL[]=[];
 t.mock.method(globalThis,"fetch",async(url:string)=>{requests.push(new URL(url));return Response.json(url.includes("/expenses?")?shared():income());});
 const loaded=await financialStatements("spark",2026);
 assert.ok(loaded.report,loaded.message||"missing report");
 assert.equal(loaded.message,null);
 assert.ok(loaded.report.shared_expense_input);
 const composed=withPrimeExpenses("spark",2026,loaded.report,calendar,undefined,undefined,expenseReportingCutoff("spark",loaded.report))!;
 const pinned=await financialStatements("spark",2026,loaded.report.selection,undefined,composed.dashboard_composition!.expense_revision);
 const replay=withPrimeExpenses("spark",2026,pinned.report,calendar,composed.dashboard_composition!.expense_revision,composed.as_of,composed.dashboard_composition!.totals_through)!;
 assert.equal(replay.dashboard_composition!.display_hash,composed.dashboard_composition!.display_hash);
 assert.equal(byId(replay,"investment.sparklend.usds").values["2026-10"].value,byId(loaded.report,"investment.sparklend.usds").values["2026-10"].value);
 assert.ok(requests.some(u=>u.searchParams.get("review")==="true"));
 assert.ok(requests.some(u=>u.searchParams.get("revision")===loaded.report!.selection));
});

function rehash(doc:BalanceSheetReport){const {report_hash:_,...body}=doc;doc.report_hash=balanceSheetHash(body);return doc;}
test("closing-equity roll-forwards accept historical cash sources and preserve last-stock exports",()=>{
 const doc=validateBalanceSheet(balance(),"spark",2026);
 const awards=doc.lines.find(l=>l.id==="token_awards")!;
 assert.equal(awards.values["2026-11"].status,"partial");
 assert.equal(awards.values["2026-11"].recognition,"closing_balance");
 assert.ok(awards.values["2026-11"].source_refs!.some(ref=>doc.source_manifest[ref].cutoff==="2026-01-31"));
 assert.deepEqual(awards.total,awards.values["2026-12"]);
 const csv=balanceSheetCsv(doc);assert.equal(csv.find(r=>r[14]==="token_awards")![13],metricAmount(awards.total));
});

test("historical equity permission does not allow cross-month asset or unsourced equity cells",()=>{
 for(const target of ["position.S1","token_awards"]){
  const doc=balance();const ref=Object.values(doc.periods[0].sources).find(ref=>doc.source_manifest[ref].kind===(target==="position.S1"?"cash":"stocks"))!;
  doc.lines.find(l=>l.id===target)!.values["2026-11"].source_refs=[ref];
  assert.throws(()=>validateBalanceSheet(rehash(doc),"spark",2026),/mixed closing cutoffs/);
 }
 const missing=balance();missing.lines.find(l=>l.id==="opening_capital")!.values["2026-11"].source_refs=[];
 assert.throws(()=>validateBalanceSheet(rehash(missing),"spark",2026),/unbacked value/);
 const wrong=balance();wrong.lines.find(l=>l.id==="token_awards")!.values["2026-11"].recognition="accrual";
 assert.throws(()=>validateBalanceSheet(rehash(wrong),"spark",2026),/metadata/);
});


test("an adjustment already represented in the shared expense snapshot is counted once with that snapshot's coverage",()=>{
 const doc=validateStatement(income(),"spark",2026);const expense=shared();
 // The supported snapshot contract permits this reviewed ID as an imported
 // expense leaf. It is not another add-on beside the same workbook row.
 const existing=expense.snapshot.lines.find((l:{id:string})=>l.id==="expenses.liquidity");
 existing.id="expenses.launch_liquidity";
 expense.revision_id=createHash("sha256").update(JSON.stringify(expense.snapshot)).digest("hex");
 const after=withPrimeExpenses("spark",2026,{...doc,shared_expense_input:expense},calendar)!;
 assert.equal(byId(after,"expenses.other").components!.filter(c=>c.id===existing.id).length,1);
 assert.equal(byId(after,existing.id).values["2026-01"].status,"available");
 assert.equal(byId(after,existing.id).values["2026-01"].source_ref,expense.revision_id);
});
