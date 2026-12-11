import { ReportPassword } from "@/components/report-password";
import { reportAccess } from "@/lib/report-access";
import { redirect } from "next/navigation";
import { individualReportHref, parsePrime } from "@/lib/prime-reports";
import { skyCoreReportHref } from "@/lib/sky-core-reports";
import type { Search } from "@/components/prime-dashboard";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const s = await searchParams;
  const requestedPrime = parsePrime(typeof s.prime === "string" ? s.prime : null);
  const access = await reportAccess();
  if (!access) {
    const view = typeof s.view === "string" ? s.view : undefined;
    return <ReportPassword prime={requestedPrime ?? (view ? "spark" : undefined)} view={view} />;
  }
  if (access === "sky-core") redirect(skyCoreReportHref(s.view));
  redirect(individualReportHref(access === "all" ? requestedPrime ?? "spark" : access, s));
}
