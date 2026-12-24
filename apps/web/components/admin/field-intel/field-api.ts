"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FIELD_PATHS, fieldDateKey } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../../lib/api";

export const fieldPath = (p: string) => `${FIELD_PATHS.root}/${FIELD_PATHS.admin}/${p}`;

export function query(values: Record<string, string | undefined | null>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) if (v) params.set(k, v);
  const text = params.toString();
  return text ? `?${text}` : "";
}

export interface FieldQuery<T> {
  data: T | null;
  error: string | null;
  /** The data on screen belongs to the previous filters; the new answer is on its way. */
  stale: boolean;
  reload: () => void;
}

/**
 * Loads one endpoint. A failed refresh keeps the last good data and shows one steady message beside it; data of
 * other filters is dropped when the new request fails, so it is never shown under the wrong heading.
 */
export function useField<T>(path: string | null, opts: { pollMs?: number; revision?: number } = {}): FieldQuery<T> {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string | null }>({ path: null, data: null, error: null });
  const [tick, setTick] = useState(0);
  const wanted = useRef<string | null>(null);
  const sequence = useRef(0);
  const applied = useRef(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const { pollMs, revision = 0 } = opts;

  useEffect(() => {
    wanted.current = path;
    if (!path) return;
    const id = ++sequence.current;
    const accept = () => {
      if (wanted.current !== path || id < applied.current) return false;
      applied.current = id;
      return true;
    };
    apiFetch<T>(path).then(
      (data) => {
        if (accept()) setState({ path, data, error: null });
      },
      (e: unknown) => {
        if (!accept()) return;
        const error = e instanceof ApiError ? e.message : "Could not load this data.";
        setState((cur) => ({ path, data: cur.path === path ? cur.data : null, error }));
      },
    );
  }, [path, tick, revision]);

  useEffect(
    () => () => {
      wanted.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!pollMs) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, pollMs);
    return () => window.clearInterval(id);
  }, [pollMs, reload]);

  return { data: state.data, error: state.error, stale: state.path !== path, reload };
}

// ---------- Dates and wording ----------

const shift = (key: string, days: number) => new Date(Date.parse(`${key}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export const FIELD_PRESETS = [
  ["today", "Today"],
  ["yesterday", "Yesterday"],
  ["7d", "Last 7 days"],
  ["30d", "Last 30 days"],
  ["custom", "Choose dates"],
] as const;
export type FieldPreset = (typeof FIELD_PRESETS)[number][0];
export function presetRange(preset: Exclude<FieldPreset, "custom">, now = new Date()): { from: string; to: string } {
  const today = fieldDateKey(now);
  if (preset === "yesterday") return { from: shift(today, -1), to: shift(today, -1) };
  return { from: preset === "7d" ? shift(today, -6) : preset === "30d" ? shift(today, -29) : today, to: today };
}

export const fmtKm = (m: number | null | undefined) => (m == null ? "—" : `${(m / 1000).toLocaleString("en-IN", { maximumFractionDigits: 1 })} km`);
export const fmtMeters = (m: number | null | undefined) => (m == null ? "—" : m >= 1000 ? fmtKm(m) : `${Math.round(m)} m`);
export const fmtMinutes = (m: number | null | undefined) => (m == null ? "—" : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`);
