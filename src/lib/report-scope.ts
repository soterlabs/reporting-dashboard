import type { PASSWORD_VERIFIERS } from "./password-verifiers.ts";
import type { Prime } from "./reporting.ts";

export type AccessScope = keyof typeof PASSWORD_VERIFIERS;
export type ReportSection = Prime | "sky-core";

export function canAccess(scope: AccessScope | null, section: ReportSection) {
  return scope === "all" || (section !== "sky-core" && scope === section);
}
