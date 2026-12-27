"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, apiFetchBlob, ApiError } from "../../lib/api";
import { triggerBlobDownload } from "../owner/format";

export const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : "That did not work. Please try again.");

/** Loads one path; `reload` asks again and keeps the old data on screen meanwhile. */
export function useLoad<T>(path: string) {
  const [state, setState] = useState<{ path: string; data: T | null; error: string | null }>({ path, data: null, error: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    apiFetch<T>(path).then(
      (data) => alive && setState({ path, data, error: null }),
      (e) => alive && setState((cur) => ({ path, data: cur.path === path ? cur.data : null, error: messageOf(e) })),
    );
    return () => {
      alive = false;
    };
  }, [path, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data: state.path === path ? state.data : null, error: state.path === path ? state.error : null, reload };
}

/** One button press at a time, with its message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const run = useCallback(async (fn: () => Promise<unknown>, done?: string): Promise<boolean> => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
      if (done) setNote({ tone: "ok", text: done });
      return true;
    } catch (e) {
      setNote({ tone: "error", text: messageOf(e) });
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, note, run };
}

export const send = (method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown) => apiFetch<unknown>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
export const download = (path: string, name: string) => apiFetchBlob(path).then(({ blob, filename }) => triggerBlobDownload(blob, filename ?? name));
export const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "—");
