"use client";

import { useEffect, useState } from "react";
import { DASHBOARD_PATHS, type SalonIntakeDto, type SalonIntakeInput } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { Banner, Btn, Card } from "./parts";
import ui from "./owner.module.css";

const ROWS = [
  { key: "bookingsPaused", label: "Online booking", on: "Customers can book appointments online.", off: "Closed: no new online bookings. Existing bookings stay, and you can still add in-shop appointments." },
  { key: "noShowEnabled", label: "No-show", on: "You can mark a customer who did not arrive as a no-show. Your shop's no-show charge applies.", off: "Off: nobody can be marked no-show and no no-show charge applies. Bookings work as usual." },
] as const;

const QUEUE_TEXT = {
  open: "Customers can join the live queue. Switch it off to close the queue for today.",
  today: "Customers cannot join for the rest of today. It opens again by itself on your next working day. People already waiting keep their place, bookings are not affected, and you can still add customers yourself.",
  untilReopened: "Customers cannot join until you open it again. People already waiting keep their place, bookings are not affected, and you can still add customers yourself.",
};

/** What the live-queue switch sends. Closing is for today unless the owner asks for longer. */
export const QUEUE_INTAKE = {
  open: { queuePaused: false, queueClosedToday: false },
  closeForToday: { queuePaused: false, queueClosedToday: true },
  closeUntilReopened: { queuePaused: true, queueClosedToday: false },
} satisfies Record<string, SalonIntakeInput>;

/** Stop new queue joins or online bookings while the shop stays open. The server is the source of truth. */
export function IntakeControls({ salonId, refreshKey, onChanged }: {
  salonId: string;
  /** Reload when this changes: the queue was closed or opened elsewhere on the page. */
  refreshKey?: string | null;
  onChanged?: () => void;
}) {
  const url = `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.intake}`;
  const [data, setData] = useState<SalonIntakeDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    apiFetch<SalonIntakeDto>(url)
      .then((d) => alive && setData(d))
      .catch((err) => alive && setError(err instanceof ApiError ? err.message : "Could not load this setting."));
    return () => {
      alive = false;
    };
  }, [url, refreshKey]);

  async function save(change: SalonIntakeInput) {
    setBusy(true);
    setError(null);
    try {
      setData(await apiFetch<SalonIntakeDto>(url, { method: "PATCH", body: JSON.stringify(change) }));
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save this setting.");
    } finally {
      setBusy(false);
    }
  }

  const queueOpen = data ? !data.queuePaused && !data.queueClosedToday : false;

  return (
    <Card title="Queue, booking and no-show" sub="Your shop stays open and visible to customers">
      {error && <Banner tone="error">{error}</Banner>}
      <div className={ui.toggleRow}>
        <div>
          <div className={ui.listTitle} style={{ whiteSpace: "normal" }}>
            Live queue: {!data ? "…" : queueOpen ? "Open" : data.queuePaused ? "Closed until you reopen it" : "Closed for today"}
          </div>
          <div className={ui.cardSub}>
            {!data ? "Loading…" : queueOpen ? QUEUE_TEXT.open : data.queuePaused ? QUEUE_TEXT.untilReopened : QUEUE_TEXT.today}
          </div>
          {data && !data.queuePaused && (
            <Btn small style={{ margin: "8px 0" }} disabled={busy} onClick={() => void save(QUEUE_INTAKE.closeUntilReopened)}>
              {queueOpen ? "Close until I reopen it" : "Keep closed until I reopen it"}
            </Btn>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={queueOpen}
          aria-label="Live queue open for customers"
          className={`${ui.switch} ${queueOpen ? ui.switchOn : ""}`}
          disabled={!data || busy}
          onClick={() => void save(queueOpen ? QUEUE_INTAKE.closeForToday : QUEUE_INTAKE.open)}
        />
      </div>
      {ROWS.map((r) => {
        // Online booking's key means "paused"; no-show means "enabled".
        const accepting = data ? (r.key === "noShowEnabled" ? data[r.key] : !data[r.key]) : false;
        return (
          <div key={r.key} className={ui.toggleRow}>
            <div>
              <div className={ui.listTitle} style={{ whiteSpace: "normal" }}>
                {r.label}: {data ? (r.key === "noShowEnabled" ? (accepting ? "On" : "Off") : accepting ? "Open" : "Closed") : "…"}
              </div>
              <div className={ui.cardSub}>{data ? (accepting ? r.on : r.off) : "Loading…"}</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={accepting}
              aria-label={r.key === "noShowEnabled" ? "Use no-show" : `${r.label} open for customers`}
              className={`${ui.switch} ${accepting ? ui.switchOn : ""}`}
              disabled={!data || busy}
              onClick={() => data && void save({ [r.key]: !data[r.key] })}
            />
          </div>
        );
      })}
    </Card>
  );
}
