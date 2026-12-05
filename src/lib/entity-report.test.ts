import assert from "node:assert/strict";
import test from "node:test";
import {entityHash,validateEntityReport} from "./entity-report.ts";
import {validateCashFlow,cashFlowApiCsv} from "./cash-flow-api.ts";
import {validateBalanceSheet} from "./balance-sheet-api.ts";
import {validateStatement,metricExportValue} from "./financial.ts";
import {withPrimeExpenses} from "./spark-expenses.ts";
import {statementLines} from "./prime-reports.ts";
import {statementFinancialLine} from "./statement-values.ts";

const ref="a".repeat(64);
function cell(value:string|null=null,status=value===null?"unavailable":"available"){
 return {value,known_value:null,status,unit:"USD",quality:"supported",recognition:"accrual",basis:"fixture",reason:null,source_paths:[]};
}
function fixture(kind:"income"|"cash"|"balance"){
 const periods=Array.from({length:12},(_,i)=>{const key=`2026-${String(i+1).padStart(2,"0")}`;return {key,state:i>9?"future":"complete",expected_cutoff:i>9?null:new Date(Date.UTC(2026,i+1,0)).toISOString().slice(0,10),actual_cutoff:i===9?"2026-10-31":null,revision:i===9?ref:null,stale:false};});
 const definitions=kind==="income"?[["statement.net_revenue","100"],["statement.noninterest_expense","25"],["statement.net_income","75"]]:kind==="balance"?[["assets.total","100"],["liabilities.total","60"],["equity.total","40"],["liabilities_equity.total","100"]]:[["net-income","75"],["net-operating","15"],["net-investing","0"],["net-financing","0"],["net-cash-change","15"],["opening-cash","5"],["measured-cash","20"],["measured-change","15"],["reconciliation-gap","0"]];
 const lines=definitions.map(([id,value])=>({id,label:id,parent:null as string|null,depth:0,kind:null,check:false,aggregation:kind==="income"?"leaf":kind==="balance"||id==="measured-cash"?"last":"sum",values:Object.fromEntries(periods.map((p,i)=>[p.key,i===9?{...cell(value),source_ref:ref}:cell(null,i>9?"future":"unavailable")])),total:kind==="balance"||id==="measured-cash"?cell(value):{...cell(null,"partial"),known_value:value}}));
 if(kind==="income")Object.assign(lines[2],{components:[{id:lines[0].id,sign:1},{id:lines[1].id,sign:-1}]});
 if(kind==="balance")Object.assign(lines[3],{components:[{id:lines[1].id,sign:1},{id:lines[2].id,sign:1}]});
 const selection=Buffer.from(JSON.stringify({prime:"grove",year:2026,as_of:"2026-10-31",policy_version:"grove-entity.events.v1",kind,revisions:periods.map(p=>p.revision)})).toString("base64url");
 const body={schema_version:{income:"3.0",cash:"cash-flow.v1",balance:"balance-sheet.v1"}[kind],policy_version:"grove-entity.events.v1",prime:"grove",year:2026,as_of:"2026-10-31",entity_reporting:true,selection,periods,lines,source_manifest:{[ref]:{cutoff:"2026-10-31",document_hash:"b".repeat(64),code_version:"test"}}};
 return {...body,report_hash:entityHash(body)};
}
function rehash(doc:ReturnType<typeof fixture>){const {report_hash:_,...body}=doc;doc.report_hash=entityHash(body);return doc;}

test("Grove income, cash and balance contracts preserve exact selection and separate principal",()=>{
 const income=validateStatement(fixture("income"),"grove",2026);
 assert.equal(income.lines[2].values["2026-10"].value,"75");
 assert.equal(withPrimeExpenses("grove",2026,income),income,"API expenses must not receive the old local overlay again");
 assert.equal(validateCashFlow(fixture("cash"),"grove",2026).prime,"grove");
 assert.equal(validateBalanceSheet(fixture("balance"),"grove",2026).lines[0].total.value,"100");
});
test("entity validators reject another prime, changed data, invalid sources and arithmetic even with a recomputed hash",()=>{
 const doc=fixture("income");
 assert.throws(()=>validateStatement(doc,"spark",2026));
 doc.lines[2].values["2026-10"].value="999";
 assert.throws(()=>validateStatement(doc,"grove",2026));
 rehash(doc);assert.throws(()=>validateStatement(doc,"grove",2026));
 const cash=fixture("cash");cash.periods[9].actual_cutoff="2026-10-30";rehash(cash);
 assert.throws(()=>validateCashFlow(cash,"grove",2026));
});
test("retained kind/prime/year and stocks cannot be substituted or summed into YTD",()=>{
 const balance=fixture("balance");
 assert.throws(()=>validateEntityReport(balance,"grove",2026,"cash"));
 balance.lines[0].total.value="1200";rehash(balance);
 assert.throws(()=>validateBalanceSheet(balance,"grove",2026));
 const cash=fixture("cash");
 assert.throws(()=>validateCashFlow(cash,"grove",2026,"not-the-selected-revision"));
});
test("inactive remains distinct from missing and zero in presentation exports",()=>{
 assert.equal(metricExportValue({...cell(),applicability:"not_applicable"} as Parameters<typeof metricExportValue>[0]),"—");
 assert.equal(metricExportValue(cell() as Parameters<typeof metricExportValue>[0]),"TBD");
 assert.equal(metricExportValue(cell("0") as Parameters<typeof metricExportValue>[0]),"0");
 const cash=validateCashFlow(fixture("cash"),"grove",2026);
 assert.equal(cashFlowApiCsv(cash)[1][10],"75");
});
test("Grove archive families and API-owned expense hierarchy remain visible with their actual API values",()=>{
 const doc=fixture("income");
 const template=structuredClone(doc.lines[1]);
 const additions=[
  {...structuredClone(template),id:"investment.gaclo",label:"GACLO return",family:"RWA funds",aggregation:"leaf"},
  {...structuredClone(template),id:"expenses.operating",label:"Operating expenses",parent:null,depth:1,aggregation:"subtotal"},
  {...structuredClone(template),id:"expenses.compensation",label:"Compensation and benefits",parent:"expenses.operating",depth:2,aggregation:"leaf"},
  {...structuredClone(template),id:"expenses.total",label:"Total noninterest expense",aggregation:"subtotal"},
 ];
 doc.lines.push(...additions);rehash(doc);
 const report=validateStatement(doc,"grove",2026);
 const layout=statementLines("grove","individual",report);
 assert.ok(layout.some(r=>r.id==="investment.gaclo"&&r.parent==="statement.family.rwa_funds"));
 const compensation=layout.find(r=>r.id==="expenses.compensation")!;
 assert.equal(compensation.parent,"expenses.operating");
 assert.equal(statementFinancialLine(report,compensation)?.values["2026-10"].value,"25");
 assert.equal(statementFinancialLine(report,layout.find(r=>r.id==="noninterest-expense")!)?.values["2026-10"].value,"25");
});

test("Skybase uses demand-only income, API expenses and GAR without allocation placeholders",()=>{
 const doc=fixture("income");
 Object.assign(doc,{prime:"skybase",policy_version:"skybase-entity.events.v1",business_model:"demand_only"});
 const selected=JSON.parse(Buffer.from(doc.selection,"base64url").toString());Object.assign(selected,{prime:"skybase",policy_version:"skybase-entity.events.v1"});doc.selection=Buffer.from(JSON.stringify(selected)).toString("base64url");
 const template=doc.lines[0];
 doc.lines.push(...["statement.demand","demand.agent_rate","demand.distribution_rewards","demand.gar","expenses.total"].map(id=>({...structuredClone(template),id,label:id})));
 rehash(doc);const report=validateStatement(doc,"skybase",2026);const rows=statementLines("skybase","individual",report);
 assert.ok(rows.some(r=>r.id==="gar"&&r.parent==="demand"));
 assert.ok(!rows.some(r=>["interest","funding","curator","protocol","gains"].includes(r.id)));
 assert.equal(statementFinancialLine(report,rows.find(r=>r.id==="net-revenue")!)?.values["2026-10"].value,"100");
 assert.equal(withPrimeExpenses("skybase",2026,report),report);
 assert.throws(()=>validateStatement(report,"grove",2026));
 doc.lines.push({...structuredClone(template),id:"investment.hidden_principal",label:"Forbidden allocation"});rehash(doc);
 assert.throws(()=>validateStatement(doc,"skybase",2026),/demand-only perimeter/);
});

test("Keel runoff uses demand-only statements and preserves inactive DR separately from cash",()=>{
 for(const kind of ["income","cash","balance"] as const){
  const doc=fixture(kind);Object.assign(doc,{prime:"keel",policy_version:"keel-entity.events.v1",business_model:"demand_only"});
  const selected=JSON.parse(Buffer.from(doc.selection,"base64url").toString());Object.assign(selected,{prime:"keel",policy_version:"keel-entity.events.v1"});doc.selection=Buffer.from(JSON.stringify(selected)).toString("base64url");rehash(doc);
  assert.equal((validateEntityReport(doc,"keel",2026,kind) as {prime:string}).prime,"keel");
  if(kind==="income")assert.ok(!statementLines("keel","individual",validateStatement(doc,"keel",2026)).some(r=>r.id==="gar"));
  assert.throws(()=>validateEntityReport(doc,"skybase",2026,kind));
 }
});

test("Osero allocator, services and expenses use disjoint API rows and the same statement styles",()=>{
 const doc=fixture("income");Object.assign(doc,{prime:"osero",policy_version:"osero-entity.events.v1"});
 const selected=JSON.parse(Buffer.from(doc.selection,"base64url").toString());Object.assign(selected,{prime:"osero",policy_version:"osero-entity.events.v1"});doc.selection=Buffer.from(JSON.stringify(selected)).toString("base64url");
 const template=doc.lines[0];for(const id of ["revenue.services","investment.sparklend.usds","investment.gauntlet.usdc","expenses.total"])doc.lines.push({...structuredClone(template),id,label:id});rehash(doc);
 const report=validateStatement(doc,"osero",2026);const rows=statementLines("osero","individual",report);
 assert.equal(rows.filter(r=>r.id==="revenue.services").length,1);
 assert.equal(rows.find(r=>r.id==="investment.gauntlet.usdc")?.parent,"interest");
 assert.ok(!rows.some(r=>r.id==="gar"||r.id==="protocol"));assert.equal(withPrimeExpenses("osero",2026,report),report);
 assert.equal(statementFinancialLine(report,rows.find(r=>r.id==="revenue.services")!)?.values["2026-10"].value,"100");
 assert.throws(()=>validateStatement(report,"spark",2026));
});


test("inactive subtotal components are omitted while missing inputs still reduce coverage",()=>{
 const doc=fixture("income");const expense=doc.lines[1];const c={...cell(),applicability:"not_applicable",source_ref:ref};Object.assign(expense.values["2026-10"],c);expense.total=cell();doc.lines[2].values["2026-10"]={...cell("100"),source_ref:ref};doc.lines[2].total={...cell(null,"partial"),known_value:"100"};rehash(doc);
 validateStatement(doc,"grove",2026);
 Object.assign(expense.values["2026-10"],{value:"25",status:"available"});rehash(doc);assert.throws(()=>validateStatement(doc,"grove",2026),/inactive metric/);
});
