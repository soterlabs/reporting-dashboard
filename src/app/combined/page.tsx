import { reportAccess } from "@/lib/report-access";
import { redirect } from "next/navigation";
import type { Search } from "@/components/prime-dashboard";
import { individualReportHref, parsePrime } from "@/lib/prime-reports";
import { skyCoreReportHref } from "@/lib/sky-core-reports";
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const search = await searchParams;
  const prime =
    parsePrime(typeof search.prime === "string" ? search.prime : null) ||
    "spark";
  const access = await reportAccess();
  if (access === "sky-core") redirect(skyCoreReportHref(search.view));
  redirect(individualReportHref(access && access !== "all" ? access : prime, search));
}
