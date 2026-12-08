import type {CashFlowReport} from "./cash-flow-api.ts";
import type {StatementLine} from "./prime-reports.ts";
import {statementDisplayLabel} from "./statement-labels.ts";
import {nonemptyStatementRows} from "./statement-row-visibility.ts";

export function cashFlowStatementRows(doc:CashFlowReport,includeChecks=false):StatementLine[]{
  const lines=doc.lines.filter(row=>includeChecks||!row.check);
  const rows=lines.map(row=>({id:row.id,label:statementDisplayLabel(row.id,row.label),parent:row.parent||undefined,level:row.depth,kind:row.kind||undefined}));
  return nonemptyStatementRows(rows,doc.periods,row=>doc.lines.find(line=>line.id===row.id),new Set(lines.filter(row=>row.check).map(row=>row.id)));
}
