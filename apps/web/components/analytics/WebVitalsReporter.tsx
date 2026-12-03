"use client";

import { useReportWebVitals } from "next/web-vitals";
import { viTrack } from "../../lib/visitor-intel/tracker";

const TRACKED = new Set(["LCP", "INP", "CLS", "FCP", "TTFB"]);

/**
 * Real-user speed monitoring (owner request, 3 Dec 2026). Sends each Core Web Vital once per page
 * load through Visitor Intelligence, so it is consent-gated, batched and first-party like every
 * other VI event: metric, value (ms; CLS x1000), rating, connection type and device memory, which
 * show how FastQue feels on real, slower phones and networks.
 */
export function WebVitalsReporter() {
  useReportWebVitals((metric) => {
    if (!TRACKED.has(metric.name)) return;
    const nav = navigator as Navigator & { connection?: { effectiveType?: string }; deviceMemory?: number };
    viTrack("web_vital", {
      path: window.location.pathname,
      props: {
        metric: metric.name,
        value: Math.round(metric.name === "CLS" ? metric.value * 1000 : metric.value),
        rating: metric.rating,
        navigationType: metric.navigationType,
        connection: nav.connection?.effectiveType ?? null,
        deviceMemory: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
      },
    });
  });
  return null;
}
