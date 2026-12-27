import { useEffect, useState } from 'react';
import type { ConciergeSettingsDto, ConciergeWaAccountDto } from '@barbercue/shared';
import { apiFetch } from './api';

/** FastQue AI Concierge for the salon owner, same rules as the website's lib/concierge.ts. */
export function cgApi<T>(path: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET', body?: unknown): Promise<T> {
  return apiFetch<T>(`concierge/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}
export interface ConciergeOverview {
  settings: ConciergeSettingsDto;
  inRollout: boolean;
  flags: { CONCIERGE_PROACTIVE_ENABLED: boolean };
  whatsapp: { setup: { ready: boolean }; accounts: ConciergeWaAccountDto[] };
}
/** The menu lists the page only for a salon FastQue has opened it for. The server refuses it otherwise. */
export function useConciergeEnabled(salonId: string | null | undefined): boolean {
  const [on, setOn] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (salonId) cgApi<ConciergeOverview>(`salons/${salonId}`).then((o) => { if (alive) setOn(o.inRollout || o.settings.enabled ? salonId : null); }).catch(() => { if (alive) setOn(null); });
    return () => { alive = false; };
  }, [salonId]);
  return !!salonId && on === salonId;
}
