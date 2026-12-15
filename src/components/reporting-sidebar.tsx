import { lockReports } from "@/app/report-access-actions";
import { canAccess, reportAccess, type AccessScope, type ReportSection } from "@/lib/report-access";
import { individualReportHref, type View } from "@/lib/prime-reports";
import { skyCoreReportHref, type SkyCoreView } from "@/lib/sky-core-reports";
import { name, PRIMES } from "@/lib/reporting";
import Link from "next/link";
import { Building2, ChevronRight } from "lucide-react";

export async function ReportingSidebar({ access, view, active }: {
  access: AccessScope | null;
  view: View | SkyCoreView;
  active: ReportSection | null;
}) {
  // Local prime access can look like an all-prime session during development.
  const skyAccess = process.env.NODE_ENV === "development" ? await reportAccess("sky-core") : access;
  return (
    <aside className="sidebar" id="reporting-sidebar">
      <Link href="/" className="brand" aria-label="Soter Labs home">
        <img
          className="brand-mark"
          src="/soter-labs.png"
          width="29"
          height="31"
          alt=""
        />
        <span>Soter Labs</span>
      </Link>
      <div className="nav-label">PRIME REPORTS</div>
      <nav aria-label="Prime agents">
        {!canAccess(skyAccess, "sky-core") ? (
          <span className="prime-locked" role="link" aria-disabled="true">
            <span className="dot sky-core" />
            <span>Sky</span>
          </span>
        ) : <Link
          href={skyCoreReportHref(view)}
          className={active === "sky-core" ? "active" : ""}
          aria-current={active === "sky-core" ? "page" : undefined}
        >
          <span className="dot sky-core" />
          <span>Sky</span>
          {active === "sky-core" && <ChevronRight size={14} />}
        </Link>}
        {PRIMES.map((p) => !canAccess(access, p) ? (
          <span key={p} className="prime-locked" role="link" aria-disabled="true">
            <span className={`dot ${p}`} />
            <span>{name(p)}</span>
          </span>
        ) : (
          <Link
            key={p}
            href={individualReportHref(p, { view })}
            className={active === p ? "active" : ""}
            aria-current={active === p ? "page" : undefined}
          >
            <span className={`dot ${p}`} />
            <span>{name(p)}</span>
            {active === p && <ChevronRight size={14} />}
          </Link>
        ))}
      </nav>
      {access ? <form className="sign-out" action={lockReports}>
        <button type="submit">Sign out</button>
      </form> : <Link className="sign-out" href="/">Sign in</Link>}
      <div className="sidebar-bottom">
        <Building2 size={23} />
        <div>
          <strong>Prime-agent reporting</strong>
          <small>Financial reporting</small>
        </div>
      </div>
    </aside>
  );
}
