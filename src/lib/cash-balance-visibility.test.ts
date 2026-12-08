import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {test} from "node:test";
import {cashFlowStatementRows} from "./cash-flow-rows.ts";
import {cashFlowApiCsv,validateCashFlow} from "./cash-flow-api.ts";
import {balanceSheetRows,balanceSheetCsv} from "./balance-sheet.ts";
import {validateBalanceSheet} from "./balance-sheet-api.ts";
import {PRIMES} from "./reporting.ts";

const fixture=(kind:string)=>JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/obex-reference-${kind}.json.gz`,import.meta.url))).toString());

test("all primes share zero/TBD filtering for cash flow and stocks, preserving populated ancestors and zero checks",()=>{
 for(const prime of PRIMES)for(const kind of ["cash","balance"]){
  const doc=fixture(kind);doc.prime=prime;
  const sample=structuredClone(doc.lines.find((r:{kind:string|null})=>r.kind===null));
  const leaf={...sample,id:"visibility.leaf",label:"Empty",parent:"visibility.group",depth:2,check:false};
  for(const p of doc.periods)leaf.values[p.key]={...leaf.values[p.key],value:null,known_value:null,status:p.state==="future"?"future":"unavailable"};
  leaf.total={...leaf.total,value:"0",known_value:null,status:"available"};
  leaf.values["2026-01"]={...leaf.values["2026-01"],value:"-0.00",status:"available"};
  doc.lines.push({...structuredClone(leaf),id:"visibility.group",label:"Parent",depth:1,parent:null,kind:"subtotal"},leaf,
   {...structuredClone(leaf),id:"visibility.check",label:"Check",parent:null,depth:0,check:true});
  const rows=()=>kind==="cash"?cashFlowStatementRows(doc,true):balanceSheetRows(doc);
  const csv=()=>kind==="cash"?cashFlowApiCsv(doc):balanceSheetCsv(doc);
  const before=JSON.stringify(doc);
  assert(!rows().some(r=>r.id==="visibility.leaf"||r.id==="visibility.group"));
  assert(rows().some(r=>r.id==="visibility.check"));
  assert(!csv().some(r=>r.includes("visibility.leaf")));
  assert(csv().some(r=>r.includes("visibility.check")));
  assert.equal(JSON.stringify(doc),before);
  // Historical nonzero balances stay visible even when Latest is zero.
  for(const value of ["100","-100","0.001"]){
   leaf.values["2026-01"]={...leaf.values["2026-01"],value:null,known_value:value,status:"partial"};
   assert(rows().some(r=>r.id==="visibility.leaf"));
   assert(rows().some(r=>r.id==="visibility.group"));
   assert(csv().some(r=>r.includes("visibility.leaf")));
  }
  leaf.values["2026-01"]={...leaf.values["2026-01"],known_value:"0"};
  assert(!rows().some(r=>r.id==="visibility.leaf"));
  if(kind==="cash")assert(!cashFlowStatementRows(doc).some(r=>r.id==="visibility.check"));
 }
});

test("filtering valid publications does not alter source hashes, reconciliation inputs or monetary totals",()=>{
 const cash=validateCashFlow(fixture("cash"),"obex",2026);
 const balance=validateBalanceSheet(fixture("balance"),"obex",2026);
 const before=JSON.stringify([cash,balance]);
 cashFlowStatementRows(cash);cashFlowApiCsv(cash);balanceSheetRows(balance);balanceSheetCsv(balance);
 assert.equal(JSON.stringify([cash,balance]),before);
 assert(cashFlowStatementRows(cash,true).some(r=>r.id==="reconciliation-gap"));
 assert(balanceSheetRows(balance).some(r=>r.id==="balance-gap"));
});
