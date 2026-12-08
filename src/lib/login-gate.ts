import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Dashboard password gate, the same scheme as sky-governance-watch. The password
// comes from DASHBOARD_PASSWORD; the session cookie is an HMAC of a fixed label
// keyed by the password, so rotating the password signs every session out. A
// Basic-auth header with the password also works (curl -u x:$DASHBOARD_PASSWORD).
// /api/health and /login stay open. With no password in production every other
// path answers 503 (fail closed); in `next dev` the gate is off.

export const COOKIE = "report_session";
const LABEL = "reporting-dashboard:v1";
const TITLE = "Prime agents · Financial reporting";
const MAX_AGE = 30 * 86400;
const OPEN_PATHS = new Set(["/api/health", "/login", "/logout", "/icon.svg"]);

const digest = (v: string) => createHash("sha256").update(v).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

export function sessionToken(password: string) {
  return createHmac("sha256", password).update(LABEL).digest("hex");
}

function cookies(header: string | null) {
  const out = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
  return out;
}

export function authorized(headers: Headers, password: string) {
  const token = cookies(headers.get("cookie")).get(COOKIE);
  if (token && same(token, sessionToken(password))) return true;
  const basic = /^Basic\s+(.+)$/i.exec(headers.get("authorization") ?? "");
  if (basic) {
    const decoded = Buffer.from(basic[1]!, "base64").toString();
    return same(decoded.slice(decoded.indexOf(":") + 1), password);
  }
  return false;
}

function sessionCookie(password: string, secure: boolean) {
  return `${COOKIE}=${sessionToken(password)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}${secure ? "; Secure" : ""}`;
}
const clearCookie = `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

/** Failed attempts per client in a 10-minute window; locked out after 10. */
export class Throttle {
  private hits = new Map<string, number[]>();
  private limit: number;
  private windowMs: number;
  constructor(limit = 10, windowMs = 600_000) {
    this.limit = limit;
    this.windowMs = windowMs;
  }
  blocked(key: string, now = Date.now()) {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length) this.hits.set(key, recent);
    else this.hits.delete(key);
    return recent.length >= this.limit;
  }
  fail(key: string, now = Date.now()) {
    this.blocked(key, now);
    this.hits.set(key, [...(this.hits.get(key) ?? []), now]);
  }
}

// The caller as Railway's edge reports it. The edge APPENDS the caller to
// X-Forwarded-For and sets X-Real-IP, so anything a client sends sits to the
// left: use the rightmost non-empty entry, then X-Real-IP.
export function clientIp(headers: Headers) {
  const forwarded = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return forwarded.at(-1) ?? headers.get("x-real-ip")?.trim() ?? "unknown";
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Only same-site relative paths, so /login cannot be used as an open redirect.
function safeNext(value: string | null) {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\")
    ? value
    : "/";
}

export function loginPage(error = "", next = "/") {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${TITLE}</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f6f7f9;color:#111}
main{background:#fff;padding:2rem;border-radius:12px;box-shadow:0 1px 4px #0002;width:min(22rem,90vw)}h1{font-size:1.1rem;margin:0 0 .5rem}
input,button{font:inherit;width:100%;box-sizing:border-box;padding:.6rem;margin-top:.75rem;border-radius:8px;border:1px solid #ccc}button{background:#111;color:#fff;border:0;cursor:pointer}
.error{color:#b00020}</style></head>
<body><main><h1>${TITLE}</h1><p>Enter the dashboard password.</p>
<form method="post" action="/login"><input type="hidden" name="next" value="${escapeHtml(next)}"><input type="password" name="password" autocomplete="current-password" aria-label="Password" required autofocus>
<button type="submit">Sign in</button></form>${error ? `<p class="error" role="alert">${escapeHtml(error)}</p>` : ""}</main></body></html>`;
}

const NO_STORE = { "cache-control": "no-store", "x-robots-tag": "noindex" };
const html = (status: number, body: string, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", ...NO_STORE, ...headers } });
// Next.js needs an absolute Location; `to` is always a same-site path.
const redirect = (base: URL, to: string, cookie?: string) =>
  new Response(null, { status: 303, headers: { location: new URL(to, base).toString(), ...NO_STORE, ...(cookie ? { "set-cookie": cookie } : {}) } });

export type GateOptions = { password: string | undefined; production: boolean; throttle: Throttle };

/** The response for a request the gate answers itself, or null to let it through. */
export async function gate(request: Request, { password, production, throttle }: GateOptions) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!password) {
    if (!production || path === "/api/health") return null;
    return new Response("Sign-in is not configured: set DASHBOARD_PASSWORD.", {
      status: 503,
      headers: { "content-type": "text/plain; charset=utf-8", ...NO_STORE },
    });
  }
  if (path === "/login" && request.method === "POST") {
    const client = clientIp(request.headers);
    if (throttle.blocked(client)) return html(429, loginPage("Too many attempts. Try again in a few minutes."));
    const raw = (await request.text()).slice(0, 4096);
    const form = new URLSearchParams(raw);
    const next = safeNext(form.get("next"));
    if (same(form.get("password") ?? "", password)) {
      const secure = request.headers.get("x-forwarded-proto") === "https" || url.protocol === "https:";
      return redirect(url, next, sessionCookie(password, secure));
    }
    throttle.fail(client);
    return html(401, loginPage("Incorrect password.", next));
  }
  if (path === "/login") return html(200, loginPage("", safeNext(url.searchParams.get("next"))));
  if (path === "/logout") return redirect(url, "/login", clearCookie);
  if (OPEN_PATHS.has(path) || authorized(request.headers, password)) return null;
  if (path.startsWith("/api/") || (request.method !== "GET" && request.method !== "HEAD"))
    return Response.json({ error: "Authentication required" }, { status: 401, headers: NO_STORE });
  return redirect(url, `/login?next=${encodeURIComponent(path + url.search)}`);
}
