"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { TIP_STATUS_LABEL, formatTip, type TipDisputeReason, type TipOrderDto, type TipPaymentStatus } from "@barbercue/shared";
import { apiFetch, apiFetchBlob, ApiError } from "../../lib/api";
import { useTipWords } from "../../lib/tips";
import dash from "../customer-dashboard/dash.module.css";
import { DashIcon } from "../customer-dashboard/icons";
import { triggerBlobDownload } from "../owner/format";
import { StaffPhoto } from "./TipFlow";
import s from "./tips.module.css";

interface Page { totalPaise: number; items: TipOrderDto[]; nextCursor: string | null }
export interface MyDispute { id: string; allocationId: string; reason: TipDisputeReason; status: "OPEN" | "IN_REVIEW" | "RESOLVED" | "REJECTED"; answer: string | null; createdAt: string }

export const DISPUTE_REASONS: Record<TipDisputeReason, { en: string; hi: string }> = {
  WRONG_PERSON: { en: "Wrong person", hi: "गलत व्यक्ति" },
  NOT_RECEIVED: { en: "Money not received", hi: "पैसा नहीं मिला" },
  WRONG_AMOUNT: { en: "Wrong amount", hi: "गलत रकम" },
  DUPLICATE: { en: "Paid twice", hi: "दो बार भुगतान" },
  ACCOUNT_PROBLEM: { en: "Problem with the account", hi: "खाते में समस्या" },
  OTHER: { en: "Something else", hi: "कुछ और" },
};
export const DISPUTE_STATUS: Record<MyDispute["status"], { en: string; hi: string }> = {
  OPEN: { en: "Sent to FastQue", hi: "FastQue को भेजा गया" },
  IN_REVIEW: { en: "FastQue is checking", hi: "FastQue जाँच रहा है" },
  RESOLVED: { en: "Solved", hi: "हल हो गया" },
  REJECTED: { en: "Closed", hi: "बंद" },
};

const tone = (st: TipPaymentStatus) => (st === "CONFIRMED" ? dash.badgeGreen : st === "FAILED" ? dash.badgeRed : st === "UNVERIFIED" || st === "PENDING" ? dash.badgeAmber : dash.badgeNavy);
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

/** Account → My Tips Given. */
export function MyTipsGiven() {
  const { t, pick } = useTipWords();
  const [page, setPage] = useState<Page | null>(null);
  const [disputes, setDisputes] = useState<MyDispute[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);

  const load = useCallback(
    (cursor?: string) =>
      apiFetch<Page>(`tips/me/orders${cursor ? `?cursor=${cursor}` : ""}`).then(
        (p) => {
          setError(null);
          setPage((cur) => (cursor && cur ? { ...p, items: [...cur.items, ...p.items] } : p));
        },
        (e) => setError(e instanceof ApiError && e.status < 500 ? e.message : t("loadFailed")),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- wording may change language without reloading the list
    [],
  );
  const loadDisputes = useCallback(() => apiFetch<MyDispute[]>("tips/me/disputes").then(setDisputes, () => undefined), []);
  useEffect(() => {
    void Promise.resolve().then(() => Promise.all([load(), loadDisputes()]));
  }, [load, loadDisputes]);

  const download = (o: TipOrderDto) =>
    apiFetchBlob(`tips/me/orders/${o.id}/receipt.pdf`).then(({ blob, filename }) => triggerBlobDownload(blob, filename ?? `tip-receipt-${o.reference}.pdf`), (e) => setError(e instanceof ApiError ? e.message : t("loadFailed")));

  return (
    <div className={dash.page}>
      <div className={dash.pageHead}>
        <div>
          <h1 className={dash.title}>{t("myTips")}</h1>
          {page && <p className={dash.sub}>{t("totalGiven")}: <strong>{formatTip(page.totalPaise)}</strong></p>}
        </div>
      </div>
      {error && <p className={dash.error} role="alert">{error}</p>}
      {!page && !error && <div className={dash.skeleton} style={{ height: 160 }} aria-busy="true" />}
      {page && page.items.length === 0 && (
        <div className={dash.empty}>
          <span className={dash.emptyIcon}><DashIcon name="heart" size={26} /></span>
          <p>{t("noTipsYet")}</p>
          <Link href="/account/bookings?tab=completed" className={dash.btn}>My Appointments</Link>
        </div>
      )}
      <div className={dash.list}>
        {page?.items.map((o) => {
          const again = o.bookingId ? `bookingId=${o.bookingId}` : o.queueEntryId ? `queueEntryId=${o.queueEntryId}` : null;
          return (
            <article key={o.id} className={dash.card} data-testid="tip-given">
              <div className={dash.cardHead} style={{ alignItems: "start" }}>
                <div className={dash.rowMain}>
                  <h2 className={dash.rowTitle}>{o.salonName}</h2>
                  <p className={dash.meta}>{when(o.confirmedAt ?? o.createdAt)}</p>
                  <p className={dash.meta}>{o.reference}{o.invoiceNumber ? ` · ${o.invoiceNumber}` : ""}{o.bookingId ? ` · #${o.bookingId.slice(0, 8).toUpperCase()}` : ""}</p>
                  {o.paymentReference && <p className={dash.meta} style={{ overflowWrap: "anywhere" }}>{o.paymentReference}</p>}
                </div>
                <div style={{ display: "grid", gap: 6, justifyItems: "end" }}>
                  <span className={`${dash.badge} ${tone(o.status)}`}>{pick(TIP_STATUS_LABEL[o.status])}</span>
                  <span className={dash.amount}>{formatTip(o.totalPaise)}</span>
                </div>
              </div>
              <div className={s.stack}>
                {o.allocations.map((a) => {
                  const d = disputes.find((x) => x.allocationId === a.id);
                  return (
                    <div key={a.id} className={s.stack}>
                      <div className={s.personHead}>
                        <StaffPhoto name={a.staffName} url={a.staffPhotoUrl} />
                        <div style={{ flex: 1 }}>
                          <p className={s.name}>{a.staffName} · {formatTip(a.amountPaise)}</p>
                          <p className={dash.meta}>{a.services.join(", ")}</p>
                          {a.refundedPaise > 0 && <p className={dash.meta}>{pick(TIP_STATUS_LABEL.REFUNDED)}: {formatTip(a.refundedPaise)}</p>}
                        </div>
                      </div>
                      {d && <p className={dash.meta}>{pick(DISPUTE_REASONS[d.reason])}: {pick(DISPUTE_STATUS[d.status])}{d.answer ? ` · ${d.answer}` : ""}</p>}
                      {asking === a.id && <DisputeForm path={`tips/me/allocations/${a.id}/disputes`} onDone={() => { setAsking(null); void loadDisputes(); }} onCancel={() => setAsking(null)} />}
                      {(!d || d.status === "RESOLVED" || d.status === "REJECTED") && asking !== a.id && (o.confirmedAt || o.status === "UNVERIFIED") && (
                        <div><button type="button" className={dash.btnGhost} onClick={() => setAsking(a.id)}>{t("problem")}</button></div>
                      )}
                    </div>
                  );
                })}
                {o.message && <p className={dash.meta}>“{o.message}”</p>}
                <div className={dash.actions}>
                  {o.confirmedAt && <button type="button" className={dash.btn} onClick={() => void download(o)}>{t("receipt")} (PDF)</button>}
                  {again && <Link className={dash.btnGhost} href={`/account/tips/new?${again}`}>{o.status === "FAILED" ? t("retry") : t("another")}</Link>}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {page?.nextCursor && <div><button type="button" className={dash.btn} onClick={() => void load(page.nextCursor!)}>Load more</button></div>}
    </div>
  );
}

/** "Report a problem" for one tip; used by the customer and by the staff member. */
export function DisputeForm({ path, onDone, onCancel }: { path: string; onDone: () => void; onCancel: () => void }) {
  const { t, pick } = useTipWords();
  const [reason, setReason] = useState<TipDisputeReason>("NOT_RECEIVED");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(path, { method: "POST", body: JSON.stringify({ reason, ...(details.trim() ? { details: details.trim() } : {}) }) });
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("loadFailed"));
      setBusy(false);
    }
  };
  return (
    <div className={s.stack}>
      <label className={s.label}>
        {t("problem")}
        <select className={s.input} value={reason} onChange={(e) => setReason(e.target.value as TipDisputeReason)}>
          {Object.entries(DISPUTE_REASONS).map(([k, v]) => <option key={k} value={k}>{pick(v)}</option>)}
        </select>
      </label>
      <textarea className={s.input} rows={2} maxLength={500} aria-label={t("problem")} value={details} onChange={(e) => setDetails(e.target.value)} />
      {error && <p className={s.error} role="alert">{error}</p>}
      <div className={dash.actions}>
        <button type="button" className={dash.btnPrimary} disabled={busy} onClick={() => void send()}>{t("problem")}</button>
        <button type="button" className={dash.btn} onClick={onCancel}>{t("cancel")}</button>
      </div>
    </div>
  );
}
