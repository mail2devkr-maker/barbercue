"use client";

import { useCallback, useEffect, useState } from "react";
import { DASHBOARD_PATHS, winBackWhatsAppText } from "@barbercue/shared";
import type { WinBackDto, WinBackPersonDto, WinBackSendResultDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { useSiteLanguage } from "../../lib/site-language/use-site-language";
import { whatsappLink, whatsappNumber } from "../../lib/whatsapp";
import { Button } from "../ui/Button";
import type { ShopLink } from "./use-shop-link";
import styles from "./dashboard.module.css";
import invite from "./invite.module.css";

const SHORT = 5;
const DAY = 86_400_000;

const daysAgo = (iso: string) => Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / DAY));

/**
 * Customers whose last visit is a month or more ago. One press sends the message in the app to those with an account;
 * the others get a WhatsApp message that opens ready to send on the shop's own phone. The app message goes to each person once a month at most.
 * Shows nothing when everyone has been here lately.
 */
export function WinBackPanel({ salonId, shop }: { salonId: string; shop: ShopLink | null }) {
  const { language } = useSiteLanguage();
  const base = `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.winBack}`;
  const [data, setData] = useState<WinBackDto | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () => apiFetch<WinBackDto>(base).then(setData).catch(() => setData(null)), // older server, or offline: no card
    [base],
  );
  useEffect(() => { void load(); }, [load]);

  async function sendAll() {
    setBusy(true);
    setError(null);
    try {
      setSent((await apiFetch<WinBackSendResultDto>(base, { method: "POST" })).sent);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send the message. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function markAsked(person: WinBackPersonDto) {
    const invitedAt = new Date().toISOString();
    setData((d) => d && {
      ...d,
      canNotify: d.canNotify - (person.inApp && !person.invitedAt ? 1 : 0),
      people: d.people.map((p) => (p.key === person.key ? { ...p, invitedAt } : p)),
    });
    apiFetch(`${base}/${DASHBOARD_PATHS.invited}`, { method: "POST", body: JSON.stringify({ key: person.key }) }).catch(() => undefined);
  }

  if (!data || data.total === 0) return null;
  const people = all ? data.people : data.people.slice(0, SHORT);
  return (
    <section className={invite.card} aria-labelledby="win-back-title">
      <h2 id="win-back-title" className={invite.title}>Call old customers back</h2>
      <p className={styles.rowMeta}>
        {data.total === 1 ? "1 customer has not come for a month or more." : `${data.total} customers have not come for a month or more.`}{" "}
        The app asks each person at most once in 30 days.
      </p>
      {shop && data.canNotify > 0 && (
        <Button type="button" onClick={() => void sendAll()} disabled={busy} className={invite.main}>
          {busy ? "Sending…" : data.canNotify === 1 ? "Send 1 app message" : `Send ${data.canNotify} app messages`}
        </Button>
      )}
      {!shop && <p className={styles.rowMeta}>You can invite customers here once your shop page is open to the public.</p>}
      <p role="status" aria-live="polite" className={invite.done}>
        {sent !== null && (sent === 0 ? "Everyone was already asked." : sent === 1 ? "Message sent to 1 customer." : `Message sent to ${sent} customers.`)}
      </p>
      {error && <p className={`${styles.banner} ${styles.bannerError}`} role="alert">{error}</p>}
      <ul className={invite.list}>
        {people.map((p) => (
          <li key={p.key} className={invite.person}>
            <span className={invite.who}>
              <span className={styles.rowTitle}>{p.name ?? p.phone ?? "Customer"}</span>
              <span className={styles.rowMeta}>
                <span>{`Last visit ${daysAgo(p.lastVisitAt)} days ago`}</span>
                {p.lastService && <span>{` · ${p.lastService}`}</span>}
              </span>
              {p.invitedAt && <span className={invite.done}>Asked this month</span>}
            </span>
            {shop && whatsappNumber(p.phone) && (
              <a
                className={p.invitedAt ? `${invite.whatsapp} ${invite.again}` : invite.whatsapp}
                href={whatsappLink(winBackWhatsAppText(language, { customerName: p.name, shopName: shop.name, url: shop.url }), p.phone)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`WhatsApp ${p.name ?? p.phone}`}
                onClick={() => markAsked(p)}
              >
                WhatsApp
              </a>
            )}
          </li>
        ))}
      </ul>
      {data.people.length > SHORT && (
        <Button type="button" variant="outline" onClick={() => setAll(!all)}>{all ? "Show less" : `Show all (${data.people.length})`}</Button>
      )}
    </section>
  );
}
