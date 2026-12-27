"use client";

import type { ReactNode } from "react";
import { AI_STUDIO_PATHS, MKT_CONTENT_STATES, MKT_LANGUAGE_NAMES, MKT_POST_STATES, type MktContentState, type MktFeature, type MktLanguage, type MktMode, type MktPostState } from "@barbercue/shared";
import { apiFetch } from "../../../lib/api";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import { useApi } from "../lead-intel/lead-ui";

export const MKT_API = "admin/marketing-agent";
export const useMkt = <T,>(path: string | null) => useApi<T>(path === null ? null : `${MKT_API}/${path}`);
export const send = <T,>(path: string, body: unknown = {}, method: "POST" | "PUT" = "POST") => apiFetch<T>(`${MKT_API}/${path}`, { method, body: JSON.stringify(body) });
/** A signed link the browser can open by itself, for pictures and videos. */
export const fileUrl = (token: string) => `${process.env.NEXT_PUBLIC_API_BASE_URL ?? "/api/v1"}/${AI_STUDIO_PATHS.files}/${token}`;
export interface MktMe { can: { view: boolean; manage: boolean; configure: boolean }; mode: MktMode; stopped: boolean; stoppedReason: string | null; features: Record<MktFeature, boolean>; alwaysOn: string[] }
/** A number the platform never told us is shown as such, not as zero. */
export const known = (n: number | null | undefined) => (n == null ? "Not known" : n.toLocaleString("en-IN"));
export const lang = (l: string) => MKT_LANGUAGE_NAMES[l as MktLanguage] ?? l;
export const htmlLang = (l: string) => (l === "en" ? "en" : l === "hi" ? "hi" : "hi-Latn");
/** Value for a datetime-local field, in India's time. */
export const localTime = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 16);
export const fromLocal = (v: string) => new Date(`${v}:00+05:30`).toISOString();

const CONTENT: Record<MktContentState, string> = { SCRIPT: ui.badgeNeutral, PRODUCING: ui.badgeInfo, NEEDS_WORK: ui.badgeBad, READY: ui.badgeWarn, APPROVED: ui.badgeOk, REJECTED: ui.badgeNeutral, ARCHIVED: ui.badgeNeutral };
const POST: Record<MktPostState, string> = { PLANNED: ui.badgeInfo, PUBLISHING: ui.badgeInfo, PUBLISHED: ui.badgeOk, SIMULATED: ui.badgeNeutral, MANUAL: ui.badgeWarn, FAILED: ui.badgeBad, CANCELLED: ui.badgeNeutral };
export const ContentState = ({ s }: { s: string }) => <span className={`${ui.badge} ${CONTENT[s as MktContentState] ?? ui.badgeNeutral}`}>{MKT_CONTENT_STATES[s as MktContentState] ?? s}</span>;
export const PostState = ({ s }: { s: string }) => <span className={`${ui.badge} ${POST[s as MktPostState] ?? ui.badgeNeutral}`}>{MKT_POST_STATES[s as MktPostState] ?? s}</span>;

type Labels = Record<string, string | { label: string }>;
const labelOf = (v: string | { label: string }) => (typeof v === "string" ? v : v.label);
export const nameIn = (o: Labels, k: string | null | undefined) => (k && o[k] ? labelOf(o[k]) : (k ?? "—"));
export function Pick({ label, value, onChange, options, any, disabled }: { label: string; value: string; onChange: (v: string) => void; options: Labels; any?: string; disabled?: boolean }) {
  return (
    <label className={c.field}>{label}
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {any !== undefined && <option value="">{any}</option>}
        {Object.entries(options).map(([k, v]) => <option key={k} value={k}>{labelOf(v)}</option>)}
      </select>
    </label>
  );
}
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className={c.field}>{label}{children}{hint && <small>{hint}</small>}</label>;
}
/** Several choices of a small set. */
export function Many({ label, value, options, onChange, disabled }: { label: string; value: readonly string[]; options: Labels; onChange: (v: string[]) => void; disabled?: boolean }) {
  return (
    <fieldset className={ui.rowWrap} style={{ border: 0, padding: 0, margin: 0 }}>
      <legend style={{ fontSize: "0.82rem", fontWeight: 600, marginBottom: 4 }}>{label}</legend>
      {Object.entries(options).map(([k, v]) => <label key={k} className={c.check}><input type="checkbox" disabled={disabled} checked={value.includes(k)} onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))} /> {labelOf(v)}</label>)}
    </fieldset>
  );
}
export function Pages({ page, pages, onPage }: { page: number; pages: number; onPage: (n: number) => void }) {
  if (pages < 2) return null;
  const b = `${ui.btn} ${ui.btnSecondary} ${ui.btnSm}`;
  return <p className={ui.rowWrap}><button type="button" className={b} disabled={page <= 1} onClick={() => onPage(page - 1)}>Back</button><span className={ui.hint}>Page {page} of {pages}</span><button type="button" className={b} disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button></p>;
}
