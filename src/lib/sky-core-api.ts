// Server-side validation of the Sky Core statement API contract. Sky Core is
// the protocol's own perimeter (operator workbook basis): a peer of the prime
// agents, not a prime — no prime parameter and its own selection token. Income
// and cash flow are flows (YTD totals); the balance sheet is stocks (Latest).
import { createHash } from "node:crypto";
import Decimal from "decimal.js";

export type SkyCoreKind = "income" | "balance" | "cash_flow";
export type SkyCoreStatus =
  | "available"
  | "unavailable"
  | "partial"
  | "future"
  | "not_applicable";
export type SkyCoreUnit = "USD" | "ratio" | "tokens" | "usd_per_token";
export type SkyCoreQuality = "supported" | "estimate";
export type SkyCoreLineKind =
  | "section"
  | "leaf"
  | "subtotal"
  | "total"
  | "of_which"
  | "memo"
  | "control";
export type SkyCorePeriodState =
  | "complete"
  | "partial"
  | "future"
  | "not_applicable"
  | "unavailable";

export interface SkyCorePeriod {
  key: string;
  state: SkyCorePeriodState;
  month_end: string;
  revision: string | null;
}

export interface SkyCoreMetric {
  value: string | null;
  known_value: string | null;
  unit: SkyCoreUnit;
  status: SkyCoreStatus;
  quality: SkyCoreQuality | null;
  recognition: string | null;
  basis: string;
  reason: string | null;
  source_refs: string[];
  bridge?: string;
}

export interface SkyCoreLine {
  id: string;
  label: string;
  parent: string | null;
  depth: number;
  kind: SkyCoreLineKind;
  region: string | null;
  components: string[];
  notes: string[];
  values: Record<string, SkyCoreMetric>;
  total: SkyCoreMetric & { display: "YTD" | "Latest" };
}

const lineKinds: SkyCoreLineKind[] = [
  "section",
  "leaf",
  "subtotal",
  "total",
  "of_which",
  "memo",
  "control",
];

export interface SkyCoreControl {
  month: string;
  state: SkyCorePeriodState;
  gap?: string;
  gap_pct?: string;
  status?: "good" | "okay" | "bad" | "n/a";
  workbook?: Record<string, string>;
}

export interface SkyCoreSourceEntry {
  month: string;
  document_hash: string;
  computed_at: string;
  source: Record<string, string>;
}

export interface SkyCoreReport {
  schema_version: "sky-core-report.v1";
  perimeter: "sky-core";
  basis: "operator_workbook";
  kind: SkyCoreKind;
  statement: "income-statement" | "balance-sheet" | "cash-flow";
  year: number;
  policy_version: "sky-core.statements.v1";
  as_of: string;
  periods: SkyCorePeriod[];
  lines: SkyCoreLine[];
  statement_rows: {
    id: string;
    label: string;
    parent: string | null;
    depth: number;
    kind: SkyCoreLineKind;
  }[];
  memos?: SkyCoreLine[];
  controls?: SkyCoreControl[];
  source_manifest: Record<string, SkyCoreSourceEntry>;
  quality_note: string;
  selection: string;
  report_hash: string;
}

// Python's annual projection sums available flow months with Decimal(prec=28).
// A higher-precision client sum can only drift far below a cent; compare with
// an absolute tolerance tighter than any displayed rounding.
const STATEMENT: Record<SkyCoreKind, SkyCoreReport["statement"]> = {
  income: "income-statement",
  balance: "balance-sheet",
  cash_flow: "cash-flow",
};

// Cash flow Check 1 inputs: the four balances the statement explains, at the
// month's start and end, and the statement's own net increase.
const CASH_FLOW_NET = "cashflow.net_increase_decrease_in_capital_and_stablecoin_balances";
const CASH_FLOW_BEGIN = "cashflow.control.balances_beginning_of_period";
const CASH_FLOW_END = "cashflow.control.balances_end_of_period";

const D = Decimal.clone({ precision: 100, rounding: Decimal.ROUND_HALF_EVEN });
const FLOW_TOLERANCE = "1e-9";
const hash = /^[a-f0-9]{64}$/;
const decimalString = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const statuses: SkyCoreStatus[] = [
  "available",
  "partial",
  "unavailable",
  "future",
  "not_applicable",
];

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(", ")}]`;
  if (v && typeof v === "object")
    return `{${Object.entries(v)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, x]) => `${canonical(k)}: ${canonical(x)}`)
      .join(", ")}}`;
  return JSON.stringify(v).replace(
    /[\u007f-\uffff]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

export const skyCoreHash = (value: unknown) =>
  createHash("sha256").update(canonical(value)).digest("hex");

const requireValue = (ok: unknown, message: string) => {
  if (!ok) throw new Error(`Invalid Sky Core report: ${message}`);
};

const monthKey = (year: number, index: number) =>
  `${year}-${String(index + 1).padStart(2, "0")}`;

const monthEnd = (key: string) =>
  new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10);

function metric(cell: unknown, where: string): SkyCoreMetric {
  const c = cell as SkyCoreMetric;
  requireValue(c && typeof c === "object", `${where} metric`);
  requireValue(statuses.includes(c.status), `${where} status`);
  requireValue(
    ["USD", "ratio", "tokens", "usd_per_token"].includes(c.unit),
    `${where} unit`,
  );
  requireValue(
    c.quality === null ||
      (typeof c.quality === "string" &&
        ["supported", "estimate"].includes(c.quality)),
    `${where} quality`,
  );
  requireValue(
    c.basis === "operator_workbook" &&
      (c.recognition === null || typeof c.recognition === "string") &&
      (c.reason === null || typeof c.reason === "string"),
    `${where} basis`,
  );
  requireValue(
    Array.isArray(c.source_refs) &&
      c.source_refs.every((r) => typeof r === "string" && r.length > 0),
    `${where} source refs`,
  );
  for (const v of [c.value, c.known_value])
    requireValue(
      v === null ||
        (typeof v === "string" &&
          decimalString.test(v) &&
          new D(v).isFinite()),
      `${where} decimal`,
    );
  requireValue(
    c.status === "available"
      ? c.value !== null && c.known_value === null && c.reason === null
      : c.status === "partial"
        ? c.value === null && c.known_value !== null && c.reason !== null
        : c.value === null && c.known_value === null,
    `${where} coverage`,
  );
  requireValue(
    c.status !== "available" || c.source_refs.length > 0,
    `${where} provenance`,
  );
  requireValue(
    c.bridge === undefined ||
      (typeof c.bridge === "string" &&
        decimalString.test(c.bridge) &&
        new D(c.bridge).isFinite()),
    `${where} bridge`,
  );
  return c;
}

function decodeSelection(token: unknown) {
  requireValue(
    typeof token === "string" && token.length > 0 && token.length <= 8192,
    "selection token",
  );
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      Buffer.from((token as string).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"),
    );
  } catch {
    requireValue(false, "selection encoding");
    throw new Error("unreachable");
  }
  const v = parsed as Record<string, unknown>;
  requireValue(
    v &&
      Object.keys(v).sort().join(",") ===
        "as_of,kind,perimeter,policy_version,revisions,year",
    "selection scope",
  );
  requireValue(
    v.perimeter === "sky-core" &&
      v.policy_version === "sky-core.statements.v1" &&
      typeof v.year === "number" &&
      typeof v.as_of === "string" &&
      typeof v.kind === "string",
    "selection identity",
  );
  requireValue(
    Array.isArray(v.revisions) &&
      v.revisions.length === 12 &&
      v.revisions.every(
        (r: unknown) => r === null || (typeof r === "string" && hash.test(r)),
      ),
    "selection revisions",
  );
  return v as {
    as_of: string;
    kind: string;
    perimeter: string;
    policy_version: string;
    revisions: (string | null)[];
    year: number;
  };
}

export function validateSkyCoreReport(
  value: unknown,
  kind: SkyCoreKind,
  year: number,
  revision?: string,
): SkyCoreReport {
  const doc = value as SkyCoreReport;
  requireValue(doc && typeof doc === "object", "document");
  requireValue(
    doc.schema_version === "sky-core-report.v1" &&
      doc.perimeter === "sky-core" &&
      doc.basis === "operator_workbook" &&
      doc.kind === kind &&
      doc.statement === STATEMENT[kind] &&
      doc.year === year &&
      doc.policy_version === "sky-core.statements.v1" &&
      typeof doc.quality_note === "string" &&
      doc.quality_note.length > 0,
    "identity",
  );
  requireValue(
    /^20\d\d-\d\d-\d\d$/.test(doc.as_of) &&
      new Date(doc.as_of + "T00:00:00Z").toISOString().slice(0, 10) ===
        doc.as_of,
    "as-of date",
  );
  requireValue(
    hash.test(doc.report_hash ?? "") &&
      (revision === undefined || doc.selection === revision),
    "selection/hash",
  );
  const { report_hash: stored, ...body } = doc;
  requireValue(skyCoreHash(body) === stored, "report hash");
  const selected = decodeSelection(doc.selection);
  requireValue(
    selected.as_of === doc.as_of &&
      selected.kind === kind &&
      selected.year === year,
    "selection identity",
  );

  requireValue(
    Array.isArray(doc.periods) && doc.periods.length === 12,
    "calendar",
  );
  const periods = doc.periods.map((p, index) => {
    const key = monthKey(year, index);
    const end = monthEnd(key);
    requireValue(
      p && p.key === key && p.month_end === end,
      "period calendar",
    );
    const state: SkyCorePeriodState = p.state;
    requireValue(
      [
        "complete",
        "partial",
        "future",
        "not_applicable",
        "unavailable",
      ].includes(state),
      "period state",
    );
    requireValue(p.revision === selected.revisions[index], "period revision");
    requireValue(
      (state === "future") === (end > doc.as_of),
      "period future state",
    );
    requireValue(
      state === "complete" || state === "partial"
        ? typeof p.revision === "string" && hash.test(p.revision)
        : p.revision === null,
      "period source",
    );
    return { key, end, index, state, revision: p.revision };
  });

  requireValue(Array.isArray(doc.lines) && doc.lines.length > 0, "lines");
  requireValue(
    kind === "balance"
      ? Array.isArray(doc.memos)
      : doc.memos === undefined,
    "memos",
  );
  requireValue(
    kind === "income"
      ? doc.controls === undefined
      : Array.isArray(doc.controls),
    "controls",
  );
  const rows: SkyCoreLine[] =
    kind === "balance" ? [...doc.lines, ...doc.memos!] : doc.lines;
  const byId = new Map(rows.map((line) => [line.id, line]));
  requireValue(byId.size === rows.length, "duplicate rows");

  // A published month is "partial" exactly when the workbook still shows TBD
  // cells; rows that only later documents introduce stay unavailable without
  // affecting the month state.
  const awaiting = new Array(12).fill(0) as number[];
  const seen = new Set<string>();
  for (const line of rows) {
    const where = `row ${line?.id}`;
    requireValue(
      typeof line?.id === "string" &&
        typeof line.label === "string" &&
        Number.isInteger(line.depth) &&
        line.depth >= 0 &&
        lineKinds.includes(line.kind) &&
        (line.region === null || typeof line.region === "string"),
      `${where} metadata`,
    );
    // Primes financial-statement hierarchy rule: parentless rows may sit at
    // any depth (flat section, subtotal and total rows whose components sit
    // above them); parented rows nest exactly one level under a parent seen
    // earlier in preorder.
    requireValue(
      line.parent === null ||
        (seen.has(line.parent) &&
          line.depth === byId.get(line.parent)!.depth + 1),
      `${where} hierarchy`,
    );
    seen.add(line.id);
    requireValue(
      Array.isArray(line.components) &&
        new Set(line.components).size === line.components.length &&
        line.components.every((id) => id !== line.id && byId.has(id)),
      `${where} components`,
    );
    requireValue(
      Array.isArray(line.notes) &&
        line.notes.every((note) => typeof note === "string"),
      `${where} notes`,
    );
    requireValue(
      Object.keys(line.values ?? {}).length === 12 &&
        periods.every((p) => line.values[p.key] !== undefined),
      `${where} months`,
    );
    for (const p of periods) {
      const cell = metric(line.values[p.key], `${where} ${p.key}`);
      if (p.state === "future")
        requireValue(cell.status === "future", `${where} future values`);
      if (p.state === "not_applicable")
        requireValue(
          cell.status === "not_applicable" && cell.reason === "pre_inception",
          `${where} pre-inception values`,
        );
      if (p.state === "unavailable")
        requireValue(
          cell.status === "unavailable" && cell.reason === "not_published",
          `${where} unpublished values`,
        );
      if (p.state === "complete" || p.state === "partial") {
        requireValue(
          cell.status === "available" || cell.status === "unavailable",
          `${where} published values`,
        );
        if (
          cell.status === "unavailable" &&
          cell.reason === "awaiting_settlement_post"
        )
          awaiting[p.index]++;
      }
    }
    const total = metric(line.total, `${where} total`);
    requireValue(
      line.total.display === (kind === "balance" ? "Latest" : "YTD"),
      `${where} total display`,
    );
    if (kind !== "balance") {
      // Flows total as YTD over applicable months; missing months keep the
      // known sum instead of inventing a complete total.
      const applicable = periods.filter(
        (p) => p.state === "complete" || p.state === "partial" || p.state === "unavailable",
      );
      const available = applicable.filter(
        (p) => line.values[p.key].status === "available",
      );
      const sum = available.reduce(
        (s, p) => s.plus(line.values[p.key].value!),
        new D(0),
      );
      if (applicable.length && available.length === applicable.length)
        requireValue(
          total.status === "available" &&
            total.value !== null &&
            sum.minus(total.value).abs().lte(FLOW_TOLERANCE),
          `${where} annual total`,
        );
      else if (available.length)
        requireValue(
          total.status === "partial" &&
            total.known_value !== null &&
            sum.minus(total.known_value).abs().lte(FLOW_TOLERANCE),
          `${where} annual total`,
        );
      else
        requireValue(
          total.status === "unavailable",
          `${where} annual total`,
        );
    } else {
      // Stocks (balance sheet and memos) show the latest published cell; they
      // are never summed across periods.
      let latest: SkyCoreMetric | null = null;
      for (const p of periods)
        if (line.values[p.key].status === "available") latest = line.values[p.key];
      const { display: _display, ...totalMetric } = line.total;
      requireValue(
        latest
          ? canonical(totalMetric) === canonical(latest)
          : total.status === "unavailable" && total.reason === "not_published",
        `${where} latest stock`,
      );
    }
  }

  for (const p of periods) {
    if (p.state === "partial") requireValue(awaiting[p.index] > 0, "partial month");
    if (p.state === "complete")
      requireValue(awaiting[p.index] === 0, "complete month");
  }

  requireValue(
    Array.isArray(doc.statement_rows) &&
      doc.statement_rows.length === doc.lines.length &&
      doc.statement_rows.every(
        (r, i) =>
          r &&
          r.id === doc.lines[i].id &&
          r.label === doc.lines[i].label &&
          r.parent === doc.lines[i].parent &&
          r.depth === doc.lines[i].depth &&
          r.kind === doc.lines[i].kind,
      ),
    "statement layout",
  );

  const used = [
    ...new Set(
      periods
        .map((p) => p.revision)
        .filter((r): r is string => r !== null),
    ),
  ];
  requireValue(doc.source_manifest && typeof doc.source_manifest === "object", "source manifest");
  requireValue(
    Object.keys(doc.source_manifest).sort().join(",") ===
      used.slice().sort().join(","),
    "source perimeter",
  );
  for (const [revisionId, source] of Object.entries(doc.source_manifest)) {
    const period = periods.find((p) => p.revision === revisionId);
    requireValue(
      period &&
        source &&
        source.month === period.key &&
        hash.test(source.document_hash ?? "") &&
        typeof source.computed_at === "string" &&
        !Number.isNaN(Date.parse(source.computed_at)) &&
        source.source &&
        typeof source.source === "object" &&
        Object.values(source.source).every((v) => typeof v === "string"),
      "source identity",
    );
  }

  if (kind === "balance") {
    const assets = byId.get("balance.total_assets");
    const liabilitiesEquity = byId.get("balance.total_liabilities_and_equity");
    const equity = byId.get("balance.total_equity");
    requireValue(
      assets && liabilitiesEquity && equity,
      "control rows",
    );
    requireValue(
      doc.controls!.length === 12 &&
        doc.controls!.every(
          (c, i) =>
            c &&
            c.month === periods[i].key &&
            c.state === periods[i].state,
        ),
      "control calendar",
    );
    for (const control of doc.controls!) {
      const period = periods.find((p) => p.key === control.month)!;
      if (control.workbook !== undefined)
        requireValue(
          control.workbook &&
            typeof control.workbook === "object" &&
            Object.values(control.workbook).every((v) => typeof v === "string"),
          "workbook control cells",
        );
      if (period.revision === null) {
        // Months without a document carry no recomputed control at all.
        requireValue(
          control.gap === undefined &&
            control.gap_pct === undefined &&
            control.status === undefined &&
            control.workbook === undefined,
          "control coverage",
        );
        continue;
      }
      const a = assets!.values[control.month];
      const b = liabilitiesEquity!.values[control.month];
      const e = equity!.values[control.month];
      if (a.status === "available" && b.status === "available") {
        requireValue(
          control.gap !== undefined &&
            decimalString.test(control.gap) &&
            new D(control.gap)
              .minus(new D(a.value!))
              .plus(new D(b.value!))
              .abs()
              .lte(FLOW_TOLERANCE),
          "control gap",
        );
        if (
          e.status === "available" &&
          e.value !== null &&
          !new D(e.value).isZero()
        ) {
          const ratio = new D(control.gap!).abs().div(new D(e.value));
          requireValue(
            control.gap_pct !== undefined &&
              decimalString.test(control.gap_pct!) &&
              new D(control.gap_pct!)
                .minus(ratio)
                .abs()
                .lte(ratio.abs().times("1e-9").plus(FLOW_TOLERANCE)),
            "control ratio",
          );
          const reported = new D(control.gap_pct!);
          const expected = reported.lte(new D("0.01"))
            ? "good"
            : reported.lt(new D("0.03"))
              ? "okay"
              : "bad";
          requireValue(control.status === expected, "control status");
        } else {
          requireValue(
            control.status === "n/a" && control.gap_pct === undefined,
            "control status",
          );
        }
      } else {
        requireValue(
          control.status === "n/a" &&
            control.gap === undefined &&
            control.gap_pct === undefined,
          "control coverage",
        );
      }
    }
  }

  if (kind === "cash_flow") {
    const net = byId.get(CASH_FLOW_NET);
    requireValue(net, "control rows");
    requireValue(
      doc.controls!.length === 12 &&
        doc.controls!.every(
          (c, i) => c && c.month === periods[i].key && c.state === periods[i].state,
        ),
      "control calendar",
    );
    for (const control of doc.controls!) {
      const period = periods.find((p) => p.key === control.month)!;
      if (control.workbook !== undefined)
        requireValue(
          control.workbook &&
            typeof control.workbook === "object" &&
            Object.values(control.workbook).every((v) => typeof v === "string"),
          "workbook control cells",
        );
      if (period.revision === null) {
        requireValue(
          control.gap === undefined &&
            control.gap_pct === undefined &&
            control.status === undefined &&
            control.workbook === undefined,
          "control coverage",
        );
        continue;
      }
      // Recomputed by the API: the balances' change less the statement's net
      // increase, over the end-of-period balance.
      const begin = control.workbook?.[CASH_FLOW_BEGIN];
      const end = control.workbook?.[CASH_FLOW_END];
      const n = net!.values[control.month];
      if (
        begin !== undefined && decimalString.test(begin) &&
        end !== undefined && decimalString.test(end) &&
        n.status === "available"
      ) {
        const gap = new D(end).minus(begin).minus(n.value!);
        requireValue(
          control.gap !== undefined &&
            decimalString.test(control.gap) &&
            new D(control.gap).minus(gap).abs().lte(FLOW_TOLERANCE),
          "control gap",
        );
        if (!new D(end).isZero()) {
          const ratio = gap.abs().div(new D(end).abs());
          requireValue(
            control.gap_pct !== undefined &&
              decimalString.test(control.gap_pct) &&
              new D(control.gap_pct)
                .minus(ratio)
                .abs()
                .lte(ratio.times("1e-9").plus(FLOW_TOLERANCE)),
            "control ratio",
          );
          const reported = new D(control.gap_pct!);
          const expected = reported.lte(new D("0.01"))
            ? "good"
            : reported.lt(new D("0.03"))
              ? "okay"
              : "bad";
          requireValue(control.status === expected, "control status");
        } else {
          requireValue(
            control.status === "n/a" && control.gap_pct === undefined,
            "control status",
          );
        }
      } else {
        requireValue(
          control.status === "n/a" &&
            control.gap === undefined &&
            control.gap_pct === undefined,
          "control coverage",
        );
      }
    }
  }
  return doc;
}
