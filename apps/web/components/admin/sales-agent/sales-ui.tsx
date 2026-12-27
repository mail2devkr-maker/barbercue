"use client";

import { SALES_BANDS, type SalesBand, type SalesMode } from "@barbercue/shared";
import { apiFetch } from "../../../lib/api";
import ui from "../../owner/owner.module.css";
import { useApi } from "../lead-intel/lead-ui";

export const SALES_API = "admin/sales-agent";
export const useSales = <T,>(path: string | null) => useApi<T>(path === null ? null : `${SALES_API}/${path}`);
export const send = <T,>(path: string, body: unknown = {}, method: "POST" | "PUT" = "POST") => apiFetch<T>(`${SALES_API}/${path}`, { method, body: JSON.stringify(body) });
export interface SalesMe {
  can: { view: boolean; manage: boolean; configure: boolean };
  mode: SalesMode;
  stopped: boolean;
  stoppedReason: string | null;
  alwaysOn: string[];
}
export const dollars = (micro: number | null | undefined) => (micro == null ? "—" : `US$${(micro / 1e6).toFixed(micro && micro < 1e6 ? 3 : 2)}`);
export const percent = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "—");
const TONE: Record<SalesBand, string> = { SALES_READY: ui.badgeOk, HOT: ui.badgeBad, WARM: ui.badgeWarn, COLD: ui.badgeInfo, LOW: ui.badgeNeutral };
export const SalesBandBadge = ({ band }: { band: SalesBand }) => <span className={`${ui.badge} ${TONE[band] ?? ui.badgeNeutral}`}>{SALES_BANDS[band] ?? band}</span>;
export const LANGUAGE = { en: "English", hinglish: "Hinglish", hi: "Hindi" } as const;
