"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DASHBOARD_PATHS, type VisitAnswerDto, type VisitCheckDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { newIdempotencyKey } from "../../lib/idempotency";
import { getRealtimeSocket, onReconnect } from "../../lib/realtime";
import { formatMoney, formatShopDate, formatShopTime } from "../owner/format";
import { Banner, Btn, Card } from "../owner/parts";
import ui from "../owner/owner.module.css";

const SHORT = 3;

export function answerVisitPath(bookingId: string): string {
  return `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.bookings}/${bookingId}/${DASHBOARD_PATHS.visit}`;
}

/**
 * "Did the customer come?" for appointments whose time is over and which nobody closed in the Live
 * Queue. Yes counts the visit (earnings, reviews, reports), no closes it - with the shop's own no-show
 * charge only where the owner switched no-show on, and then only after a second tap. Nothing is shown
 * when there is nothing to answer. An answered row stays until the page is opened again, so a wrong tap
 * can be put right at once.
 */
export function VisitChecks({ salonId, onAnswered }: { salonId: string; onAnswered?: () => void }) {
  const [rows, setRows] = useState<VisitCheckDto[]>([]);
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  // The bookings answered on this screen, for the callbacks that outlive a render.
  const mine = useRef(new Set<string>());
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  const load = useCallback(() => {
    apiFetch<VisitCheckDto[]>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.visitChecks}`)
      .then((next) => {
        // What was answered here stays in its place, with its answer.
        setRows((cur) => {
          const kept = cur.filter((row) => mine.current.has(row.bookingId) && !next.some((n) => n.bookingId === row.bookingId));
          return [...next, ...kept].sort((a, b) => b.slotStart.localeCompare(a.slotStart));
        });
      })
      .catch(() => {
        /* an extra on this page: without it the page works as before */
      });
  }, [salonId]);

  useEffect(() => {
    load();
    return onReconnect(load);
  }, [load]);

  // Another person of the shop answered: their row leaves this list too.
  useEffect(() => {
    const socket = getRealtimeSocket();
    const closed = (payload: { salonId: string; bookingId: string }) => {
      if (payload.salonId !== salonId || mine.current.has(payload.bookingId)) return;
      setRows((cur) => cur.filter((row) => row.bookingId !== payload.bookingId));
    };
    socket.on("booking.corrected", closed);
    return () => {
      socket.off("booking.corrected", closed);
    };
  }, [salonId]);

  async function answer(row: VisitCheckDto, came: boolean) {
    setBusy(row.bookingId);
    setError(null);
    // Noted before the server answers: its realtime message can arrive first and must not remove the row.
    const first = !mine.current.has(row.bookingId);
    mine.current.add(row.bookingId);
    try {
      await apiFetch<VisitAnswerDto>(answerVisitPath(row.bookingId), {
        method: "POST",
        headers: { "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({ came }),
      });
      setAnswers((cur) => ({ ...cur, [row.bookingId]: came }));
      setAsking(null);
      onAnswered?.();
    } catch (err) {
      if (first) mine.current.delete(row.bookingId);
      setError(err instanceof ApiError ? err.message : "Could not save your answer. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  if (rows.length === 0) return null;
  const shown = all ? rows : rows.slice(0, SHORT);
  return (
    <div style={{ marginBottom: 16 }}>
    <Card title="Did these customers come?" sub="These appointments are over but were never closed. One tap keeps your visits and earnings right.">
      {error && <Banner tone="error">{error}</Banner>}
      <ul className={ui.list}>
        {shown.map((row) => {
          const said = answers[row.bookingId];
          const working = busy === row.bookingId;
          return (
            <li key={row.bookingId} className={ui.listRow} style={{ flexWrap: "wrap" }}>
              <div className={ui.listMain} style={{ flexBasis: 200 }}>
                <div className={ui.listTitle}>{row.serviceName}</div>
                <div className={ui.cardSub}>
                  {formatShopDate(row.slotStart, row.salonTimezone)} · {formatShopTime(row.slotStart, row.salonTimezone)}
                  {row.guestName ? <> · <span translate="no">{row.guestName}</span></> : null}
                  {row.phoneEnding ? ` · ••••${row.phoneEnding}` : ""}
                  {row.staffName ? <> · <span translate="no">{row.staffName}</span></> : null}
                </div>
              </div>
              {asking === row.bookingId ? (
                <div className={ui.stackSm} style={{ flexBasis: "100%" }}>
                  <div className={ui.cardSub}>
                    <span>This counts as a no-show. Charge under your shop rules:</span> <strong>{formatMoney(row.charge ?? 0, row.currency)}</strong>
                  </div>
                  <div className={ui.rowWrap}>
                    <Btn small variant="danger" disabled={working} onClick={() => void answer(row, false)}>
                      Confirm: did not come
                    </Btn>
                    <Btn small disabled={working} onClick={() => setAsking(null)}>
                      Go back
                    </Btn>
                  </div>
                </div>
              ) : said === undefined ? (
                <div className={ui.rowWrap}>
                  <Btn small variant="primary" disabled={working} onClick={() => void answer(row, true)}>
                    Yes, came
                  </Btn>
                  <Btn small disabled={working} onClick={() => (row.charge ? setAsking(row.bookingId) : void answer(row, false))}>
                    Did not come
                  </Btn>
                </div>
              ) : (
                <div className={ui.rowWrap} role="status">
                  <span className={`${ui.badge} ${said ? ui.badgeOk : ui.badgeWarn}`}>{said ? "Saved: came" : "Saved: did not come"}</span>
                  <Btn small disabled={working} onClick={() => void answer(row, !said)}>
                    Change
                  </Btn>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {rows.length > SHORT && (
        <Btn small onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? "Show less" : `Show all (${rows.length})`}
        </Btn>
      )}
    </Card>
    </div>
  );
}
