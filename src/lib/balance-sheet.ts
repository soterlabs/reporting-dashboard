import Decimal from "decimal.js";
import {nonemptyStatementRows} from "./statement-row-visibility.ts";
import {metricAmount,metricExportValue,type Metric} from "./financial.ts";
import type {BalanceSheetReport} from "./balance-sheet-api.ts";
import type {StatementLine} from "./prime-reports.ts";
const D=Decimal.clone({precision:1000}); // Residual subtraction stays exact at any published precision.
const GAP="balance-gap",MEMO="sky_debt_memo";
type Line=BalanceSheetReport["lines"][number]&{check?:boolean};
function residual(
 status:Metric["status"], value:string|null=null, known:string|null=null, inputs:Metric[]=[],
):Metric{
 return {
  status, value, known_value:known, unit:"USD", recognition:"closing_balance",
  basis:"derived_from_published_totals", reason:null,
  source_paths:[...new Set(inputs.flatMap(input=>input.source_paths))],
  source_refs:[...new Set(inputs.flatMap(input=>input.source_refs??[]))],
  quality:inputs.some(input=>input.quality==="estimate")?"estimate":"supported",
 };
}

// Presentation-only comparability between the two producer contracts. The
// Spark-only Sky-debt memo just clarifies the "Debt to Sky" row and no other
// prime publishes one, so it is dropped; a report missing the entity primes'
// residual row gets it derived from its own published totals (assets less
// liabilities and equity, same label, position and check flag as the entity
// publications). Published values, hashes and the source document are never
// modified, and a report that already carries the row is passed through.
export function comparableBalanceSheet(report:BalanceSheetReport):BalanceSheetReport{
 const memo=new Set<string>([MEMO]);
 // Contract rows list parents before children, so one pass removes the subtree.
 const lines=report.lines.filter(line=>{
  if(memo.has(line.id))return false;
  if(line.parent&&memo.has(line.parent)){memo.add(line.id);return false;}
  return true;
 });
 if(lines.some(line=>line.id===GAP))return{...report,lines};
 const assets=lines.find(line=>line.id==="total_assets"||line.id==="assets.total"),liabilitiesEquity=lines.find(line=>line.id==="liabilities_equity"||line.id==="liabilities_equity.total");
 if(!assets||!liabilitiesEquity)return{...report,lines};
 const values:Record<string,Metric>={};
 for(const p of report.periods){
  const assetTotal=assets.values[p.key], liabilityAndEquityTotal=liabilitiesEquity.values[p.key];
  const a=metricAmount(assetTotal),b=metricAmount(liabilityAndEquityTotal);
  if(p.state==="future"||a===null||b===null)values[p.key]=residual(p.state==="future"?"future":"unavailable");
  else{
   const difference=new D(a).minus(new D(b)).toString(),partial=assetTotal.status==="partial"||liabilityAndEquityTotal.status==="partial";
   values[p.key]=residual(
    partial?"partial":"available",partial?null:difference,partial?difference:null,
    [assetTotal,liabilityAndEquityTotal],
   );
  }
 }
 const latest=report.periods.filter(p=>p.state!=="future").at(-1);
 const gap:Line={id:GAP,label:"Total assets less total liabilities and equity",parent:null,depth:0,kind:null,aggregation:"last",components:[],values,total:{...(latest?values[latest.key]:residual("unavailable"))},check:true};
 return{...report,lines:[...lines,gap]};
}
export function balanceSheetRows(report:BalanceSheetReport):StatementLine[]{
 const doc=comparableBalanceSheet(report);
 const rows=doc.lines.map(r=>({id:r.id,label:r.label,parent:doc.lines.find(parent=>parent.id===r.parent)?.kind==="section"?undefined:r.parent||undefined,level:r.depth,kind:r.kind||undefined,...(r.always===true?{always:true}:{})}));
 const checks=new Set(doc.lines.filter(r=>(r as typeof r & {check?:boolean}).check===true).map(r=>r.id));
 return nonemptyStatementRows(rows,doc.periods,row=>doc.lines.find(line=>line.id===row.id),checks);
}
export function balanceSheetCsv(report:BalanceSheetReport):unknown[][]{
 const doc=comparableBalanceSheet(report);
 return [["",...doc.periods.map(p=>p.key),"Latest","Row ID","Report hash","Selection","Source revisions","Monthly coverage","Monthly quality","Actual closing cutoffs UTC","Monthly metric source references","Latest coverage","Latest quality","Latest cutoff UTC"],
 ...balanceSheetRows(doc).map(r=>{const row=doc.lines.find(l=>l.id===r.id)!;return [row.label,...doc.periods.map(p=>row.kind==="section"?"":p.state==="future"?"—":metricExportValue(row.values[p.key])),row.kind==="section"?"":metricExportValue(row.total),row.id,doc.report_hash,doc.selection,JSON.stringify(doc.source_manifest),JSON.stringify(Object.fromEntries(doc.periods.map(p=>[p.key,row.values[p.key].status]))),JSON.stringify(Object.fromEntries(doc.periods.map(p=>[p.key,row.values[p.key].quality]))),JSON.stringify(Object.fromEntries(doc.periods.map(p=>[p.key,p.actual_cutoff]))),JSON.stringify(Object.fromEntries(doc.periods.map(p=>[p.key,row.values[p.key].source_refs]))),row.total.status,row.total.quality,doc.periods.filter(p=>p.state!=="future").at(-1)?.actual_cutoff??"TBD"];})];
}
