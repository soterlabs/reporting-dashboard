import { SkyCoreDashboard } from "@/components/sky-core-dashboard";
import type { Search } from "@/components/prime-dashboard";
import { ReportPassword } from "@/components/report-password";
import { canAccess, reportAccess } from "@/lib/report-access";
import { skyCoreReportHref, skyCoreReportView } from "@/lib/sky-core-reports";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const search = await searchParams;
  const view = skyCoreReportView(search.view);
  if (search.view !== view || Object.keys(search).length !== 1)
    redirect(skyCoreReportHref(view));
  const access = await reportAccess("sky-core");
  if (!canAccess(access, "sky-core"))
    return <ReportPassword prime="sky-core" view={view} switchAccess={access !== null} />;
  return <SkyCoreDashboard view={view} access={access} />;
}
