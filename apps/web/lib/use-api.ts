"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, apiFetch } from "./api";

export const errText = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong. Try again.");
export const when = (v: string | null | undefined) => (v ? new Date(v).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—");

/** Loads a path again whenever it changes; an older, slower answer never replaces a newer one. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const load = useCallback((): Promise<void> => {
    if (!path) return Promise.resolve();
    const mine = ++latest.current;
    return apiFetch<T>(path)
      .then((d) => {
        if (mine !== latest.current) return;
        setData(d);
        setError(null);
      })
      .catch((e) => {
        if (mine === latest.current) setError(errText(e));
      });
  }, [path]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, load };
}

/** Runs one action at a time and keeps what came of it; each area shows the message in its own style. */
export function useRun() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (f: () => Promise<string | void>) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const text = await f();
      if (text) setMessage({ ok: true, text });
    } catch (e) {
      setMessage({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };
  return { busy, run, message, setMessage };
}
