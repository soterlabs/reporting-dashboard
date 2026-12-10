import { ReportPassword } from "@/components/report-password";
import { canAccess, reportAccess } from "@/lib/report-access";
import { notFound, redirect } from "next/navigation";
import { PrimeDashboard, type Search } from "@/components/prime-dashboard";
import { individualReportHref, parsePrime, reportView } from "@/lib/prime-reports";
export const dynamic = "force-dynamic";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ prime: string }>;
  searchParams: Promise<Search>;
}) {
  const prime = parsePrime((await params).prime);
  if (!prime) notFound();
  const search = await searchParams;
  const view = reportView(prime, search.view);
  if (search.view !== view || Object.keys(search).length !== 1)
    redirect(individualReportHref(prime, { view }));
  const access = await reportAccess();
  if (!access || !canAccess(access, prime))
    return <ReportPassword prime={prime} view={view} switchAccess={access !== null} />;
  return <PrimeDashboard prime={prime} view={view} access={access} />;
}
