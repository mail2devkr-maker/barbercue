"use client";

import { useEffect, useState } from "react";
import { DASHBOARD_PATHS } from "@barbercue/shared";
import type { OwnerGuestCustomersDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { segmentLabel } from "../../lib/customer-crm";
import { VisitFeedback } from "../owner/VisitFeedback";
import styles from "./dashboard.module.css";

/**
 * Live Queue customers who have no FastQue account (QR guests and people the shop added at the counter). The account-based
 * directory cannot list them, so they are shown here by the phone they gave, with the same new / repeat / frequent markers.
 */
export function GuestCustomersPanel({ salonId }: { salonId: string }) {
  const [data, setData] = useState<OwnerGuestCustomersDto | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch<OwnerGuestCustomersDto>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.customers}/guests`)
      .then((r) => { if (!cancelled) setData(r); })
      .catch((e: unknown) => { if (!cancelled && e instanceof ApiError) setHidden(true); });
    return () => { cancelled = true; };
  }, [salonId]);

  if (hidden || !data || data.items.length === 0) return null;
  return (
    <section aria-label="Live Queue customers without an account" style={{ margin: "24px 0" }}>
      <h2 className={styles.pageTitle} style={{ fontSize: 20 }}>Live Queue customers without an account</h2>
      <p className={styles.pageSubtitle}>
        People who joined by scanning your QR or were added at the counter. Listed by the phone number they gave.
        {data.truncated ? " Showing the most recent." : ""}
      </p>
      <ul className={styles.rowList} style={{ margin: "12px 0" }}>
        {data.items.map((g) => {
          const seg = segmentLabel(g.segment);
          return (
            <li key={g.phone} className={styles.row}>
              <div style={{ minWidth: 0, flex: "1 1 220px" }}>
                <span className={styles.rowTitle}>{g.name ?? "No name given"} · {g.phone}</span>
                <div className={styles.rowMeta}>
                  {g.completedVisits} completed of {g.totalVisits} visit{g.totalVisits === 1 ? "" : "s"} · {g.joinedVia === "QR_GUEST" ? "Joined by QR" : "Added by shop"} · Last visit {new Date(g.lastVisitAt).toLocaleDateString()}
                </div>
                <VisitFeedback feedback={g.feedback} phone={g.phone} customerName={g.name} />
              </div>
              {seg && (
                <span style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.03em", padding: "3px 10px", borderRadius: 999, color: "var(--bc-muted)", background: "var(--bc-surface)", border: "1px solid var(--bc-border)" }}>
                  {seg}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
