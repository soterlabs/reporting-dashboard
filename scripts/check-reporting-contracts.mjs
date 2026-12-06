/** Read-only smoke check using the production dashboard's loaders/validators. */
import {financialStatements,cashFlowReport,balanceSheetReport,marginsReport} from '../src/lib/api.ts';
import {PRIMES} from '../src/lib/reporting.ts';
import {entityPrime} from '../src/lib/entity-report.ts';
import {withPrimeExpenses,expenseReportingCutoff} from '../src/lib/spark-expenses.ts';
import {statementCsvRows} from '../src/lib/financial-export.ts';
import {cashFlowApiCsv} from '../src/lib/cash-flow-api.ts';
import {balanceSheetCsv} from '../src/lib/balance-sheet.ts';
import {yearMonths} from '../src/lib/prime-reports.ts';

const checks=[];
for(const prime of PRIMES){
 checks.push({prime,view:'income',read:()=>financialStatements(prime,2026)});
 if(prime==='spark'||entityPrime(prime)){
  checks.push({prime,view:'cash-flow',read:()=>cashFlowReport(prime,2026)});
  checks.push({prime,view:'balance-sheet',read:()=>balanceSheetReport(prime,2026)});
 }
}
checks.push({prime:'spark',view:'margins',read:()=>marginsReport('spark',2026)});
let index=0,failed=0;
async function worker(){
 while(index<checks.length){
  const {prime,view,read}=checks[index++];
  try{
   const loaded=await read();
   if(!loaded.report||loaded.retained||loaded.message||loaded.report.shared_expense_error)throw Error(loaded.message||loaded.report?.shared_expense_error||'No validated publication');
   const doc=loaded.report;
   if(view==='income'){
    const calendar=yearMonths(2026);
    const composed=withPrimeExpenses(prime,2026,doc,calendar,undefined,undefined,expenseReportingCutoff(prime,doc));
    if(!composed||statementCsvRows(prime,'individual',2026,doc.as_of.slice(0,7),calendar,composed).length<2)throw Error('Statement/export composition failed');
   }else if(view==='cash-flow')cashFlowApiCsv(doc);
   else if(view==='balance-sheet')balanceSheetCsv(doc);
   console.log(`PASS ${prime}/${view} as_of=${doc.as_of}`);
  }catch(e){failed++;console.error(`FAIL ${prime}/${view}: ${e.message}`);}
 }
}
await Promise.all([worker(),worker()]);
console.log(`${checks.length-failed}/${checks.length} live reporting contracts passed`);
if(failed)process.exitCode=1;
