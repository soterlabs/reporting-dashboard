"use client";

import { useActionState } from "react";
import { unlockReports } from "@/app/report-access-actions";
import type { ReportSection } from "@/lib/report-scope";

export function ReportPassword({ prime, view, switchAccess }: {
  prime?: ReportSection;
  view?: string;
  switchAccess?: boolean;
}) {
  const [error, action, pending] = useActionState(unlockReports, null);
  return (
    <main className="password-screen">
      <section role="dialog" aria-modal="true" aria-labelledby="password-title" className="password-dialog">
        <h1 id="password-title">Sky Financials</h1>
        {switchAccess && <p>Your password grants access to a different report.</p>}
        <form action={action}>
          {prime && <input type="hidden" name="prime" value={prime} />}
          {view && <input type="hidden" name="view" value={view} />}
          <label htmlFor="report-password">Dashboard password</label>
          <input id="report-password" name="password" type="password" autoComplete="current-password"
            maxLength={1024} required autoFocus aria-invalid={!!error} aria-describedby={error ? "password-error" : undefined} />
          {error && <p id="password-error" role="alert">{error}</p>}
          <button type="submit" className="button" disabled={pending}>
            {pending ? "Checking…" : "Enter"}
          </button>
        </form>
      </section>
    </main>
  );
}
