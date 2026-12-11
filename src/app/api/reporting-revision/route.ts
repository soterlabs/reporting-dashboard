import { latestDashboardRevision, latestSkyCoreRevision } from "@/lib/api";
import { parsePrime } from "@/lib/prime-reports";
import { reportAccessError } from "@/lib/report-access";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const view = params.get("view");
  if (view !== "income" && view !== "cash-flow" && view !== "balance-sheet")
    return Response.json({ error: "Unsupported statement" }, { status: 400 });
  const section = params.get("prime");
  // Sky Core is a peer section with its own password; its cash-flow view has
  // no publication to poll yet.
  if (section === "sky-core") {
    if (view === "cash-flow")
      return Response.json({ error: "Unsupported statement" }, { status: 400 });
    const denied = await reportAccessError("sky-core");
    if (denied) return denied;
    const result = await latestSkyCoreRevision(view === "income" ? "income" : "balance", 2026);
    return Response.json({ revision: result.revision, retained: result.retained }, {
      status: result.revision ? 200 : 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  const prime = parsePrime(section);
  if (!prime)
    return Response.json({ error: "Unsupported statement" }, { status: 400 });
  const denied = await reportAccessError(prime);
  if (denied) return denied;
  const result = await latestDashboardRevision(prime, 2026, view);
  return Response.json({ revision: result.revision, retained: result.retained }, {
    status: result.revision ? 200 : 503,
    headers: { "Cache-Control": "private, no-store" },
  });
}
