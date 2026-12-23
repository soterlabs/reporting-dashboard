import Decimal from "decimal.js";
import {metricAmount, type Metric} from "./financial.ts";
import type {StatementLine} from "./prime-reports.ts";

type Amounts = {values:Record<string,Metric>;total:Metric};

// Presentation only: do not replace missing values or calculate from visible rows.
export function nonemptyStatementRows(
  rows:StatementLine[],
  periods:{key:string;state:string}[],
  resolve:(row:StatementLine)=>Amounts|undefined,
  keep:ReadonlySet<string>=new Set(),
):StatementLine[]{
  const elapsed=periods.filter(p=>p.state!=="future");
  if(!elapsed.length)return rows;
  const visible=new Set<string>();
  for(const row of [...rows].sort((a,b)=>b.level-a.level)){
    const line=resolve(row);
    const hasAmount=[...elapsed.map(p=>line?.values[p.key]),line?.total].some(cell=>{
      const value=metricAmount(cell);
      return value!==null&&!new Decimal(value).isZero();
    });
    if(row.kind==="section"||row.structural||row.always||keep.has(row.id)||hasAmount||rows.some(child=>child.parent===row.id&&visible.has(child.id)))visible.add(row.id);
  }
  return rows.filter(row=>visible.has(row.id));
}
