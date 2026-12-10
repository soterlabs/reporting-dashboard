/** Validate per-prime frozen reports without relaxing legacy Spark policies. */
import {createHash} from "node:crypto";
import Decimal from "decimal.js";
import type {Prime} from "./reporting.ts";
import type {Metric} from "./financial.ts";

export const ENTITY_PRIMES = ["grove", "skybase", "keel", "osero", "obex"] as const;
export type EntityPolicy = `${(typeof ENTITY_PRIMES)[number]}-entity.events.v1`;
export const entityPrime = (prime:Prime) => (ENTITY_PRIMES as readonly string[]).includes(prime);
export const entityPolicy = (prime:Prime) => `${prime}-entity.events.v1`;
const D=Decimal.clone({precision:100,rounding:Decimal.ROUND_HALF_EVEN});
const hash=(v:unknown)=>typeof v==="string" && /^[a-f0-9]{64}$/.test(v);
const check=(v:unknown,message:string)=>{if(!v)throw Error(`Invalid entity reporting: ${message}`);};
function canonical(v:unknown):string {
 if(Array.isArray(v))return `[${v.map(canonical).join(", ")}]`;
 if(v&&typeof v==="object")return `{${Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>`${canonical(k)}: ${canonical(x)}`).join(", ")}}`;
 return JSON.stringify(v).replace(/[\u007f-\uffff]/g,c=>`\\u${c.charCodeAt(0).toString(16).padStart(4,"0")}`);
}
export const entityHash=(value:unknown)=>createHash("sha256").update(canonical(value)).digest("hex");
type Period={key:string;state:"complete"|"partial"|"future";expected_cutoff:string|null;actual_cutoff:string|null;revision:string|null;stale:boolean};
type Line={id:string;label:string;parent:string|null;depth:number;kind:string|null;aggregation:"sum"|"first"|"last"|"leaf"|"subtotal";annual_aggregation?:"sum"|"first"|"last";check:boolean;components?:{id:string;sign:1|-1}[];values:Record<string,Metric>;total:Metric};
type Report={schema_version:string;policy_version:string;prime:Prime;year:number;as_of:string;selection:string;report_hash:string;entity_reporting:true;business_model?:"demand_only";totals_through?:string|null;periods:Period[];lines:Line[];statement_rows?:{id:string;label:string;parent:string|null;depth:number;kind:string|null;metric_id:string|null}[];source_manifest:Record<string,{cutoff:string;document_hash:string;code_version:string}>};
const amount=(c:Metric)=>c.value??c.known_value;
function metric(c:Metric){
 const applicability=(c as Metric&{applicability?:string}).applicability;
 check(applicability===undefined||applicability==="not_applicable"&&c.status==="unavailable"&&c.value===null&&c.known_value===null,"inactive metric");
 check(c&&["available","partial","unavailable","future"].includes(c.status)&&c.unit==="USD"&&["supported","estimate"].includes(c.quality||"")&&Array.isArray(c.source_paths),"metric metadata");
 for(const v of [c.value,c.known_value])check(v===null||typeof v==="string"&&/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(v)&&new D(v).isFinite(),"decimal");
 check(c.status==="available"?c.value!==null&&c.known_value===null:c.status==="partial"?c.value===null&&c.known_value!==null:c.value===null&&c.known_value===null,"amount/coverage");
}
function sum(cells:Metric[],signs?:number[]){
 const known=cells.map((c,i)=>({c,i})).filter(({c})=>amount(c)!==null);
 return {value:known.length?known.reduce((s,{c,i})=>s.plus(new D(amount(c)!).times(signs?.[i]??1)),new D(0)).toString():null,
 status:cells.length&&cells.every(c=>c.status==="available")?"available":known.length?"partial":"unavailable"};
}
function equal(c:Metric,expected:ReturnType<typeof sum>){
 check(c.status===expected.status && (amount(c)===null ? expected.value===null : expected.value!==null&&new D(amount(c)!).minus(expected.value).abs().lte("1e-18")),"subtotal arithmetic/coverage");
}
export function validateEntityReport(input:unknown,prime:Prime,year:number,kind:"income"|"cash"|"balance",revision?:string,publicationVerified=false):unknown {
 const r=input as Report;
 check(entityPrime(prime)&&r?.entity_reporting===true&&r.prime===prime&&r.year===year&&year===2026&&r.policy_version===entityPolicy(prime),"identity");
 if(prime==="skybase"||prime==="keel")check(r.business_model==="demand_only","business model");
 check(r.schema_version==={income:"3.0",cash:"cash-flow.v1",balance:"balance-sheet.v1"}[kind],"schema");
 check(/^2026-\d\d-\d\d$/.test(r.as_of)&&Number.isFinite(Date.parse(r.as_of))&&new Date(r.as_of+"T00:00:00Z").toISOString().slice(0,10)===r.as_of,"as-of");
 check(hash(r.report_hash)&&typeof r.selection==="string"&&(!revision||r.selection===revision),"selection/hash");
 const {report_hash:stored,...body}=r;check(publicationVerified||entityHash(body)===stored,"body hash");
 const selected=JSON.parse(Buffer.from(r.selection,"base64url").toString());
 check(Object.keys(selected).sort().join(",")==="as_of,kind,policy_version,prime,revisions,year"&&selected.prime===prime&&selected.year===year&&selected.kind===kind&&selected.as_of===r.as_of&&selected.policy_version===r.policy_version,"selection scope");
 check(Array.isArray(r.periods)&&r.periods.length===12&&Array.isArray(selected.revisions)&&selected.revisions.length===12&&Array.isArray(r.lines),"calendar/rows");
 if(kind==="income"&&r.business_model==="demand_only")check(!r.lines.some(l=>/^(investment|funding|gains)\./.test(l.id)),"demand-only perimeter");
 const byId=new Map(r.lines.map(l=>[l.id,l]));check(byId.size===r.lines.length,"duplicate row");
 if(r.statement_rows!==undefined){
  check(kind==="income"&&Array.isArray(r.statement_rows),"statement layout");
  const layout=new Map(r.statement_rows.map(l=>[l.id,l]));
  check(layout.size===r.statement_rows.length,"duplicate statement layout row");
  for(const l of r.statement_rows){
   check(typeof l.id==="string"&&typeof l.label==="string"&&Number.isInteger(l.depth)&&l.depth>=0&&[null,"section","subtotal","total"].includes(l.kind),"statement layout metadata");
   check(l.kind==="section"?l.metric_id===null:typeof l.metric_id==="string"&&byId.has(l.metric_id),"statement layout metric");
   if(l.parent)check(layout.has(l.parent)&&layout.get(l.parent)!.depth+1===l.depth,"statement layout hierarchy");
  }
  for(const id of ["statement.net_revenue","expenses.total","statement.net_income"])check(r.statement_rows.some(l=>l.metric_id===id),"statement layout totals");
 }
 const required={income:["statement.net_revenue","statement.noninterest_expense","statement.net_income"],cash:["net-income","net-operating","net-investing","net-financing","net-cash-change","opening-cash","measured-cash","reconciliation-gap"],balance:["assets.total","liabilities.total","equity.total","liabilities_equity.total"]}[kind];
 check(required.every(id=>byId.has(id)),"required statement rows");
 const refs=new Set<string>();
 for(const [i,p] of r.periods.entries()){
  const key=`${year}-${String(i+1).padStart(2,"0")}`,first=key+"-01",last=new Date(Date.UTC(year,i+1,0)).toISOString().slice(0,10);
  const state=first>r.as_of?"future":last>r.as_of?"partial":"complete",expected=state==="future"?null:state==="partial"?r.as_of:last;
  check(p.key===key&&p.state===state&&p.expected_cutoff===expected&&p.revision===selected.revisions[i]&&p.stale===Boolean(p.actual_cutoff&&expected&&p.actual_cutoff<expected),"calendar selection");
  if(p.revision){
   refs.add(p.revision);const source=r.source_manifest[p.revision];
   check(hash(p.revision)&&source&&hash(source.document_hash)&&source.cutoff===p.actual_cutoff&&p.actual_cutoff?.slice(0,7)===key&&expected&&p.actual_cutoff<=expected&&(kind==="income"||state!=="complete"||p.actual_cutoff===last),"source cutoff");
  }else check(p.actual_cutoff===null,"absent source");
  check(state!=="future"||p.revision===null,"future source");
 }
 check(Object.keys(r.source_manifest).sort().join(",")===[...refs].sort().join(","),"source perimeter");
 for(const l of r.lines){
  check(typeof l.id==="string"&&typeof l.label==="string"&&Number.isInteger(l.depth)&&l.depth>=0&&(kind==="income"?["leaf","subtotal"]:["sum","first","last"]).includes(l.aggregation),"row metadata");
  if(l.parent)check(byId.has(l.parent)&&byId.get(l.parent)!.depth+1===l.depth,"row hierarchy");
  check(Object.keys(l.values).sort().join(",")===r.periods.map(p=>p.key).sort().join(","),"row months");
  for(const p of r.periods){const c=l.values[p.key];metric(c);check(p.state!=="future"||c.status==="future","future metric");if(amount(c)!==null)check(p.revision&&c.source_ref===p.revision,"metric source");if(p.stale&&amount(c)!==null)check(c.status==="partial","stale coverage");}
  metric(l.total);
  let elapsed=r.periods.filter(p=>p.state!=="future");if(kind==="income"&&"totals_through" in r)elapsed=elapsed.filter(p=>r.totals_through&&p.expected_cutoff&&p.expected_cutoff<=r.totals_through);if(kind!=="income"&&l.aggregation==="first")elapsed=elapsed.slice(0,1);if(kind!=="income"&&l.aggregation==="last")elapsed=elapsed.slice(-1);
  const cells=elapsed.map(p=>l.values[p.key]).filter(c=>(c as Metric&{applicability?:string}).applicability!=="not_applicable");
  equal(l.total,sum(cells));
  if(l.components){
   check(l.components.every(t=>byId.has(t.id)&&[1,-1].includes(t.sign))&&new Set(l.components.map(t=>t.id)).size===l.components.length,"components");
   for(const p of r.periods.filter(p=>p.state!=="future")){const terms=l.components.filter(t=>(byId.get(t.id)!.values[p.key] as Metric&{applicability?:string}).applicability!=="not_applicable");equal(l.values[p.key],sum(terms.map(t=>byId.get(t.id)!.values[p.key]),terms.map(t=>t.sign)));}
  }
 }
 return r;
}
