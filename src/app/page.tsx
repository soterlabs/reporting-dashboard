import { reportAccess } from "@/lib/report-access";
import { redirect } from "next/navigation";
import { individualReportHref, parsePrime } from "@/lib/prime-reports";
import type { Search } from "@/components/prime-dashboard";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const s = await searchParams;
  const prime =
    parsePrime(typeof s.prime === "string" ? s.prime : null) || "spark";
  const access = await reportAccess();
  redirect(individualReportHref(access && access !== "all" ? access : prime, s));
}
