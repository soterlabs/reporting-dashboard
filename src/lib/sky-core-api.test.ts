import assert from "node:assert/strict";
import test from "node:test";
import {
  skyCoreHash,
  validateSkyCoreReport,
  type SkyCoreLine,
  type SkyCoreMetric,
  type SkyCorePeriod,
  type SkyCoreReport,
} from "./sky-core-api.ts";

const AS_OF = "2026-12-10";
const revision = (month: number) => String(month).padStart(64, "0");
const source = (month: string) => ({
  month,
  document_hash: "b".repeat(64),
  computed_at: "2026-12-11T00:00:00Z",
  source: {
    snapshot: "sky-core-workbook.v1.json",
    snapshot_sha256: "c".repeat(64),
    workbook: "sky-core-financial-reporting.v1.xlsx",
    workbook_sha256: "d".repeat(64),
  },
});

const available = (value: string, quality: "supported" | "estimate" = "supported"): SkyCoreMetric => ({
  value, known_value: null, unit: "USD", status: "available", quality,
  recognition: null, basis: "operator_workbook", reason: null,
  source_refs: ["sky-core:Income Statement - Sky Core:A1"],
});
const missing = (reason: string, quality: SkyCoreMetric["quality"] = "supported"): SkyCoreMetric => ({
  value: null, known_value: null, unit: "USD", status: "unavailable", quality,
  recognition: null, basis: "operator_workbook", reason,
  source_refs: ["sky-core:Income Statement - Sky Core:A1"],
});
const absent: SkyCoreMetric = {
  value: null, known_value: null, unit: "USD", status: "unavailable", quality: null,
  recognition: null, basis: "operator_workbook", reason: "not_in_month_document",
  source_refs: [],
};
const future: SkyCoreMetric = {
  value: null, known_value: null, unit: "USD", status: "future", quality: null,
  recognition: null, basis: "operator_workbook", reason: null,
  source_refs: [],
};
const unpublished: SkyCoreMetric = {
  value: null, known_value: null, unit: "USD", status: "unavailable", quality: null,
  recognition: null, basis: "operator_workbook", reason: "not_published",
  source_refs: [],
};

const periods: SkyCorePeriod[] = Array.from({ length: 12 }, (_, index) => {
  const key = `2026-${String(index + 1).padStart(2, "0")}`;
  const monthEnd = new Date(Date.UTC(2026, index + 1, 0)).toISOString().slice(0, 10);
  const state = index === 11 ? "future" : index === 10 ? "partial" : "complete";
  return { key, state, month_end: monthEnd, revision: index === 11 ? null : revision(index + 1) };
});

// November is the workbook TBD month: an awaiting cell keeps the month
// partial and the flow total at its known sum.
function flowCells(value: string, novemberTbd: boolean): Record<string, SkyCoreMetric> {
  return Object.fromEntries(periods.map((p, i) => [
    p.key,
    i === 11 ? future
      : i === 10 && novemberTbd ? missing("awaiting_settlement_post")
      : available(value),
  ]));
}

function stockCells(value: string, novemberTbd = false): Record<string, SkyCoreMetric> {
  return flowCells(value, novemberTbd);
}

function ytdTotal(cells: Record<string, SkyCoreMetric>): SkyCoreMetric & { display: "YTD" } {
  const elapsed = periods.filter((p, i) => i < 11);
  const known = elapsed.filter((p) => cells[p.key].status === "available");
  const sum = known.reduce((s, p) => s + Number(cells[p.key].value), 0);
  if (known.length === elapsed.length)
    return { display: "YTD", ...available(String(sum)) };
  if (known.length)
    return { display: "YTD", value: null, known_value: String(sum), unit: "USD", status: "partial", quality: null, recognition: null, basis: "operator_workbook", reason: "awaiting_settlement_post", source_refs: [] };
  return { display: "YTD", ...unpublished };
}

function latestTotal(cells: Record<string, SkyCoreMetric>): SkyCoreMetric & { display: "Latest" } {
  let latest: SkyCoreMetric | null = null;
  for (const p of periods) if (cells[p.key].status === "available") latest = cells[p.key];
  return { display: "Latest", ...(latest ?? unpublished) };
}

function finish(kind: SkyCoreReport["kind"], lines: SkyCoreLine[], memos?: SkyCoreLine[], controls?: SkyCoreReport["controls"]): SkyCoreReport {
  const doc: SkyCoreReport = {
    schema_version: "sky-core-report.v1",
    perimeter: "sky-core",
    basis: "operator_workbook",
    kind,
    statement: kind === "income" ? "income-statement" : kind === "balance" ? "balance-sheet" : "cash-flow",
    year: 2026,
    policy_version: "sky-core.statements.v1",
    as_of: AS_OF,
    periods,
    lines,
    statement_rows: lines.map(({ id, label, parent, depth, kind: lineKind }) => ({ id, label, parent, depth, kind: lineKind })),
    source_manifest: Object.fromEntries(
      periods.filter((p) => p.revision).map((p) => [p.revision!, source(p.key)]),
    ),
    quality_note: "quality: estimate marks the workbook's red-font cells",
    selection: "",
    report_hash: "",
  };
  if (memos) doc.memos = memos;
  if (controls) doc.controls = controls;
  doc.selection = Buffer.from(
    JSON.stringify({
      perimeter: "sky-core", year: 2026, as_of: AS_OF,
      policy_version: "sky-core.statements.v1", kind,
      revisions: periods.map((p) => p.revision),
    }),
  ).toString("base64url");
  const { report_hash: _hash, ...body } = doc;
  doc.report_hash = skyCoreHash(body);
  return doc;
}

const line = (id: string, label: string, kind: SkyCoreLine["kind"], parent: string | null, depth: number, cells: Record<string, SkyCoreMetric>, region = "statement", components: string[] = []): SkyCoreLine => ({
  id, label, kind, parent, depth, region, components, notes: [], values: cells, total: ytdTotal(cells),
});

const sectionCells = () => Object.fromEntries(periods.map((p, i) => [p.key, i === 11 ? future : absent]));

function incomeFixture(): SkyCoreReport {
  const section = line("income.revenue", "Revenue", "section", null, 0, sectionCells());
  const otherIncome = line("income.revenue.other_income", "Other income", "leaf", "income.revenue", 1, flowCells("10", true));
  const noninterest = line("income.noninterest_revenue", "Noninterest revenue", "subtotal", null, 0, flowCells("10", true), "statement", ["income.revenue.other_income"]);
  const netRevenue = line("income.total_net_revenue", "Total net revenue", "total", null, 0, flowCells("12", false));
  const netIncome = line("income.net_income", "Net income", "total", null, 0, flowCells("8", false));
  return finish("income", [section, otherIncome, noninterest, netRevenue, netIncome]);
}

function balanceFixture(): SkyCoreReport {
  const stock = (id: string, label: string, kind: SkyCoreLine["kind"], parent: string | null, depth: number, cells: Record<string, SkyCoreMetric>, components: string[] = []) =>
    ({ ...line(id, label, kind, parent, depth, cells, "statement", components), total: latestTotal(cells) });
  const section = { ...line("balance.assets", "Assets", "section", null, 0, sectionCells()), total: latestTotal(sectionCells()) };
  const cash = stock("balance.assets.cash", "Cash", "subtotal", "balance.assets", 1, stockCells("300"), ["balance.assets.cash.wallets"]);
  const wallets = stock("balance.assets.cash.wallets", "Other Sky wallets", "leaf", "balance.assets.cash", 2, stockCells("300", true));
  const totalAssets = stock("balance.total_assets", "Total assets", "total", null, 0, stockCells("1000"));
  const totalLiabilitiesEquity = stock("balance.total_liabilities_and_equity", "Total liabilities and equity", "total", null, 0, stockCells("990"));
  const totalEquity = stock("balance.total_equity", "Total equity", "total", null, 0, stockCells("500"));
  const ofWhich = stock("balance.total_equity.of_which_backstop_capital", "Of which: backstop capital", "of_which", "balance.total_equity", 1, stockCells("500"));
  const lines = [section, cash, wallets, totalAssets, totalLiabilitiesEquity, totalEquity, ofWhich];

  const memoSection = { ...line("balance.memo.stablecoins", "Stablecoins in issue (not part of the balance sheet)", "section", null, 0, sectionCells(), "memo"), total: latestTotal(sectionCells()) };
  const tokensCells = Object.fromEntries(periods.map((p, i) => [p.key, i === 11 ? future : { ...available("4592767675.04"), unit: "tokens" as const }]));
  const tokens = { ...line("balance.memo.spk_held_tokens", "SPK held (tokens)", "memo", "balance.memo.stablecoins", 1, tokensCells, "memo"), total: { ...tokensCells["2026-11"], display: "Latest" as const } };
  const priceCells = Object.fromEntries(periods.map((p, i) => [p.key, i === 11 ? future : { ...available("0.01225750919", "estimate"), unit: "usd_per_token" as const }]));
  const price = { ...line("balance.memo.spk_price", "SPK price", "memo", "balance.memo.stablecoins", 1, priceCells, "memo"), total: { ...priceCells["2026-11"], display: "Latest" as const } };

  const controls: SkyCoreReport["controls"] = periods.map((p) => {
    if (!p.revision) return { month: p.key, state: p.state };
    return {
      month: p.key, state: p.state, gap: "10", gap_pct: "0.02", status: "okay" as const,
      workbook: { "balance.control.total_assets_less_total_liabilities_and_equity": "10" },
    };
  });
  return finish("balance", lines, [memoSection, tokens, price], controls);
}

const rehash = (doc: SkyCoreReport) => {
  const { report_hash: _hash, ...body } = doc;
  doc.report_hash = skyCoreHash(body);
  return doc;
};

test("Sky income validates with workbook TBD months kept at their known YTD total", () => {
  const income = validateSkyCoreReport(incomeFixture(), "income", 2026);
  const tbdLine = income.lines.find((l) => l.id === "income.revenue.other_income")!;
  assert.equal(tbdLine.values["2026-11"].status, "unavailable");
  assert.equal(tbdLine.total.status, "partial");
  assert.equal(tbdLine.total.known_value, "100");
  assert.equal(income.lines.find((l) => l.id === "income.total_net_revenue")!.total.value, "132");
  assert.equal(income.periods[10].state, "partial");
  assert.equal(income.periods[11].state, "future");
});

test("Sky balance validates Latest stocks, memos and recomputed Check 1 controls", () => {
  const balance = validateSkyCoreReport(balanceFixture(), "balance", 2026);
  assert.equal(balance.lines.find((l) => l.id === "balance.total_assets")!.total.value, "1000");
  // The November TBD wallet keeps its Latest stock at October, never a sum.
  assert.equal(balance.lines.find((l) => l.id === "balance.assets.cash.wallets")!.total.value, "300");
  assert.equal(balance.memos!.find((l) => l.id === "balance.memo.spk_price")!.total.unit, "usd_per_token");
  assert.equal(balance.memos!.find((l) => l.id === "balance.memo.spk_held_tokens")!.total.unit, "tokens");
  const november = balance.controls!.find((c) => c.month === "2026-11")!;
  assert.equal(november.status, "okay");
  assert.equal(balance.controls!.find((c) => c.month === "2026-12")!.status, undefined);
});

test("Sky validators reject tampered hashes, wrong kinds, summed stocks, control drift and stray memos", () => {
  const tampered = incomeFixture();
  tampered.lines.find((l) => l.id === "income.net_income")!.values["2026-01"].value = "999";
  assert.throws(() => validateSkyCoreReport(tampered, "income", 2026));
  rehash(tampered);
  assert.throws(() => validateSkyCoreReport(tampered, "income", 2026));

  assert.throws(() => validateSkyCoreReport(incomeFixture(), "balance", 2026));

  const summed = balanceFixture();
  summed.lines.find((l) => l.id === "balance.total_assets")!.total.value = "3000";
  rehash(summed);
  assert.throws(() => validateSkyCoreReport(summed, "balance", 2026));

  const drift = balanceFixture();
  drift.controls!.find((c) => c.month === "2026-11")!.gap = "55";
  rehash(drift);
  assert.throws(() => validateSkyCoreReport(drift, "balance", 2026));

  const clean = balanceFixture();
  // A value in a future month is a forecast the contract forbids.
  clean.lines.find((l) => l.id === "balance.assets.cash.wallets")!.values["2026-12"] = available("300");
  rehash(clean);
  assert.throws(() => validateSkyCoreReport(clean, "balance", 2026), /future values/);

  const withMemos = incomeFixture();
  withMemos.memos = [];
  rehash(withMemos);
  assert.throws(() => validateSkyCoreReport(withMemos, "income", 2026), /memos/);

  assert.throws(() => validateSkyCoreReport(balanceFixture(), "balance", 2026, "not-the-selection"));
});

test("an unpublished closed month prevents a complete YTD", () => {
  const doc = structuredClone(incomeFixture());
  const first = doc.periods[0];
  delete doc.source_manifest[first.revision!];
  first.revision = null;
  first.state = "unavailable";
  const pin = JSON.parse(Buffer.from(doc.selection, "base64url").toString());
  pin.revisions[0] = null;
  doc.selection = Buffer.from(JSON.stringify(pin)).toString("base64url");
  for (const row of doc.lines) {
    row.values[first.key] = unpublished;
    row.total = ytdTotal(row.values);
  }
  validateSkyCoreReport(rehash(doc), "income", 2026);
  const total = doc.lines.find((row) => row.id === "income.net_income")!.total;
  total.value = total.known_value;
  total.known_value = null;
  total.status = "available";
  total.reason = null;
  total.source_refs = ["sky-core:Income Statement - Sky Core:A1"];
  assert.throws(() => validateSkyCoreReport(rehash(doc), "income", 2026), /annual total/);
});

// Cash flow: flows with YTD totals, and Check 1 recomputed by the API as the
// four balances' change (workbook control cells) less the net increase.
function cashFlowFixture(): SkyCoreReport {
  const net = line("cashflow.net_increase_decrease_in_capital_and_stablecoin_balances", "Net increase (decrease) in capital and stablecoin balances", "subtotal", null, 0, flowCells("40", false));
  // November stays partial through one awaiting operating cell.
  const operating = line("cashflow.net_cash_from_operating_activities", "Net cash from operating activities", "subtotal", null, 0, flowCells("40", true));
  const check = line("cashflow.control.check_1_balances_not_part_of_the_cash_flow_statement", "Check 1: balances (not part of the cash flow statement)", "section", null, 0, sectionCells(), "control");
  check.total = { display: "YTD", ...unpublished };
  const controls = periods.map((p, i) => {
    if (!p.revision) return { month: p.key, state: p.state };
    const begin = 1000 + 40 * i;
    return {
      month: p.key, state: p.state, gap: "1", gap_pct: String(1 / (begin + 41)), status: "good" as const,
      workbook: {
        "cashflow.control.balances_beginning_of_period": String(begin),
        "cashflow.control.balances_end_of_period": String(begin + 41),
      },
    };
  });
  return finish("cash_flow", [operating, net, check], undefined, controls);
}

test("Sky cash flow validates YTD flows and its recomputed Check 1", () => {
  const cash = validateSkyCoreReport(cashFlowFixture(), "cash_flow", 2026);
  assert.equal(cash.statement, "cash-flow");
  assert.equal(cash.lines[1].total.display, "YTD");
  assert.equal(cash.lines[1].total.value, "440");
  assert.equal(cash.controls!.find((c) => c.month === "2026-11")!.status, "good");

  const drift = cashFlowFixture();
  drift.controls!.find((c) => c.month === "2026-11")!.gap = "7";
  assert.throws(() => validateSkyCoreReport(rehash(drift), "cash_flow", 2026), /control gap/);

  const latest = cashFlowFixture();
  latest.lines[1].total.display = "Latest" as "YTD";
  assert.throws(() => validateSkyCoreReport(rehash(latest), "cash_flow", 2026), /total display/);

  assert.throws(() => validateSkyCoreReport(cashFlowFixture(), "income", 2026));
});
