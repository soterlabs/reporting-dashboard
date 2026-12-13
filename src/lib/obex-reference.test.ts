import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {test} from "node:test";
import {metricAmount,validateStatement} from "./financial.ts";
import {validateCashFlow} from "./cash-flow-api.ts";
import {validateBalanceSheet} from "./balance-sheet-api.ts";
import {entityHash,entityPrime} from "./entity-report.ts";
import {statementLines} from "./prime-reports.ts";
import {statementFinancialLine} from "./statement-values.ts";
const fixture=(kind:string)=>JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/obex-reference-${kind}.json.gz`,import.meta.url))).toString());
test("Obex shares statement tabs and layout, with actual revenue rather than principal",()=>{
 assert(entityPrime("obex"));
 const r=validateStatement(fixture("income"),"obex",2026);
 const rows=statementLines("obex","individual",r);
 assert.equal(rows.filter(l=>l.metricId==="investment.maple_syrup_usdc").length,1);
 assert(!rows.some(l=>l.metricId==="demand.gar"));
 assert.equal(metricAmount(r.lines.find(l=>l.id==="statement.net_income")!.values["2026-09"]),"480679.76");
 assert.equal(metricAmount(r.lines.find(l=>l.id==="investment.maple_syrup_usdc")!.values["2026-09"]),"1643357.65");
 assert.equal(r.periods.length,12);
});
test("Obex sheet subtotals resolve published entity metrics without statement_rows",()=>{
 // Entity publications may omit statement_rows; the local sheet layout must
 // still resolve Allocation revenue, Cost of capital and Net interest income
 // from the published entity subtotals instead of showing TBD parents.
 const doc=fixture("income");
 delete doc.statement_rows;
 const {report_hash:_,...body}=doc;
 doc.report_hash=entityHash(body);
 const r=validateStatement(doc,"obex",2026);
 const rows=statementLines("obex","individual",r);
 const value=(id:string)=>metricAmount(statementFinancialLine(r,rows.find(row=>row.id===id)!)?.values["2026-09"]);
 assert.equal(value("interest"),"1643357.65");
 assert.equal(value("interest-expense"),"1239312.89");
 assert.equal(value("net-interest"),"404044.76");
 assert.equal(value("net-revenue"),"480679.76");
 assert.ok(rows.some(row=>row.id==="net-interest"&&row.kind==="subtotal"));
});
test("Obex reference and later cash/balance publications satisfy the same validators",()=>{
 const cash=validateCashFlow(fixture("cash"),"obex",2026);
 const balance=validateBalanceSheet(fixture("balance"),"obex",2026);
 assert.equal(metricAmount(cash.lines.find(l=>l.id==="reconciliation-gap")!.values["2026-09"]),"0.24");
 assert.equal(metricAmount(balance.lines.find(l=>l.id==="equity.capital")!.values["2026-09"]),"21000000.00");
 assert.equal(metricAmount(balance.lines.find(l=>l.id==="assets.cash")!.values["2026-09"]),"25134862.42");
 assert.equal(balance.lines.filter(l=>l.id==="assets.venue.V1").length,1);
});
