"use server";

import { skyCoreReportHref } from "@/lib/sky-core-reports";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, SESSION_OPTIONS, SESSION_SECONDS, canAccess, startSession } from "@/lib/report-access";
import { individualReportHref, parsePrime } from "@/lib/prime-reports";

let windowEnds = 0;
let failures = 0;
const failedClients = new Map<string, number>();

export async function unlockReports(_: string | null, form: FormData) {
  const requestHeaders = await headers();
  const client = requestHeaders.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
  const now = Date.now();
  if (now >= windowEnds) {
    windowEnds = now + 60_000;
    failures = 0;
    failedClients.clear();
  }
  const clientFailures = failedClients.get(client) ?? 0;
  if (failures >= 60 || clientFailures >= 10) return "Too many attempts. Try again in a minute.";

  const password = form.get("password");
  const session = typeof password === "string" ? startSession(password) : null;
  if (!session) {
    failures++;
    failedClients.set(client, clientFailures + 1);
    return "Incorrect password.";
  }

  const requested = form.get("prime");
  if (requested === "sky-core" && !canAccess(session.scope, requested))
    return "This password does not grant access to Sky Core.";

  (await cookies()).set(SESSION_COOKIE, session.token, {
    ...SESSION_OPTIONS,
    maxAge: SESSION_SECONDS,
  });
  if (requested === "sky-core") redirect(skyCoreReportHref(form.get("view")));
  const prime = typeof requested === "string" ? parsePrime(requested) : null;
  if (prime && canAccess(session.scope, prime))
    redirect(individualReportHref(prime, { view: form.get("view") }));
  redirect(individualReportHref(session.scope === "all" ? "spark" : session.scope, {}));
}

export async function lockReports() {
  (await cookies()).set(SESSION_COOKIE, "", { ...SESSION_OPTIONS, maxAge: 0 });
  redirect("/");
}
