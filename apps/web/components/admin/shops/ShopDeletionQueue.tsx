"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, ApiError } from "../../../lib/api";
import { Button } from "../../ui/Button";
import s from "./owner-reset-link.module.css";

export type ShopDeletion = {
  id: string;
  publicId: string;
  name: string;
  state: "REQUESTED" | "DELETED" | "EXPIRED";
  statusBeforeDeletion: string | null;
  reason: string | null;
  requestedAt: string;
  requestedBy: string | null;
  deletedAt: string | null;
  deletedBy: string | null;
  restoreUntil: string | null;
  ownerEmail: string | null;
};

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "");

/**
 * Super Admin's shop deletion queue (owner decision 3 Dec 2026): requested shops wait here for
 * Confirm deletion (authenticator code) or Cancel deletion; confirmed deletions can be restored
 * for 30 days. Nothing is physically deleted.
 */
export function ShopDeletionQueue({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const [items, setItems] = useState<ShopDeletion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ id: string; action: "confirm" | "restore" } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await apiFetch<ShopDeletion[]>("admin/shop-deletions"));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load deletion requests.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function run(id: string, action: "confirm" | "cancel" | "restore", body?: object) {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`admin/shop-deletions/${id}/${action}`, { method: "POST", body: JSON.stringify(body ?? {}) });
      setPending(null);
      setCode("");
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!items || items.length === 0) return error ? <p className={s.error}>{error}</p> : null;

  return (
    <section aria-label="Shop deletion requests" style={{ margin: "16px 0", padding: 16, border: "1px solid var(--bc-border)", borderRadius: 16 }}>
      <h2 style={{ margin: "0 0 8px", fontSize: "1.15rem" }}>Shop deletion requests</h2>
      <p className={s.muted}>Requested shops are hidden from the dashboard. Confirmed deletions are hidden from customers and can be restored for 30 days.</p>
      {error && <p className={s.error} role="alert">{error}</p>}
      <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
        {items.map((item) => (
          <div key={item.id} style={{ padding: 12, border: "1px solid var(--bc-border)", borderRadius: 12 }}>
            <strong>{item.name}</strong> <small>{item.publicId}</small>
            <p className={s.muted}>
              {item.state === "REQUESTED" && <>Deletion requested by {item.requestedBy ?? "unknown"} on {fmt(item.requestedAt)}</>}
              {item.state === "DELETED" && <>Deleted by {item.deletedBy ?? "unknown"} on {fmt(item.deletedAt)} · restore until {fmt(item.restoreUntil)}</>}
              {item.state === "EXPIRED" && <>Deleted on {fmt(item.deletedAt)} · restore window over</>}
            </p>
            {item.reason && <p className={s.text}>Reason: {item.reason}</p>}
            {item.ownerEmail && <p className={s.muted}>Owner: {item.ownerEmail}</p>}
            {pending?.id === item.id ? (
              <div className={s.actions}>
                <input
                  className={s.input}
                  style={{ maxWidth: 180, marginTop: 0 }}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="Authenticator code"
                  aria-label="Authenticator code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                />
                <Button type="button" disabled={busy || code.length !== 6} onClick={() => void run(item.id, pending.action, { totpCode: code })}>
                  {busy ? "Working…" : pending.action === "confirm" ? "Confirm deletion" : "Restore shop"}
                </Button>
                <Button type="button" variant="secondary" onClick={() => { setPending(null); setCode(""); }}>Back</Button>
              </div>
            ) : (
              <div className={s.actions}>
                {item.state === "REQUESTED" && (
                  <>
                    <Button type="button" onClick={() => setPending({ id: item.id, action: "confirm" })}>Confirm deletion</Button>
                    <Button type="button" variant="secondary" disabled={busy} onClick={() => void run(item.id, "cancel")}>Cancel deletion</Button>
                  </>
                )}
                {item.state === "DELETED" && (
                  <Button type="button" variant="outline" onClick={() => setPending({ id: item.id, action: "restore" })}>Restore shop</Button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
