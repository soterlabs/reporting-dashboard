import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {validateStatement} from "./financial.ts";
import {statementLines} from "./prime-reports.ts";
import {PRIMES} from "./reporting.ts";

const source=()=>validateStatement(JSON.parse(gunzipSync(readFileSync(new URL("./fixtures/skybase-reference-income.json.gz",import.meta.url))).toString()),"skybase",2026);

test("all primes hide zero/TBD-only branches, preserve nonzero partial amounts and restore rows when populated",()=>{
 for(const prime of PRIMES){
  const report=source();report.prime=prime;
  report.periods[0].stale=true;report.source_lag_periods=["2026-01-30"];
  const zero=structuredClone(report.lines.find(l=>l.id==="revenue.curator_fees")!);
  const leaf={...structuredClone(zero),id:"visibility.leaf"};
  for(const p of report.periods)leaf.values[p.key]={...leaf.values[p.key],value:null,known_value:null,status:p.state==="future"?"future":"unavailable"};
  leaf.total={...leaf.total,value:null,known_value:"0",status:"partial"};
  leaf.values["2026-01"]={...leaf.values["2026-01"],value:"-0.00",status:"available"};
  report.lines.push({...structuredClone(leaf),id:"visibility.parent"},leaf);
  report.statement_rows=[{id:"revenue",label:"Revenue",parent:null,depth:0,kind:"section",metric_id:null},
   {id:"parent",label:"Parent",parent:"revenue",depth:1,kind:null,metric_id:"visibility.parent"},
   {id:"leaf",label:"Leaf",parent:"parent",depth:2,kind:null,metric_id:leaf.id}];
  const before=JSON.stringify(report);
  assert.deepEqual(statementLines(prime,"individual",report).map(r=>r.id),["revenue"]);
  assert.equal(JSON.stringify(report),before);
  for(const value of ["0.001","-5"]){
   leaf.values["2026-02"]={...leaf.values["2026-02"],value:null,known_value:value,status:"partial"};
   const rows=statementLines(prime,"individual",report);
   assert.deepEqual(rows.map(r=>r.id),["revenue","parent","leaf"]);
   assert.equal(rows[2].parent,"parent");assert.equal(rows[2].level,2);
  }
  leaf.values["2026-02"]={...leaf.values["2026-02"],known_value:"0"};
  leaf.total={...leaf.total,known_value:"7"};
  assert(statementLines(prime,"individual",report).some(r=>r.id==="leaf"));
 }
});

test("Skybase's two empty streams disappear without hiding nonzero gains or changing API amounts",()=>{
 const report=source();const before=JSON.stringify(report);
 const rows=statementLines("skybase","individual",report);
 assert(!rows.some(r=>["revenue.curator_fees","revenue.other_rewards"].includes(r.metricId||"")));
 assert(rows.some(r=>r.metricId==="statement.gains"));
 assert.equal(JSON.stringify(report),before);
});

test("a statement row the Sheet shows on every prime stays visible with no amount",()=>{
 const report=source();
 report.lines.push({...structuredClone(report.lines.find(l=>l.id==="revenue.curator_fees")!),id:"visibility.nil"});
 for(const cell of Object.values(report.lines.at(-1)!.values))if(cell.status!=="future")Object.assign(cell,{value:"0",known_value:null,status:"available"});
 const row={id:"nil",label:"Nil",parent:null,depth:1,kind:null,metric_id:"visibility.nil"};
 report.statement_rows=[{id:"revenue",label:"Revenue",parent:null,depth:0,kind:"section",metric_id:null},row];
 assert.deepEqual(statementLines("skybase","individual",report).map(r=>r.id),["revenue"]);
 report.statement_rows[1]={...row,always:true};
 assert.deepEqual(statementLines("skybase","individual",report).map(r=>r.id),["revenue","nil"]);
});
