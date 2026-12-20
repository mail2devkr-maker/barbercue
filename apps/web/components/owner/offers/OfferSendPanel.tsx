"use client";

import { useEffect, useState } from "react";
import type { OfferDto, OfferRecipientsDto, OfferSendResultDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../../lib/api";
import { whatsappLink, whatsappNumber } from "../../../lib/whatsapp";
import { Banner, Btn } from "../parts";
import ui from "../owner.module.css";

/** Send one published offer to the shop's customers: a single press for app notifications, and a
 * WhatsApp button per customer (WhatsApp opens one chat at a time; the owner presses Send there). */
export function OfferSendPanel({ base, offer }: { base: string; offer: OfferDto }) {
  const path = `${base}/offers/${offer.id}`;
  const [data, setData] = useState<OfferRecipientsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<OfferRecipientsDto>(`${path}/recipients`)
      .then((d) => { if (active) setData(d); })
      .catch((err) => { if (active) setError(err instanceof ApiError ? err.message : "Could not load your customers."); });
    return () => { active = false; };
  }, [path]);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch<OfferSendResultDto>(`${path}/send`, { method: "POST" });
      setNotice(`Offer sent to ${result.sent} customer${result.sent === 1 ? "" : "s"}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send the offer.");
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <div className={ui.mt12}><Banner tone="error">{error}</Banner></div>;
  if (!data) return <p className={ui.hint} role="status">Finding your customers…</p>;
  const url = typeof window === "undefined" ? data.bookPath : `${window.location.origin}/${data.bookPath}`;

  return (
    <div className={ui.mt12}>
      <p className={ui.hint}>
        {data.total} customer{data.total === 1 ? "" : "s"} of your shop can get this offer. It is sent automatically when first published; you can send it again once a day.
      </p>
      {notice && <Banner tone="info">{notice}</Banner>}
      {error && <Banner tone="error">{error}</Banner>}
      <Btn variant="primary" icon="check" disabled={busy || data.total === 0 || notice !== null} onClick={() => void send()}>
        {busy ? "Sending…" : `Send offer to all ${data.total}`}
      </Btn>
      <ul>
        {data.recipients.filter((r) => whatsappNumber(r.phone)).map((r) => (
          <li key={r.customerId} className={ui.rowWrap}>
            <span>{r.name}</span>
            <a href={whatsappLink(`Hello ${r.name}, ${data.shopName}: ${offer.title}. Book here: ${url}`, r.phone)} target="_blank" rel="noopener noreferrer">
              Send on WhatsApp
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
