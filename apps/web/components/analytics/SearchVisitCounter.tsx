"use client";

import { useEffect } from "react";
import { SITE_METRICS_PATHS, searchEngineOf } from "@barbercue/shared";

/**
 * Counts a visit that starts from a search engine (owner request, 29 Dec 2026): only "one more visit from Google
 * to this page today". Nothing about the visitor is sent or kept.
 */
export function SearchVisitCounter() {
  useEffect(() => {
    const engine = searchEngineOf(document.referrer, window.location.href);
    if (!engine) return;
    // A reload and "back" keep the first referrer, but are not a new visit.
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (nav && nav.type !== "navigate") return;
    void fetch(`/api/v1/${SITE_METRICS_PATHS.siteMetrics}/${SITE_METRICS_PATHS.searchVisits}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ engine, path: window.location.pathname }),
      credentials: "omit",
      keepalive: true,
    }).catch(() => undefined);
  }, []);
  return null;
}
