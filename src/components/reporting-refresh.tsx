"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { DashboardView } from "@/lib/api";
import type { Prime } from "@/lib/reporting";

// Refresh server data without resetting filters, scroll or expanded rows.
export function ReportingRefresh({ prime, view, revision }: { prime: Prime | "sky-core"; view: DashboardView; revision?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);
  const lastRefresh = useRef(0);
  useEffect(() => {
    busy.current = pending;
  }, [pending]);
  useEffect(() => {
    let active = true;
    async function refresh() {
      if (
        document.visibilityState !== "visible" ||
        busy.current ||
        Date.now() - lastRefresh.current < 5000
      )
        return;
      lastRefresh.current = Date.now();
      busy.current = true;
      if (revision) {
        try {
          const query = new URLSearchParams({ prime, view });
          const response = await fetch(`/api/reporting-revision?${query}`, {
            cache: "no-store", signal: AbortSignal.timeout(8000),
          });
          // A different tab may have signed out or switched to a single prime.
          if (active && prime === "sky-core" && (response.status === 401 || response.status === 403)) {
            startTransition(() => router.refresh());
            return;
          }
          if (!response.ok) return;
          const current = await response.json() as { revision?: string; retained?: boolean };
          if (!active || !current.revision || current.retained || current.revision === revision) return;
        } catch {
          return;
        } finally {
          if (active) busy.current = false;
        }
      }
      startTransition(() => router.refresh());
    }
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      active = false;
      busy.current = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [router, prime, view, revision]);
  return null;
}
