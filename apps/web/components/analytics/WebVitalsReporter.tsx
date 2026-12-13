"use client";

import { useEffect } from "react";
import { useReportWebVitals } from "next/web-vitals";
import { SITE_METRICS_PATHS } from "@barbercue/shared";

const TRACKED = new Set(["LCP", "INP", "CLS", "FCP", "TTFB"]);
const URL = `/api/v1/${SITE_METRICS_PATHS.siteMetrics}/${SITE_METRICS_PATHS.vitals}`;

type Sample = { metric: string; value: number; rating: string; path: string; device: string; connection: string | null };
let queue: Sample[] = [];

function device(): string {
  const w = window.innerWidth;
  return w < 768 ? "mobile" : w < 1100 ? "tablet" : "desktop";
}

function flush(): void {
  if (!queue.length) return;
  const body = JSON.stringify({ samples: queue.splice(0, 10) });
  try {
    if (navigator.sendBeacon?.(URL, new Blob([body], { type: "application/json" }))) return;
  } catch {
    // fall through to fetch
  }
  void fetch(URL, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true, credentials: "omit" }).catch(() => {});
}

/**
 * Real-user speed monitoring (owner request, 3 + 5 Dec 2026). Each Core Web Vital is sent once per
 * page load to FastQue's own backend, anonymously: metric, value (ms; CLS x1000), rating, page path
 * (ids are stripped on the server), screen class and network type. No visitor id, cookie or
 * account is attached, so it works without the Visitor Intelligence flag or analytics consent.
 */
export function WebVitalsReporter() {
  useReportWebVitals((metric) => {
    if (!TRACKED.has(metric.name)) return;
    const nav = navigator as Navigator & { connection?: { effectiveType?: string } };
    queue.push({
      metric: metric.name,
      value: Math.max(0, Math.round(metric.name === "CLS" ? metric.value * 1000 : metric.value)),
      rating: metric.rating,
      path: window.location.pathname,
      device: device(),
      connection: nav.connection?.effectiveType ?? null,
    });
    if (queue.length >= 10) flush();
  });
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
    };
  }, []);
  return null;
}

export function __resetWebVitalsQueueForTests(): Sample[] {
  const q = queue;
  queue = [];
  return q;
}
