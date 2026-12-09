import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {test} from "node:test";
import {metricAmount,validateStatement} from "./financial.ts";
import {validateCashFlow,cashFlowApiCsv} from "./cash-flow-api.ts";
import {validateBalanceSheet} from "./balance-sheet-api.ts";
import {cashFlowStatementRows} from "./cash-flow-rows.ts";
import {statementLines} from "./prime-reports.ts";
const fixture=(kind:string)=>JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/grove-reference-${kind}.json.gz`,import.meta.url))).toString());

test("Grove reference revenue and expenses use the shared hierarchy and corrected values",()=>{
 const report=validateStatement(fixture("income"),"grove",2026);
 const rows=statementLines("grove","individual",report);
 assert.equal(rows.filter(r=>r.metricId==="investment.rwa.jaaa").length,1);
 assert.equal(rows.find(r=>r.id==="net-income")?.kind,"total");
 assert.equal(rows.find(r=>r.metricId==="expenses.compensation")?.level,2);
 assert.equal(metricAmount(report.lines.find(r=>r.id==="investment.rwa.jaaa")!.values["2026-01"]),"933299.19");
 assert.equal(metricAmount(report.lines.find(r=>r.id==="funding.sky.net")!.values["2026-06"]),"3688763.59");
 assert(!rows.some(r=>r.metricId==="demand.gar"));
});

test("Grove retained-yield and noncash Sky rows appear once in the table and export",()=>{
 const cash=validateCashFlow(fixture("cash"),"grove",2026);
 const rows=cashFlowStatementRows(cash),csv=cashFlowApiCsv(cash);
 for(const id of ["allocation-yield-kept","sky-settlement-noncash"]){
  assert.equal(rows.filter(r=>r.id===id).length,1);
  assert.equal(rows.find(r=>r.id===id)!.level,2);
  assert.equal(csv.filter(r=>r.includes(id)).length,1);
 }
 assert(!rows.some(r=>r.id==="external-receipts")); // All zero: interest stays in net income.
 assert.equal(metricAmount(cash.lines.find(r=>r.id==="expenses-paid")!.values["2026-03"]),"-611643.00");
 const balance=validateBalanceSheet(fixture("balance"),"grove",2026);
 assert.equal(metricAmount(balance.lines.find(r=>r.id==="equity.retained")!.values["2026-09"]),"4283876.03");
 assert(!balance.lines.some(r=>r.id==="reference.balance.k1g")); // Workbook-only status annotation.
});
