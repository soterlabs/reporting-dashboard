// Display labels do not alter the retained API document or its source hash.
export function statementDisplayLabel(id: string, label: string) {
  return id === "net-cash-change" ? "Net increase in cash and stablecoin balances" : label;
}
