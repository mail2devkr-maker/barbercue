"use client";

import { useEffect, useState } from "react";
import { DASHBOARD_PATHS } from "@barbercue/shared";
import type { SalonShareLinksDto } from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { classifyShareLinks } from "../../lib/shop-share";

export interface ShopLink {
  name: string;
  url: string;
}

/** The shop's public page as the server names it; null while loading or while customers cannot open it yet. */
export function useShopLink(salonId: string): ShopLink | null {
  const [found, setFound] = useState<(ShopLink & { salonId: string }) | null>(null);
  useEffect(() => {
    let left = false;
    apiFetch<SalonShareLinksDto>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.shareLinks}`)
      .then((dto) => {
        const view = classifyShareLinks(dto);
        if (!left) setFound(view.kind === "ready" ? { name: view.name, url: view.url, salonId } : null);
      })
      .catch(() => undefined);
    return () => { left = true; };
  }, [salonId]);
  return found?.salonId === salonId ? found : null;
}
