"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type BookingStage = "services" | "details";

const stageInHash = (): BookingStage | null => {
  const hash = typeof window === "undefined" ? "" : (window.location?.hash ?? "");
  return hash === "#services" ? "services" : hash === "#details" ? "details" : null;
};

/**
 * Which step of the flow is on screen. Each move is a browser history entry, so Back returns from
 * "Your Details" to the services (with the selection intact) instead of leaving the page.
 * `topRef` goes on the flow's container: a move scrolls to it and focuses it for keyboard and
 * screen-reader users.
 */
export function useBookingStage(initial: BookingStage) {
  const [stage, setStage] = useState<BookingStage>(initial);
  const topRef = useRef<HTMLDivElement>(null);
  const shown = useRef(stage);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
    const onPopState = () => setStage(stageInHash() ?? initial);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [initial]);

  useEffect(() => {
    if (shown.current === stage) return;
    shown.current = stage;
    topRef.current?.scrollIntoView({ block: "start" });
    topRef.current?.focus({ preventScroll: true });
  }, [stage]);

  const goTo = useCallback((next: BookingStage) => {
    if (typeof window !== "undefined" && typeof window.history?.pushState === "function") window.history.pushState(null, "", `#${next}`);
    setStage(next);
  }, []);

  return { stage, goTo, topRef };
}

/** Preselected services (Book again, Services tab) that this salon still offers. */
export function offeredServiceIds(services: ReadonlyArray<{ id: string }>, ids: readonly string[] | undefined): string[] {
  const offered = new Set(services.map((service) => service.id));
  return [...new Set(ids ?? [])].filter((id) => offered.has(id));
}
