"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatTip, type BookingDetailDto, type TipVisitDto } from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { tipsOn, useTipWords, type EligibleVisit } from "../../lib/tips";
import dash from "../customer-dashboard/dash.module.css";

const ask = (body: { bookingIds?: string[]; queueEntryIds?: string[] }) => apiFetch<EligibleVisit[]>("tips/me/eligible", { method: "POST", body: JSON.stringify(body) });

/** Which of the listed bookings can be tipped. One request per page of bookings, none while tips are off. */
export function useTipEligibility(items: BookingDetailDto[] | null): Map<string, EligibleVisit> {
  const [found, setFound] = useState<Map<string, EligibleVisit>>(new Map());
  const ids = (items ?? []).filter((b) => b.status === "COMPLETED").map((b) => b.id).join(",");
  useEffect(() => {
    if (!ids) return;
    let alive = true;
    void (async () => {
      if (!(await tipsOn())) return;
      const all = ids.split(",");
      const pages = await Promise.all(Array.from({ length: Math.ceil(all.length / 50) }, (_, i) => ask({ bookingIds: all.slice(i * 50, i * 50 + 50) }).catch(() => [])));
      if (alive) setFound(new Map(pages.flat().flatMap((v) => (v.bookingId ? [[v.bookingId, v] as const] : []))));
    })();
    return () => {
      alive = false;
    };
  }, [ids]);
  return found;
}

/** "Tip Your Stylist" and what was already given, under one completed visit. */
export function TipVisitAction({ visit }: { visit: EligibleVisit | undefined }) {
  const { t } = useTipWords();
  if (!visit) return null;
  const q = visit.bookingId ? `bookingId=${visit.bookingId}` : `queueEntryId=${visit.queueEntryId}`;
  return (
    <div className={dash.actions} style={{ marginTop: 10 }} data-testid="tip-visit">
      {visit.canTip && <Link className={dash.btnPrimary} href={`/account/tips/new?${q}`}>{t("tipStylist")}</Link>}
      <span className={dash.meta}>{visit.tippedPaise > 0 ? `${t("alreadyTipped")}: ${formatTip(visit.tippedPaise)}` : visit.names.join(", ")}</span>
    </div>
  );
}

export function QueueTipAction({ queueEntryId }: { queueEntryId: string }) {
  const [visit, setVisit] = useState<EligibleVisit | undefined>();
  useEffect(() => {
    let alive = true;
    void tipsOn().then((on) => (on ? ask({ queueEntryIds: [queueEntryId] }) : [])).then((v) => alive && setVisit(v[0]), () => undefined);
    return () => {
      alive = false;
    };
  }, [queueEntryId]);
  return visit ? <TipVisitAction visit={visit} /> : null;
}

/** On a digital invoice: the staff of that visit, what was tipped, and a way to tip. */
export function InvoiceTip({ invoiceId }: { invoiceId: string }) {
  const { t } = useTipWords();
  const [visit, setVisit] = useState<TipVisitDto | null>(null);
  useEffect(() => {
    let alive = true;
    void tipsOn().then((on) => (on ? apiFetch<TipVisitDto>(`tips/me/visit?invoiceId=${invoiceId}`) : null)).then((v) => alive && setVisit(v), () => undefined);
    return () => {
      alive = false;
    };
  }, [invoiceId]);
  if (!visit) return null;
  const tipped = visit.people.reduce((a, p) => a + p.alreadyTippedPaise, 0);
  const ready = visit.people.filter((p) => p.canReceive);
  if (!tipped && !ready.length) return null;
  return (
    <div style={{ marginTop: 14 }} data-testid="invoice-tip">
      {ready.length > 0 && <p className={dash.meta}>{t("invite")}</p>}
      <div className={dash.actions} style={{ marginTop: 6 }}>
        {ready.length > 0 && <Link className={dash.btnPrimary} href={`/account/tips/new?invoiceId=${invoiceId}${visit.bill ? "&at=bill" : ""}`}>{t("tipStylist")}</Link>}
        <span className={dash.meta}>{tipped > 0 ? `${t("alreadyTipped")}: ${formatTip(tipped)}` : ready.map((p) => p.name).join(", ")}</span>
      </div>
    </div>
  );
}
