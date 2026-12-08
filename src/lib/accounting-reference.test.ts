import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {test} from "node:test";
import {validateStatement, metricAmount} from "./financial.ts";
import {entityHash} from "./entity-report.ts";
import {statementLines, yearMonths} from "./prime-reports.ts";
import {statementCsvRows} from "./financial-export.ts";

const raw=()=>JSON.parse(gunzipSync(readFileSync(new URL("./fixtures/skybase-reference-income.json.gz",import.meta.url))).toString());

test("Skybase reference rows use the shared statement style and expose the previously missing data",()=>{
 const report=validateStatement(raw(),"skybase",2026);
 const rows=statementLines("skybase","individual",report);
 assert(rows.some(r=>r.metricId==="statement.gains"));
 assert(rows.some(r=>r.metricId==="expenses.stablecoin"));
 assert.equal(rows.find(r=>r.id==="net-income")?.kind,"total");
 assert.equal(rows.find(r=>r.id==="expenses")?.kind,"section");
 assert.equal(rows.find(r=>r.metricId==="expenses.compensation")?.level,2);
 assert(!rows.some(r=>r.metricId?.startsWith("expenses.compensation.")));
 assert.equal(metricAmount(report.lines.find(r=>r.id==="expenses.stablecoin")!.values["2026-09"]),"250000.00");
 assert.equal(metricAmount(report.lines.find(r=>r.id==="statement.gains")!.values["2026-09"]),"2405.32");
 assert.equal(metricAmount(report.lines.find(r=>r.id==="demand.gar")!.values["2026-09"]),"146359.47");
 const csv=statementCsvRows("skybase","individual",2026,"2026-09",yearMonths(2026),report);
 assert(csv.some(r=>r.includes("250000.00")));
});

test("API-owned statement layouts cannot omit totals or reference an absent metric",()=>{
 for(const change of ["metric","total","hierarchy"]){
  const doc=raw();
  if(change==="metric")doc.statement_rows.find((r:{metric_id:string|null})=>r.metric_id).metric_id="missing";
  if(change==="total")doc.statement_rows=doc.statement_rows.filter((r:{metric_id:string|null})=>r.metric_id!=="statement.net_income");
  if(change==="hierarchy")doc.statement_rows.find((r:{parent:string|null})=>r.parent).parent="missing";
  const {report_hash:_,...body}=doc;doc.report_hash=entityHash(body);
  assert.throws(()=>validateStatement(doc,"skybase",2026),/statement layout/);
 }
});
