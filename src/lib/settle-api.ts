// settle-api requires a token on every route but /healthz. It is read
// server-side only and sent as a Bearer header; never expose it to the browser.
export function settleApiHeaders(extra: Record<string, string> = {}) {
  const token = process.env.SETTLE_API_TOKEN?.trim();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : { ...extra };
}
