import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {test} from "node:test";
import {metricAmount,validateStatement} from "./financial.ts";
import {validateCashFlow} from "./cash-flow-api.ts";
import {validateBalanceSheet} from "./balance-sheet-api.ts";
import {statementLines} from "./prime-reports.ts";
const fixture=(kind:string)=>JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/keel-reference-${kind}.json.gz`,import.meta.url))).toString());
test("Keel retains post-wind-down income, prelaunch N/A and the shared demand-only layout",()=>{
 const report=validateStatement(fixture("income"),"keel",2026);
 const rows=statementLines("keel","individual",report);
 assert.equal((report.lines.find(l=>l.id==="statement.net_income")!.values["2026-01"] as {applicability?:string}).applicability,"not_applicable");
 assert.equal(metricAmount(report.lines.find(l=>l.id==="statement.net_income")!.values["2026-09"]),"31472.00");
 assert.equal(metricAmount(report.lines.find(l=>l.id==="demand.distribution_rewards")!.values["2026-09"]),"-0.19");
 assert(!rows.some(r=>r.metricId==="demand.gar"));
 assert(!rows.some(r=>["statement.investment_income","statement.cost_of_capital","statement.net_interest_income"].includes(r.metricId||"")));
 assert.equal(rows.find(r=>r.id==="net-income")?.kind,"total");
});
test("Keel uses the shared cash and balance contracts without plugging the real gap",()=>{
 const cash=validateCashFlow(fixture("cash"),"keel",2026);
 const balance=validateBalanceSheet(fixture("balance"),"keel",2026);
 assert.equal(metricAmount(cash.lines.find(l=>l.id==="reconciliation-gap")!.values["2026-07"]),"-1.00");
 assert.equal(metricAmount(balance.lines.find(l=>l.id==="balance-gap")!.values["2026-09"]),"-1.00");
 assert.equal(metricAmount(balance.lines.find(l=>l.id==="assets.cash")!.values["2026-09"]),"10259825.51");
 assert.equal(balance.periods.length,12);
});
