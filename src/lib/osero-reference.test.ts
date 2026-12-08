import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {test} from "node:test";
import {metricAmount,validateStatement} from "./financial.ts";
import {statementLines} from "./prime-reports.ts";

test("Osero uses the shared reference hierarchy, keeps later Gauntlet venues and omits phantom GAR/services",()=>{
 const input=JSON.parse(gunzipSync(readFileSync(new URL("./fixtures/osero-reference-income.json.gz",import.meta.url))).toString());
 const report=validateStatement(input,"osero",2026);
 const rows=statementLines("osero","individual",report);
 assert(rows.some(r=>r.metricId==="investment.gauntlet.usdc"));
 assert(!rows.some(r=>r.metricId==="investment.gauntlet.base.usdc")); // Only zero/TBD in this retained fixture.
 assert(!rows.some(r=>r.metricId==="demand.gar"||r.metricId==="revenue.services"));
 assert.equal((report.lines.find(l=>l.id==="statement.net_income")!.values["2026-03"] as {applicability?:string}).applicability,"not_applicable");
 assert.equal(metricAmount(report.lines.find(l=>l.id==="statement.net_income")!.values["2026-09"]),"-136107.60");
 assert.equal(rows.find(r=>r.metricId==="expenses.compensation")?.level,2);
 assert.equal(rows.find(r=>r.id==="net-income")?.kind,"total");
 assert(!rows.some(r=>r.metricId==="expenses.stablecoin")); // Zero/TBD-only rows are hidden.
});
