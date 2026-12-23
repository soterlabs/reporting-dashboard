import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import Decimal from "decimal.js";
import { metricAmount, validateStatement } from "./financial.ts";
import { withPrimeExpenses } from "./spark-expenses.ts";
const D=Decimal.clone({precision:150});
const read=(name:string)=>JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/${name}.json.gz`,import.meta.url))).toString());

test("reviewed ETH presentation removes principal FX while preserving Jan–Oct net revenue and source evidence",()=>{
 const before=validateStatement(read("spark-review-baseline"),"spark",2026);
 const after=validateStatement(read("spark-november-review"),"spark",2026);
 assert.equal(after.policy_version,"prime-management.spark-reviewed.v3.11");
 for(const period of after.periods.slice(0,10)){
  const amount=(r:typeof after,id:string)=>metricAmount(r.lines.find(l=>l.id===id)!.values[period.key])!;
  assert.ok(new D(amount(after,"statement.net_revenue")).minus(amount(before,"statement.net_revenue")).abs().lte("1e-18"));
 }
 const hidden=new Set(["gains.sparklend_nonstable","funding.savings.revaluation","rewards.unattributed_sparklend_receipts","statement.family.other_reviewed_vaults"]);
 assert.ok(after.statement_rows!.every(row=>!hidden.has(row.metric_id || "")));
 const ids=new Set(after.statement_rows!.map(row=>row.id));
 assert.ok(after.statement_rows!.every(row=>row.parent===null || ids.has(row.parent)));
 assert.ok(after.lines.find(l=>l.id==="funding.savings")!.components!.every(c=>c.id!=="funding.savings.revaluation"));
 assert.ok(after.lines.some(l=>l.id==="revaluation.savings_liabilities")); // Audit evidence retained.
});

test("grant-date SPK compensation feeds expenses and net income once; MTD is prorated and futures stay blank",()=>{
 const original=validateStatement(read("spark-review-baseline"),"spark",2026);
 const reviewed=validateStatement(read("spark-november-review"),"spark",2026);
 const before=withPrimeExpenses("spark",2026,original,undefined,undefined,undefined,"2026-10-31")!;
 const after=withPrimeExpenses("spark",2026,reviewed,undefined,undefined,undefined,"2026-10-31")!;
 const amount=(r:typeof after,id:string,m:string)=>metricAmount(r.lines.find(l=>l.id===id)!.values[m]);
 for(let n=1;n<=10;n++){
  const month=`2026-${String(n).padStart(2,"0")}`;
  assert.equal(amount(after,"expenses.compensation.spk",month),"1627925");
  assert.ok(new D(amount(after,"expenses.total",month)!).minus(amount(before,"expenses.total",month)!).eq("1627925"));
  assert.ok(new D(amount(before,"dashboard.net_income",month)!).minus(amount(after,"dashboard.net_income",month)!).minus("1627925").abs().lte("1e-18"));
 }
 const comp=reviewed.lines.find(l=>l.id==="expenses.compensation.spk")!;
 const days=Number(reviewed.as_of.slice(-2));
 assert.ok(new D(metricAmount(comp.values["2026-11"])!).minus(new D("1627925").times(days).div(30)).abs().lte("1e-18"));
 assert.equal(comp.values["2026-12"].status,"future");
 assert.equal(metricAmount(after.lines.find(l=>l.id===comp.id)!.total),"16279250");
 assert.equal(amount(after,"dashboard.net_income","2026-11"),null);
});

test("the reviewed duplicate settlement charge accepts policy provenance", () => {
  const doc = read("spark-november-review");
  const source = doc.lines.find((line: {id: string}) => line.id === "revaluation.free_eth");
  const policyCell = {
    ...source.values["2026-01"],
    value: "0", known_value: null, status: "available", recognition: "accrual",
    basis: "approved_D258_duplicate_charge_by_earning_month",
    source_paths: ["accounting-reference:D-258", "a".repeat(64)],
  };
  delete policyCell.source_ref;
  delete policyCell.source_refs;
  const charge = {
    id: "funding.sky.duplicate_settlement_charge",
    label: "Unrefunded duplicate settlement charge",
    values: {
      ...Object.fromEntries(doc.periods.map(({key, state}: {key: string, state: string}) => [
        key, {...policyCell, value: null, status: state === "future" ? "future" : "unavailable"},
      ])),
      "2026-01": policyCell,
    },
    total: {...policyCell, value: null, known_value: "0", status: "partial"},
  };
  doc.lines.push(charge);
  assert.equal(metricAmount(validateStatement(doc, "spark", 2026).lines.at(-1)!.values["2026-01"]), "0");
  policyCell.source_paths[0] = "unrelated-policy";
  assert.throws(() => validateStatement(doc, "spark", 2026), /policy evidence/);
});

test("the settlement re-run left out of the Base rate (D-291) accepts its decision's provenance", () => {
  const doc = read("spark-november-review");
  const source = doc.lines.find((line: {id: string}) => line.id === "revaluation.free_eth");
  const policyCell = {
    ...source.values["2026-06"],
    value: "-53607.89", known_value: null, status: "available", recognition: "accrual",
    basis: "approved_D291_rerun_excluded_by_earning_month",
    source_paths: ["accounting-reference:D-291", "b".repeat(64)],
  };
  delete policyCell.source_ref;
  delete policyCell.source_refs;
  doc.lines.push({
    id: "funding.sky.rerun_after_settlement",
    label: "Re-run after settlement, left out",
    values: {
      ...Object.fromEntries(doc.periods.map(({key, state}: {key: string, state: string}) => [
        key, {...policyCell, value: null, status: state === "future" ? "future" : "unavailable"},
      ])),
      "2026-06": policyCell,
    },
    total: {...policyCell, value: null, known_value: "-53607.89", status: "partial"},
  });
  assert.equal(metricAmount(validateStatement(doc, "spark", 2026).lines.at(-1)!.values["2026-06"]), "-53607.89");
  policyCell.source_paths[0] = "accounting-reference:D-258";
  assert.throws(() => validateStatement(doc, "spark", 2026), /policy evidence/);
});

test("the Sheet's Other income rows (D-259, D-284, D-028, D-308) accept their decisions' provenance", () => {
  const doc = read("spark-november-review");
  const source = doc.lines.find((line: {id: string}) => line.id === "revaluation.free_eth");
  const rows: [string, string, string][] = [
    ["other_income.unidentified_receipts", "accounting-reference:D-259", "receipt"],
    ["other_income.stablecoin_swaps", "accounting-reference:D-284", "accrual"],
    ["other_income.other_interest", "accounting-reference:D-028", "accrual"],
    ["revaluation.ops_reserves_interest", "accounting-reference:D-308", "accrual"],
  ];
  const cells = rows.map(([id, decision, recognition]) => {
    const cell = {
      ...source.values["2026-07"],
      value: "10750", known_value: null, status: "available", recognition,
      basis: "approved_sheet_other_income_by_month",
      source_paths: [decision, "c".repeat(64)],
    };
    delete cell.source_ref;
    delete cell.source_refs;
    doc.lines.push({
      id, label: id,
      values: {
        ...Object.fromEntries(doc.periods.map(({key, state}: {key: string, state: string}) => [
          key, {...cell, value: state === "future" ? null : "0", status: state === "future" ? "future" : "available"},
        ])),
        "2026-07": cell,
      },
      total: {...cell, value: "10750"},
    });
    return cell;
  });
  const lines = validateStatement(doc, "spark", 2026).lines;
  for (const [id] of rows) assert.equal(metricAmount(lines.find((l) => l.id === id)!.values["2026-07"]), "10750");
  // A receipt is not an accrual, and an accrual is not a receipt.
  cells[0].recognition = "accrual";
  assert.throws(() => validateStatement(doc, "spark", 2026), /policy evidence/);
  cells[0].recognition = "receipt";
  cells[1].source_paths[0] = "accounting-reference:D-259";
  assert.throws(() => validateStatement(doc, "spark", 2026), /policy evidence/);
});

test("the Sheet's allocation revenue rows (D-056, D-047, D-063) accept their decisions' provenance", () => {
  const doc = read("spark-november-review");
  const source = doc.lines.find((line: {id: string}) => line.id === "revaluation.free_eth");
  const rows: [string, string][] = [
    ["investment.susdc", "accounting-reference:D-056"],
    ["investment.morpho.xlayer_blue_chip_usdc", "accounting-reference:D-047"],
    ["investment.amm.uniswap_v4.usdt_usds_uncharged", "accounting-reference:D-063"],
  ];
  const cells = rows.map(([id, decision]) => {
    const cell = {
      ...source.values["2026-10"],
      value: "153236.93", known_value: null, status: "available", recognition: "accrual",
      basis: "approved_sheet_allocations_by_month",
      source_paths: [decision, "d".repeat(64)],
    };
    delete cell.source_ref;
    delete cell.source_refs;
    doc.lines.push({
      id, label: id,
      values: {
        ...Object.fromEntries(doc.periods.map(({key, state}: {key: string, state: string}) => [
          key, {...cell, value: state === "future" ? null : "0", status: state === "future" ? "future" : "available"},
        ])),
        "2026-10": cell,
      },
      total: {...cell},
    });
    return cell;
  });
  const lines = validateStatement(doc, "spark", 2026).lines;
  for (const [id] of rows) assert.equal(metricAmount(lines.find((l) => l.id === id)!.values["2026-10"]), "153236.93");
  cells[2].basis = "approved_sheet_other_income_by_month";
  assert.throws(() => validateStatement(doc, "spark", 2026), /policy evidence/);
});

test("Spark's compensation splits into cash and SPK, and the Adjusted block leaves own-token expenses out",()=>{
 const reviewed=validateStatement(read("spark-november-review"),"spark",2026);
 const r=withPrimeExpenses("spark",2026,reviewed,undefined,undefined,undefined,"2026-10-31")!;
 const rows=r.statement_rows!;
 const amount=(id:string,m:string)=>metricAmount(r.lines.find(l=>l.id===id)!.values[m]);
 assert.deepEqual(rows.filter(row=>row.parent==="expenses.compensation").map(row=>[row.label,row.metric_id]),
  [["Cash","dashboard.compensation_cash"],["Prime tokens","expenses.compensation.spk"]]);
 assert.deepEqual(rows.slice(rows.findIndex(row=>row.id==="adjusted")).map(row=>row.label),
  ["Adjusted: excludes Prime token expenses","Total expenses","Less: Prime token expenses","Compensation and benefits","Prime token incentives","Token liquidity and listing costs","Adjusted expenses","Adjusted net income"]);
 for(let n=1;n<=10;n++){
  const m=`2026-${String(n).padStart(2,"0")}`;
  // Cash plus SPK is the published compensation; the adjustment is the SPK, the own-token incentives and listing costs.
  assert.ok(new D(amount("dashboard.compensation_cash",m)!).plus(amount("expenses.compensation.spk",m)!).eq(amount("expenses.compensation",m)!));
  const less=new D(amount("expenses.compensation.spk",m)!).plus(amount("expenses.prime_token",m)!).plus(amount("expenses.liquidity",m)!).neg();
  assert.ok(less.eq(amount("dashboard.adjusted.less",m)!));
  assert.ok(new D(amount("expenses.total",m)!).plus(less).eq(amount("dashboard.adjusted.expenses",m)!));
  assert.ok(new D(amount("dashboard.net_income",m)!).minus(less).eq(amount("dashboard.adjusted.net_income",m)!));
 }
 // Net income stays unavailable where expenses are missing, and so does Adjusted net income.
 assert.equal(amount("dashboard.adjusted.net_income","2026-11"),null);
 // Every expense row is a Sheet row shown even when nil.
 assert.ok(rows.slice(rows.findIndex(row=>row.id==="expenses")+1).every(row=>row.kind==="section"||(row as {always?:boolean}).always===true));
});

test("an expense add-back alone cannot become adjusted net income", () => {
 const doc = validateStatement(read("spark-november-review"), "spark", 2026);
 const revenue = doc.lines.find(l => l.id === "statement.net_revenue")!;
 revenue.values["2026-01"] = { ...revenue.values["2026-01"], status: "unavailable", value: null, known_value: null };
 const report = withPrimeExpenses("spark", 2026, doc)!;
 const amount = (id: string) => metricAmount(report.lines.find(l => l.id === id)!.values["2026-01"]);
 assert.notEqual(amount("dashboard.adjusted.less"), null);
 assert.equal(amount("dashboard.adjusted.net_income"), null);
});
