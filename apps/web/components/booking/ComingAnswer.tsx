"use client";

import { useState } from "react";
import { BOOKING_PATHS, type BookingDetailDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import styles from "../customer-dashboard/dash.module.css";

/** Asked from a day and a half before: the first reminder comes a day before. */
const ASK_HOURS = 36;

export function canSayComing(booking: Pick<BookingDetailDto, "status" | "slotStart">, now = Date.now()): boolean {
  const left = new Date(booking.slotStart).getTime() - now;
  return booking.status === "CONFIRMED" && left > 0 && left <= ASK_HOURS * 3_600_000;
}

/** "Are you coming?" under a customer's next appointment, the same two answers as in the reminder. */
export function ComingAnswer({ booking, onSaid, onChangeTime }: { booking: BookingDetailDto; onSaid: (updated: BookingDetailDto) => void; onChangeTime: (booking: BookingDetailDto) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!canSayComing(booking)) return null;
  if (booking.customerComingAt)
    return (
      <p className={styles.meta} role="status" style={{ marginTop: 10 }}>
        <span className={`${styles.badge} ${styles.badgeGreen}`}>The salon knows you are coming</span>
      </p>
    );

  async function say() {
    setBusy(true);
    setError(null);
    try {
      onSaid(await apiFetch<BookingDetailDto>(`${BOOKING_PATHS.bookings}/${booking.id}/${BOOKING_PATHS.coming}`, { method: "POST" }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not tell the salon. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ marginTop: 12, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
      <strong>Are you coming?</strong>
      <button type="button" className={styles.btnPrimary} disabled={busy} onClick={() => void say()}>
        I’m coming
      </button>
      <button type="button" className={styles.btn} disabled={busy} onClick={() => onChangeTime(booking)}>
        Change the time
      </button>
      {error && <p className={styles.error} role="alert">{error}</p>}
    </div>
  );
}
