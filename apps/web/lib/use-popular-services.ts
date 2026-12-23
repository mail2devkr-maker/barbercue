"use client";

import { useEffect, useState } from "react";
import { DISCOVERY_PATHS, SALON_BOOKING_INFO_PATHS, type PopularServicesDto } from "@barbercue/shared";
import { apiFetch } from "./api";

const NONE: readonly string[] = [];

/** The salon's most-booked service ids. Empty while loading, on error, or without enough history. */
export function usePopularServices(salonId: string): readonly string[] {
  const [loaded, setLoaded] = useState<{ salonId: string; ids: string[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    // Promise.resolve: a purely decorative extra must never be able to break the booking flow.
    Promise.resolve()
      .then(() => apiFetch<PopularServicesDto>(`${DISCOVERY_PATHS.salons}/${salonId}/booking/${SALON_BOOKING_INFO_PATHS.popularServices}`))
      .then((result) => { if (!cancelled && Array.isArray(result?.serviceIds)) setLoaded({ salonId, ids: result.serviceIds }); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [salonId]);
  return loaded?.salonId === salonId ? loaded.ids : NONE;
}
