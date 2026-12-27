"use client";

import type { ReactNode } from "react";
import { LEAD_BANDS, LEAD_NEEDS, LEAD_SOURCES, type LeadBand, type LeadNeed, type LeadSource } from "@barbercue/shared";
import { apiFetch } from "../../../lib/api";
import { errText, useApi, useRun, when } from "../../../lib/use-api";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";

export { errText, useApi, when };
export const API = "admin/lead-intelligence";
export const day = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");
export const usd = (n: number | null | undefined) => (n == null ? "—" : `US$${n.toFixed(n > 0 && n < 1 ? 3 : 2)}`);
export const num = (n: number) => n.toLocaleString("en-IN");
export const sourceLabel = (s: string) => LEAD_SOURCES[s as LeadSource]?.label ?? (s === "UPKEEP" ? "Clean-up and learning" : s);
export const needList = (needs: LeadNeed[]) => needs.map((n) => LEAD_NEEDS[n].problem).join(", ") || "None known";
const NAMES: Record<string, string> = { WHATSAPP: "WhatsApp", SMS: "SMS" };
export const words = (s: string) => NAMES[s] ?? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

export const call = <T,>(path: string, body: unknown = {}, method: "POST" | "PUT" = "POST") => apiFetch<T>(`${API}/${path}`, { method, body: JSON.stringify(body) });

export const useLead = <T,>(path: string | null) => useApi<T>(path === null ? null : `${API}/${path}`);
/** Runs one action at a time and shows what came of it. */
export function useAction() {
  const { message, ...rest } = useRun();
  const view = message ? <p className={message.ok ? ui.hint : c.error} role={message.ok ? "status" : "alert"}>{message.text}</p> : null;
  return { ...rest, view };
}

export function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={ui.card} aria-label={title}>
      <div className={ui.cardHead}>
        <h2 className={ui.cardTitle}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Table({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: string }) {
  if (!rows.length) return <p className={ui.hint}>{empty}</p>;
  return (
    <div className={c.tableWrap}>
      <table className={c.table}>
        <thead>
          <tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr>
        </thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((x, j) => <td key={j}>{x}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className={ui.stat}>
      <div className={ui.statLabel}>{label}</div>
      <div className={ui.statValue}>{value}</div>
      {hint && <div className={ui.hint}>{hint}</div>}
    </div>
  );
}
const BAND: Record<LeadBand, string> = { VERY_HOT: ui.badgeBad, HOT: ui.badgeWarn, WARM: ui.badgeBrand, COLD: ui.badgeInfo, LOW: ui.badgeNeutral };
export const Band = ({ band }: { band: LeadBand }) => <span className={`${ui.badge} ${BAND[band]}`}>{LEAD_BANDS[band]}</span>;
const STATE: Record<string, string> = { COMPLETED: ui.badgeOk, DONE: ui.badgeOk, FAILED: ui.badgeBad, PARTIAL: ui.badgeWarn, RETRY: ui.badgeWarn, RUNNING: ui.badgeInfo };
export const State = ({ s }: { s: string }) => <span className={`${ui.badge} ${STATE[s] ?? ui.badgeNeutral}`}>{s === "RETRY" ? "Will try again" : words(s)}</span>;
export const Problem = ({ text }: { text: string | null }) => (text ? <p className={c.error} role="alert">{text}</p> : null);
export const Loading = () => <div className={ui.skeleton} style={{ height: 120 }} aria-label="Loading" />;
export const btn = `${ui.btn} ${ui.btnSecondary} ${ui.btnSm}`;
export const btnMain = `${ui.btn} ${ui.btnPrimary} ${ui.btnSm}`;
export const btnBad = `${ui.btn} ${ui.btnDanger} ${ui.btnSm}`;
