"use client";

import { useEffect, useState } from "react";
import {
  tipText,
  toHinglish,
  type PayVerifyCheckoutInput,
  type TipChannel,
  type TipCopyKey,
  type TipCreateOrderInput,
  type TipOrderCreatedDto,
  type TipOrderDto,
  type TipPublicConfigDto,
  type TipVisitDto,
} from "@barbercue/shared";
import { apiFetch } from "./api";
import { tipsLinksEnabled } from "./dashboard-flags";
import { payApi } from "./pay";
import { useSiteLanguage } from "./site-language/use-site-language";

export { tipsLinksEnabled } from "./dashboard-flags";

let config: Promise<boolean> | null = null;
/** Asked once per page load; with the website switch off the server is never asked. */
export function tipsOn(): Promise<boolean> {
  if (!tipsLinksEnabled()) return Promise.resolve(false);
  config ??= apiFetch<TipPublicConfigDto>("tips/config").then(
    (c) => c.enabled,
    () => {
      config = null;
      return false;
    },
  );
  return config;
}

export function useTipsOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    void tipsOn().then((v) => alive && setOn(v));
    return () => {
      alive = false;
    };
  }, []);
  return on;
}

type Words = { en: string; hi: string };
/** The shared tipping wording in the language chosen for the website. */
export function useTipWords() {
  const { language } = useSiteLanguage();
  const pick = (w: Words) => (language === "EN" ? w.en : language === "HI" ? w.hi : toHinglish(w.hi));
  const t = (key: TipCopyKey, vars?: Record<string, string>) => pick({ en: tipText(key, "en", vars), hi: tipText(key, "hi", vars) });
  return { t, pick };
}

/** The customer's own visit, or the link from an invoice QR. */
export type TipEntry =
  | { kind: "mine"; source: { bookingId?: string; queueEntryId?: string; invoiceId?: string }; channel: Exclude<TipChannel, "INVOICE_QR"> }
  | { kind: "link"; link: string; signedIn: boolean; channel: Exclude<TipChannel, "DASHBOARD"> }
  /** One order made in the phone app, opened here only to be paid. */
  | { kind: "order"; orderId: string; key: string };

const post = <T,>(path: string, body: unknown, headers: Record<string, string> = {}) => apiFetch<T>(path, { method: "POST", body: JSON.stringify(body), headers });

/** Everything the tipping screen asks the server, whichever way the customer came in. */
export function tipClient(entry: TipEntry) {
  const guest = entry.kind === "order" || (entry.kind === "link" && !entry.signedIn);
  const orders = guest ? "tips/guest/orders" : "tips/me/orders";
  const headers = (key: string | null): Record<string, string> => (guest && key ? { "x-tip-key": key } : {});
  return {
    guest,
    view: () =>
      entry.kind === "mine"
        ? apiFetch<TipVisitDto>(`tips/me/visit?${new URLSearchParams(entry.source as Record<string, string>)}`)
        : post<TipVisitDto>(guest ? "tips/guest/visit" : "tips/me/visit-by-link", { link: entry.kind === "link" ? entry.link : "" }),
    create: (tip: Partial<TipCreateOrderInput>, idempotencyKey: string) =>
      entry.kind === "mine"
        ? post<TipOrderCreatedDto>(orders, { source: entry.source, channel: entry.channel, tip }, { "Idempotency-Key": idempotencyKey })
        : post<TipOrderCreatedDto>(guest ? orders : "tips/me/orders-by-link", { link: entry.kind === "link" ? entry.link : "", channel: entry.kind === "link" ? entry.channel : "CHECKOUT", tip }, { "Idempotency-Key": idempotencyKey }),
    get: (id: string, key: string | null) => apiFetch<TipOrderDto>(`${orders}/${id}`, { headers: headers(key) }),
    retry: (id: string, key: string | null) => post<TipOrderCreatedDto>(`${orders}/${id}/retry`, {}, headers(key)),
    cancel: (id: string, key: string | null) => post<TipOrderDto>(`${orders}/${id}/cancel`, {}, headers(key)),
    verify: (id: string, key: string | null, body: PayVerifyCheckoutInput) => post<TipOrderDto>(`${orders}/${id}/verify`, body, headers(key)),
    report: (id: string, key: string | null, utr?: string) => post<TipOrderDto>(`${orders}/${id}/report`, utr ? { utr } : {}, headers(key)),
    simulate: (orderId: string, key: string | null, intentId: string, outcome: "SUCCESS" | "FAILURE") =>
      guest
        ? post<{ handler: PayVerifyCheckoutInput | null }>(`tips/simulator/guest-orders/${orderId}/checkout`, { outcome, method: "upi" }, headers(key))
        : payApi.simulate(intentId, outcome),
  };
}

export interface EligibleVisit {
  bookingId: string | null;
  queueEntryId: string | null;
  canTip: boolean;
  tippedPaise: number;
  names: string[];
}
