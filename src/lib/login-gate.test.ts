import { test } from "node:test";
import assert from "node:assert/strict";
import { clientIp, COOKIE, gate, sessionToken, Throttle } from "./login-gate.ts";
import { settleApiHeaders } from "./settle-api.ts";

const PASSWORD = "correct horse";
const BASE = "https://report.soterlabs.com";
const opts = (over: Partial<Parameters<typeof gate>[1]> = {}) => ({
  password: PASSWORD,
  production: true,
  throttle: new Throttle(),
  ...over,
});
const get = (path: string, headers: Record<string, string> = {}) => new Request(BASE + path, { headers });
const login = (password: string, next = "/", ip = "203.0.113.9") =>
  new Request(BASE + "/login", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": ip, "x-forwarded-proto": "https" },
    body: new URLSearchParams({ password, next }).toString(),
  });

test("anonymous pages redirect to /login and keep the path", async () => {
  for (const path of ["/", "/primes/spark", "/combined?year=2026"]) {
    const r = await gate(get(path), opts());
    assert.equal(r?.status, 303);
    assert.equal(r?.headers.get("location"), `${BASE}/login?next=${encodeURIComponent(path)}`);
  }
});

test("anonymous API calls and the export get 401 without data", async () => {
  for (const path of ["/api/export?prime=spark", "/api/cash-flow/events?prime=spark", "/_next/static/chunks/app.js"]) {
    const r = await gate(get(path), opts());
    assert.ok(r && [401, 303].includes(r.status), path);
  }
  const r = await gate(get("/api/export?prime=spark"), opts());
  assert.equal(r?.status, 401);
  assert.deepEqual(await r?.json(), { error: "Authentication required" });
});

test("/api/health and /login stay open", async () => {
  assert.equal(await gate(get("/api/health"), opts()), null);
  const page = await gate(get("/login"), opts());
  assert.equal(page?.status, 200);
  assert.match(await page!.text(), /type="password"/);
});

test("signing in sets an HttpOnly session cookie that opens every path", async () => {
  const r = await gate(login(PASSWORD, "/primes/grove"), opts());
  assert.equal(r?.status, 303);
  assert.equal(r?.headers.get("location"), `${BASE}/primes/grove`);
  const cookie = r!.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  const session = cookie.split(";")[0]!;
  assert.equal(session, `${COOKIE}=${sessionToken(PASSWORD)}`);
  for (const path of ["/", "/primes/spark", "/api/export?prime=spark"])
    assert.equal(await gate(get(path, { cookie: session }), opts()), null);
});

test("a cookie made with another password is refused", async () => {
  const r = await gate(get("/", { cookie: `${COOKIE}=${sessionToken("old password")}` }), opts());
  assert.equal(r?.status, 303);
});

test("login never redirects off-site", async () => {
  for (const next of ["https://evil.example", "//evil.example", "/\\evil.example"]) {
    const r = await gate(login(PASSWORD, next), opts());
    assert.equal(r?.headers.get("location"), `${BASE}/`);
  }
});

test("Basic auth with the password works for scripts", async () => {
  const good = Buffer.from(`x:${PASSWORD}`).toString("base64");
  const bad = Buffer.from("x:wrong").toString("base64");
  assert.equal(await gate(get("/api/export", { authorization: `Basic ${good}` }), opts()), null);
  assert.equal((await gate(get("/api/export", { authorization: `Basic ${bad}` }), opts()))?.status, 401);
});

test("a wrong password is refused and repeated failures are throttled per client", async () => {
  const o = opts();
  for (let i = 0; i < 10; i++) assert.equal((await gate(login("guess"), o))?.status, 401);
  assert.equal((await gate(login(PASSWORD), o))?.status, 429);
  assert.equal((await gate(login(PASSWORD, "/", "198.51.100.7"), o))?.status, 303);
});

test("a spoofed X-Forwarded-For does not reset the lockout", async () => {
  const o = opts();
  for (let i = 0; i < 10; i++) await gate(login("guess", "/", "1.1.1.1, 203.0.113.9"), o);
  assert.equal((await gate(login(PASSWORD, "/", "9.9.9.9, 203.0.113.9"), o))?.status, 429);
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "9.9.9.9, 203.0.113.9" })), "203.0.113.9");
  assert.equal(clientIp(new Headers({ "x-real-ip": "203.0.113.9" })), "203.0.113.9");
});

test("logout clears the cookie", async () => {
  const r = await gate(get("/logout"), opts());
  assert.equal(r?.headers.get("location"), `${BASE}/login`);
  assert.match(r!.headers.get("set-cookie")!, /Max-Age=0/);
});

test("without a password production fails closed and development is open", async () => {
  const closed = await gate(get("/primes/spark"), opts({ password: undefined }));
  assert.equal(closed?.status, 503);
  assert.equal(await gate(get("/api/health"), opts({ password: undefined })), null);
  assert.equal(await gate(get("/primes/spark"), opts({ password: undefined, production: false })), null);
});

test("settle-api requests carry the token when it is configured", () => {
  const before = process.env.SETTLE_API_TOKEN;
  try {
    delete process.env.SETTLE_API_TOKEN;
    assert.deepEqual(settleApiHeaders({ Accept: "application/json" }), { Accept: "application/json" });
    process.env.SETTLE_API_TOKEN = "tok";
    assert.deepEqual(settleApiHeaders({ Accept: "application/json" }), {
      Accept: "application/json",
      Authorization: "Bearer tok",
    });
  } finally {
    if (before === undefined) delete process.env.SETTLE_API_TOKEN;
    else process.env.SETTLE_API_TOKEN = before;
  }
});
