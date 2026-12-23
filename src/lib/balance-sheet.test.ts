import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import test from "node:test";
import Decimal from "decimal.js";
import {validateBalanceSheet,balanceSheetHash,type BalanceSheetReport} from "./balance-sheet-api.ts";
import {balanceSheetRows,balanceSheetCsv,comparableBalanceSheet} from "./balance-sheet.ts";
import {metricAmount} from "./financial.ts";
import {collapsedStatementGroups} from "./prime-reports.ts";
import {visibleStatementLines} from "./statement-layout.ts";
const fixture=():BalanceSheetReport=>JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/spark-balance-sheet.json.gz',import.meta.url))).toString());
const memoFixture=():BalanceSheetReport=>JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/spark-opening-equity-december.json.gz',import.meta.url))).toString());
const entityFixture=():BalanceSheetReport=>JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/grove-reference-balance.json.gz',import.meta.url))).toString());
const rehash=(d:BalanceSheetReport)=>{const{report_hash,...body}=d;d.report_hash=balanceSheetHash(body);return d;};
test("real stored Spark stocks validate, stay separate from flows and preserve partial liabilities and equity",()=>{
 const d=validateBalanceSheet(fixture(),"spark",2026);
 const cell=(id:string)=>d.lines.find(r=>r.id===id)!.values['2026-10'];
 assert.equal(metricAmount(cell('cash')),'191121854.378284485168301137');
 assert.equal(metricAmount(cell('savings.S56')),'276753335.034242');
 assert.ok(new Decimal(metricAmount(cell('position.S1'))!).gt('1000000000'));
 assert.equal(cell('sky_debt').status,'unavailable');
 assert.equal(cell('opening_earnings').status,'unavailable');
 assert.equal(cell('total_assets').status,'partial');
 assert.equal(cell('total_equity').status,'partial');
 assert.equal(cell('reward_receivable.S68').value,'0');
 assert.ok(new Decimal(cell('reward_advance.S68').value!).gt('1800000'));
 assert.ok(!d.lines.some(r=>r.id==='position.S56'||r.id==='position.S26'));
});
test("latest stock exports use the most recent period rather than annual sums; section rows have no numbers",()=>{
 const d=validateBalanceSheet(fixture(),"spark",2026),csv=balanceSheetCsv(d),cash=d.lines.find(r=>r.id==='cash')!;
 assert.equal(csv[0][13],'Latest');
 assert.deepEqual(cash.total,cash.values['2026-11']);
 const row=csv.find(r=>r[14]==='cash')!;
 assert.equal(row[13],metricAmount(cash.values['2026-11']));
 assert.ok(csv.find(r=>r[14]==='assets')!.slice(1,14).every(v=>v===''));
 assert.ok(!csv.some(r=>r[14]==='sky_debt')); // Entirely TBD: hidden, not converted to zero.
 const layout=balanceSheetRows(d),collapsed=collapsedStatementGroups(layout),visible=visibleStatementLines(layout,collapsed);
 assert.ok(visible.some(r=>r.id==='allocations'));
 assert.ok(!visible.some(r=>r.id==='position.S1'));
});
test("hashes, cross-month amounts, invalid subtotal and summed stocks fail closed",()=>{
 const original=fixture();original.lines[1].total.value='123';
 assert.throws(()=>validateBalanceSheet(original,'spark',2026),/hash/);
 const total=fixture();total.lines.find(r=>r.id==='cash')!.total={...total.lines.find(r=>r.id==='cash')!.values['2026-10']};
 assert.throws(()=>validateBalanceSheet(rehash(total),'spark',2026),/latest stock/);
 const subtotal=fixture();subtotal.lines.find(r=>r.id==='total_assets')!.values['2026-10'].known_value='1';
 assert.throws(()=>validateBalanceSheet(rehash(subtotal),'spark',2026),/subtotal/);
 const duplicate=fixture();duplicate.lines.find(r=>r.id==='total_assets')!.components.push({id:'position.S1',sign:1});
 assert.throws(()=>validateBalanceSheet(rehash(duplicate),'spark',2026),/component perimeter/);
 const source=fixture();source.lines.find(r=>r.id==='position.S1')!.values['2026-10'].source_refs=Object.values(source.periods[0].sources);
 assert.throws(()=>validateBalanceSheet(rehash(source),'spark',2026),/closing cutoffs/);
});
test("zero/TBD-only stocks are hidden while nonzero history stays visible",()=>{
 const d=fixture();const row=d.lines.find(r=>r.id==='position.S1')!;
 for(const p of d.periods.filter(p=>p.state!=='future')) row.values[p.key]={...row.values[p.key],value:'0',known_value:null,status:'available'};
 row.total={...row.total,value:'0',known_value:null,status:'available'};
 assert.ok(!balanceSheetRows(d).some(r=>r.id===row.id));
 row.values['2026-01']={...row.values['2026-01'],value:null,status:'unavailable'};
 assert.ok(!balanceSheetRows(d).some(r=>r.id===row.id));
 assert.ok(!balanceSheetRows(d).some(r=>r.id==='sky_debt'));
 row.values['2026-01']={...row.values['2026-01'],value:'1',status:'available'};
 assert.ok(balanceSheetRows(d).some(r=>r.id===row.id));
});

test("a pinned cutoff needs a real source and canonical date",()=>{
 for(const mode of ['missing','date']){
  const d=fixture(),s=JSON.parse(Buffer.from(d.selection,'base64url').toString());
  if(mode==='missing'){
   Object.assign(s.months[0],{cash:null,venues:null,components:null});d.periods[0].sources={};
  }else{s.months[0].cutoff='20260131';d.periods[0].actual_cutoff='20260131';}
  d.selection=Buffer.from(JSON.stringify(s)).toString('base64url');
  assert.throws(()=>validateBalanceSheet(rehash(d),'spark',2026),/source cutoff/);
 }
});

test("CSV retains provisional quality, partial coverage and actual cutoffs alongside exact amounts",()=>{
 const d=fixture(),csv=balanceSheetCsv(d),header=csv[0];
 const reward=csv.find(r=>r[14]==='reward_advance.S68')!;
 assert.equal(JSON.parse(String(reward[header.indexOf('Monthly quality')]))['2026-10'],d.lines.find(r=>r.id==='reward_advance.S68')!.values['2026-10'].quality);
 assert.equal(JSON.parse(String(reward[header.indexOf('Actual closing cutoffs UTC')]))['2026-11'],'2026-11-08');
 const total=csv.find(r=>r[14]==='total_assets')!;
 assert.equal(total[header.indexOf('Latest coverage')],'partial');
 assert.ok(csv.every(r=>r.length===header.length));
});

test("chain-stock v2 publications fill missing venues, debt, and cross-chain savings without changing v1 exports",()=>{
 const doc=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/spark-balance-sheet-v2.json.gz',import.meta.url))).toString());
 const d=validateBalanceSheet(doc,'spark',2026);
 assert.equal(d.policy_version,'spark-balance-sheet.closing-stocks.v2');
 const cell=(id:string)=>d.lines.find(r=>r.id===id)!.values['2026-10'];
 for(const id of ['position.S70','position.S72','position.sparklend_weth','position.psm.base','position.pau_susdc','savings.xlayer_usdc','sky_debt']) {
  assert.equal(cell(id).status,'available');
  assert.ok(new Decimal(cell(id).value!).gt(0));
 }
 assert.ok(new Decimal(cell('position.S62').value!).lt('10000000')); // prime leg, not gross Sky-funded USDT
 assert.equal(cell('position.S23').status,'unavailable');
 assert.equal(cell('opening_earnings').status,'unavailable');
 const csv=balanceSheetCsv(d);
 assert.equal(csv.find(row=>row[14]==='position.S72')![10],cell('position.S72').value);
 assert.equal(validateBalanceSheet(fixture(),'spark',2026).policy_version,'spark-balance-sheet.closing-stocks.v1');
});
test("Spark's Sky direct exposure memo stays below the balance sheet and a missing residual row is derived from published totals",()=>{
 const raw=memoFixture(),before=JSON.stringify(raw),d=validateBalanceSheet(raw,"spark",2026);
 const rows=balanceSheetRows(d),csv=balanceSheetCsv(d);
 for(const id of ["sky_debt_memo","sky_debt_gross","sky_debt_sde"]){
  assert.ok(rows.some(r=>r.id===id),`${id} renders`);
  assert.ok(csv.some(r=>r[14]===id),`${id} exports`);
 }
 // The memo is outside every total, after the balance check row (the Sheet's order).
 const order=comparableBalanceSheet(d).lines.map(l=>l.id);
 assert.deepEqual(order.slice(order.indexOf("liabilities_equity")),["liabilities_equity","balance-gap","sky_debt_memo","sky_debt_gross","sky_debt_sde"]);
 assert.ok(rows.some(r=>r.id==="sky_debt")); // The "Debt to Sky" liability itself stays.
 const gap=comparableBalanceSheet(d).lines.find(l=>l.id==="balance-gap")!;
 assert.equal(gap.label,"Total assets less total liabilities and equity");
 assert.equal(gap.depth,0);
 assert.equal((gap as typeof gap & {check?:boolean}).check,true); // Same keep-visible convention as entity publications.
 const assets=d.lines.find(l=>l.id==="total_assets")!,liabilitiesEquity=d.lines.find(l=>l.id==="liabilities_equity")!;
 const month="2026-12"; assert.equal(d.periods.filter(p=>p.state!=="future").at(-1)!.key,month); // Latest elapsed period.
 const exact=Decimal.clone({precision:1000}),expected=new exact(metricAmount(assets.values[month])!).minus(new exact(metricAmount(liabilitiesEquity.values[month])!)).toString(); // Exact subtraction, matching the derivation.
 assert.equal(metricAmount(gap.values[month]),expected);
 assert.equal(gap.values[month].status,"partial"); // Partial totals stay partial, never silently zeroed.
 assert.equal(gap.values[month].value,null);
 assert.deepEqual(gap.total,gap.values[month]); // Latest stock, not an annual sum.
 assert.equal(csv.find(r=>r[14]==="balance-gap")![13],expected);
 assert.equal(JSON.stringify(raw),before); // The source document is never modified.
});
test("entity residual rows pass through untouched instead of being re-derived",()=>{
 const raw=entityFixture(),before=JSON.stringify(raw),d=validateBalanceSheet(raw,"grove",2026);
 const comparable=comparableBalanceSheet(d);
 assert.equal(comparable.lines.filter(l=>l.id==="balance-gap").length,1);
 assert.deepEqual(comparable.lines.map(l=>l.id),d.lines.map(l=>l.id));
 assert.ok(comparable.lines.find(l=>l.id==="balance-gap")===d.lines.find(l=>l.id==="balance-gap"));
 assert.ok(balanceSheetRows(d).some(r=>r.id==="balance-gap"));
 assert.equal(JSON.stringify(raw),before);
});

test("the derived residual and its CSV retain estimate quality and both totals' source references",()=>{
 const report=validateBalanceSheet(fixture(),"spark",2026);
 const month="2026-10";
 const assets=report.lines.find(row=>row.id==="total_assets")!.values[month];
 const liabilitiesAndEquity=report.lines.find(row=>row.id==="liabilities_equity")!.values[month];
 assert.equal(assets.quality,"supported");
 assert.equal(liabilitiesAndEquity.quality,"estimate");

 const gap=comparableBalanceSheet(report).lines.find(row=>row.id==="balance-gap")!;
 const refs=[...new Set([...assets.source_refs!,...liabilitiesAndEquity.source_refs!])];
 assert.equal(gap.values[month].quality,"estimate");
 assert.deepEqual(gap.values[month].source_refs,refs);
 assert.equal(gap.total.quality,"estimate");

 const [header,...rows]=balanceSheetCsv(report);
 const csvGap=rows.find(row=>row[header.indexOf("Row ID")]==="balance-gap")!;
 assert.equal(JSON.parse(String(csvGap[header.indexOf("Monthly quality")]))[month],"estimate");
 assert.deepEqual(JSON.parse(String(csvGap[header.indexOf("Monthly metric source references")]))[month],refs);
});

test("a line the Sheet shows on every prime stays visible when nil; other nil lines stay hidden",()=>{
 const d=validateBalanceSheet(fixture(),"spark",2026);
 const nil=d.lines.find(l=>l.id==="savings.eliminations")!;
 assert.ok(Object.values(nil.values).every(c=>metricAmount(c)===null||new Decimal(metricAmount(c)!).isZero()));
 assert.ok(!balanceSheetRows(d).some(r=>r.id===nil.id));
 nil.always=true;
 assert.ok(balanceSheetRows(d).some(r=>r.id===nil.id));
});
