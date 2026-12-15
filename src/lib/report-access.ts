import "server-only";
import { localAccess } from "./local-access.ts";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { PASSWORD_VERIFIERS } from "./password-verifiers.ts";
import type { Prime } from "./reporting.ts";

export type AccessScope = keyof typeof PASSWORD_VERIFIERS;
export type ReportSection = Prime | "sky-core";
const secure = process.env.NODE_ENV === "production";
export const SESSION_COOKIE = secure ? "__Host-soter_reporting_session" : "soter_reporting_session";
export const SESSION_OPTIONS = { httpOnly: true, secure, sameSite: "lax", path: "/" } as const;
export const SESSION_SECONDS = 8 * 60 * 60;
const scopes = Object.keys(PASSWORD_VERIFIERS) as AccessScope[];

function signingKey() {
  const value = process.env.REPORTING_AUTH_KEY;
  return value && /^[a-f0-9]{64}$/.test(value) ? Buffer.from(value, "hex") : null;
}

function digest(key: Buffer, message: string) {
  return createHmac("sha256", key).update(message).digest("hex");
}

function equalDigest(a: string, b: string) {
  return /^[a-f0-9]{64}$/.test(a) && /^[a-f0-9]{64}$/.test(b) &&
    timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

// Sky Core is a public section: no password scope, no session requirement.
// The primes' verification path is unchanged from main.
function configured(scope: AccessScope, key: Buffer) {
  const variable = scope === "all" ? "ALL_PRIMES_PWD" : `${scope.toUpperCase()}_PWD`;
  const password = process.env[variable];
  return !!password && equalDigest(digest(key, `credential:${scope}:${password}`), PASSWORD_VERIFIERS[scope]);
}

export function startSession(password: string) {
  const key = signingKey();
  if (!key || !password || password.length > 1024) return null;
  let match: AccessScope | null = null;
  for (const scope of scopes) {
    if (equalDigest(digest(key, `credential:${scope}:${password}`), PASSWORD_VERIFIERS[scope])) match = scope;
  }
  if (!match || !configured(match, key)) return null;
  const claims = `${match}.${Math.floor(Date.now() / 1000) + SESSION_SECONDS}`;
  return { scope: match, token: `${claims}.${digest(key, `session:${claims}:${PASSWORD_VERIFIERS[match]}`)}` };
}

export async function reportAccess(): Promise<AccessScope | null> {
  const key = signingKey();
  if (localAccess(process.env.NODE_ENV, process.env.REPORTING_LOCAL_ACCESS)) return "all";
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!key || !value || value.length > 100) return null;
  const [scope, expires, signature, extra] = value.split(".");
  if (!signature || extra !== undefined || !/^\d{10}$/.test(expires) ||
      Number(expires) <= Date.now() / 1000 || !scopes.includes(scope as AccessScope)) return null;
  const access = scope as AccessScope;
  const expected = digest(key, `session:${scope}.${expires}:${PASSWORD_VERIFIERS[access]}`);
  return equalDigest(signature, expected) && configured(access, key) ? access : null;
}

export function canAccess(scope: AccessScope | null, section: ReportSection) {
  return section === "sky-core" || scope === "all" || scope === section;
}

export async function reportAccessError(section: ReportSection) {
  const access = await reportAccess();
  if (canAccess(access, section)) return null;
  return Response.json({ error: access ? "This password does not grant access to this prime." : "Password required." },
    { status: access ? 403 : 401, headers: { "Cache-Control": "private, no-store" } });
}
