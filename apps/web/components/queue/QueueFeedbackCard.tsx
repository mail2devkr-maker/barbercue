"use client";

import { useEffect, useState } from "react";
import { QUEUE_ENTRIES_PATH, type QueueFeedbackDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import styles from "./queue.module.css";

/**
 * Feedback for a finished Live Queue visit. Works for a signed-in customer and for a QR guest
 * (guestAccessToken). Review needs a booking, so this posts to its own endpoint.
 */
export function QueueFeedbackCard({ entryId, guestAccessToken, linkToken }: {
  entryId: string;
  guestAccessToken?: string | null;
  /** From the feedback link the shop sent (no account or ticket needed). */
  linkToken?: string | null;
}) {
  const guest = Boolean(guestAccessToken);
  const headers: Record<string, string> | undefined = linkToken ? { "X-Feedback-Token": linkToken } : guestAccessToken ? { "X-Queue-Guest-Token": guestAccessToken } : undefined;
  const path = `${QUEUE_ENTRIES_PATH}/${entryId}/${linkToken ? "link-feedback" : guest ? "guest-feedback" : "feedback"}`;
  const [loaded, setLoaded] = useState(false);
  const [done, setDone] = useState<QueueFeedbackDto | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [salonName, setSalonName] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch<QueueFeedbackDto | { salonName: string; feedback: QueueFeedbackDto | null } | null>(path, { headers })
      .then((row) => {
        if (cancelled) return;
        if (row && "salonName" in row) { setSalonName(row.salonName); setDone(row.feedback); } else setDone(row);
        setLoaded(true);
      })
      .catch(() => { if (!cancelled) { setInvalid(Boolean(linkToken)); setLoaded(true); } });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, guestAccessToken, linkToken]);

  if (!loaded) return null;
  if (invalid) return <p className={styles.ticketDetail} role="alert">This feedback link is not valid any more.</p>;
  if (done) {
    return <p className={styles.ticketDetail} role="status">Thank you for your feedback ({"★".repeat(done.rating)}).</p>;
  }

  async function submit() {
    if (!rating || busy) return;
    setBusy(true); setError(null);
    try {
      const row = await apiFetch<QueueFeedbackDto>(path, {
        method: "POST", headers, body: JSON.stringify({ rating, ...(comment.trim() ? { comment: comment.trim() } : {}) }),
      });
      setDone(row);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setDone({ id: "", queueEntryId: entryId, rating, comment: null, createdAt: "" });
      } else {
        setError(e instanceof ApiError ? e.message : "Could not send your feedback. Please try again.");
      }
    } finally { setBusy(false); }
  }

  return (
    <div className={styles.customerCancelWrap} aria-label="Rate your visit">
      <p className={styles.ticketDetail}><strong>How was your visit{salonName ? ` to ${salonName}` : ""}?</strong></p>
      <div role="radiogroup" aria-label="Rating" style={{ display: "flex", gap: 6, fontSize: 28 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`}
            onClick={() => setRating(n)} style={{ background: "none", border: 0, cursor: "pointer", color: n <= rating ? "#f5a623" : "#999", fontSize: "inherit", padding: 0 }}>
            {n <= rating ? "★" : "☆"}
          </button>
        ))}
      </div>
      <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} rows={3}
        placeholder="Tell us more (optional)" aria-label="Feedback comment" style={{ width: "100%", marginTop: 8 }} />
      <button type="button" onClick={() => void submit()} disabled={!rating || busy} style={{ marginTop: 8 }}>
        {busy ? "Sending…" : "Send feedback"}
      </button>
      {error && <p className={styles.errorText} role="alert">{error}</p>}
    </div>
  );
}
