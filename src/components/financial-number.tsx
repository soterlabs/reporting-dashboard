import { useId } from "react";
import { money } from "@/lib/reporting";
import {
  numberConfidence,
  numberMarkers,
  type ConfidenceContext,
  type Evidence,
} from "@/lib/number-confidence";

export function FinancialNumber({
  value,
  evidence,
  future,
  uncertainReason,
  detail,
  coverageLabel,
}: {
  value?: string | null;
  evidence?: Evidence | null;
  detail?: string;
  coverageLabel?: string;
} & ConfidenceContext) {
  const coverageId = useId();
  const { tone, reason } = numberConfidence(value, evidence, {
    future,
    uncertainReason,
  });
  const text = tone === "future" || evidence?.applicability === "not_applicable" ? "—" : money(value);
  const { incomplete, estimated } = numberMarkers(value, evidence, future);
  return (
    <span
      className="financial-number"
      data-tone={tone}
      title={[reason, detail].filter(Boolean).join(" · ")}
    >
      {text}
      <span className="number-basis"> — {reason}</span>
      {estimated && <sup aria-label="Estimated or provisional">*</sup>}
      {incomplete && coverageLabel && (
        <>
          <button
            type="button"
            className="number-coverage-marker"
            popoverTarget={coverageId}
            aria-label={`Incomplete amount · ${coverageLabel}`}
          >
            †
          </button>
          <span id={coverageId} popover="auto" tabIndex={0} className="number-coverage-detail">
            <strong>{coverageLabel}</strong>
            <span>{detail || "Some inputs are missing from this amount."}</span>
          </span>
        </>
      )}
    </span>
  );
}

export function FinancialLegend({ coverage = false }: { coverage?: boolean }) {
  return (
    <div className="number-legend" aria-label="Financial number notes">
      <span>{coverage && "† Incomplete amount · "}* Estimated or provisional · TBD unavailable</span>
    </div>
  );
}
