// Only the local Next development server may opt in.
export function localAccess(mode: string | undefined, setting: string | undefined) {
  return mode === "development" && setting === "all";
}
