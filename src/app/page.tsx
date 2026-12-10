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
  redirect(individualReportHref(prime, s));
}
