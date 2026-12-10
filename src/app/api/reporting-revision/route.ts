import { latestDashboardRevision } from "@/lib/api";
import { parsePrime } from "@/lib/prime-reports";
import { reportAccessError } from "@/lib/report-access";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const prime = parsePrime(params.get("prime"));
  const view = params.get("view");
  if (!prime || (view !== "income" && view !== "cash-flow" && view !== "balance-sheet"))
    return Response.json({ error: "Unsupported statement" }, { status: 400 });
  const denied = await reportAccessError(prime);
  if (denied) return denied;
  const result = await latestDashboardRevision(prime, 2026, view);
  return Response.json({ revision: result.revision, retained: result.retained }, {
    status: result.revision ? 200 : 503,
    headers: { "Cache-Control": "private, no-store" },
  });
}
