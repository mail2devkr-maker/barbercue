import { useEffect, useState } from 'react';
import { DASHBOARD_PATHS, type SalonShareLinksDto } from '@barbercue/shared';
import { apiFetch } from './api';
import { classifySalonShareLinks } from './qr-poster';

export interface ShopLink {
  name: string;
  url: string;
}

/** The shop's public page as the server names it; null while loading or while customers cannot open it yet. */
export function useShopLink(salonId: string | null): ShopLink | null {
  const [found, setFound] = useState<(ShopLink & { salonId: string }) | null>(null);
  useEffect(() => {
    if (!salonId) return undefined;
    let left = false;
    apiFetch<SalonShareLinksDto>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.shareLinks}`)
      .then((dto) => {
        const view = classifySalonShareLinks(dto, salonId);
        if (!left) setFound(view.kind === 'ready' ? { name: view.salonName, url: view.publicUrl, salonId } : null);
      })
      .catch(() => undefined);
    return () => { left = true; };
  }, [salonId]);
  return found && found.salonId === salonId ? found : null;
}
