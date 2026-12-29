"use client";

import Link from "next/link";
import type { SalonAlternativesDto, SalonRequestDto } from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { salonRequestsEnabled } from "../../lib/dashboard-flags";
import { REQUEST_STATUS, rupees, visitSpan, visitTime } from "../../lib/salon-requests";
import { useApi, useRun } from "../../lib/use-api";
import s from "./salon-requests.module.css";

/** Times the customer asked for at salons that have not joined FastQue. */
export function MySalonRequests() {
  const on = salonRequestsEnabled();
  const { data, error, load } = useApi<SalonRequestDto[]>(on ? "salon-requests" : null);
  const { busy, run, message } = useRun();
  if (!on) return <main className={s.page}><h1>Salon requests</h1><p>Not available.</p></main>;
  const act = (r: SalonRequestDto, what: "accept" | "cancel") =>
    run(async () => {
      try {
        await apiFetch(`salon-requests/${r.id}/${what}`, { method: "POST" });
      } finally {
        await load();
      }
    });
  return (
    <main className={s.page}>
      <h1>Salon requests</h1>
      <p className={s.muted}>Times you asked for at salons that are not FastQue partners yet. We call salons from 10 AM to 7 PM.</p>
      {error && <p className={s.error} role="alert">{error}</p>}
      {message && !message.ok && <p className={s.error} role="alert">{message.text}</p>}
      {!data && !error && <p role="status">Loading…</p>}
      {data?.length === 0 && <div className={s.card}><p>You have not asked for a time yet.</p><Link className={s.link} href="/search">Search salons</Link></div>}
      {data?.map((r) => {
        const st = REQUEST_STATUS[r.status];
        const ahead = new Date(r.otherTime ?? r.wantedAt).getTime() > Date.now();
        return (
          <article key={r.id} className={s.card}>
            <span className={`${s.tag} ${s[st.tone]}`}>{st.label}</span>
            <h3 translate="no">{r.salonName}</h3>
            <p className={s.muted} translate="no">{[r.service, visitSpan(r), r.salonArea].filter(Boolean).join(" · ")}</p>
            {r.otherTime && <p><strong>Offered time:</strong> <strong translate="no">{visitTime(r.otherTime)}</strong></p>}
            {r.listPrice !== null && !r.priceNote && <p><span>Price on the salon&apos;s list:</span> <span>{rupees(r.listPrice, r.listPriceFrom)}</span></p>}
            {r.priceNote && <p><span>Price told by the salon:</span> <span translate="no">{/^\d+$/.test(r.priceNote) ? rupees(Number(r.priceNote), false) : r.priceNote}</span></p>}
            <p className={s.muted}>{st.help}</p>
            {(r.status === "DECLINED" || r.status === "NO_REPLY") && <Alternatives r={r} />}
            <div className={s.row}>
              {r.status === "OTHER_TIME" && ahead && <button type="button" className={`${s.link} ${s.main}`} disabled={busy} onClick={() => void act(r, "accept")}>Accept this time</button>}
              {(r.status === "ASKING" || r.status === "OTHER_TIME" || r.status === "CONFIRMED") && ahead && <button type="button" className={s.link} disabled={busy} onClick={() => void act(r, "cancel")}>Cancel request</button>}
              {(r.status === "DECLINED" || r.status === "NO_REPLY") && <Link className={s.link} href="/search">Search more salons</Link>}
            </div>
          </article>
        );
      })}
    </main>
  );
}

/** Other salons nearby for a request that did not work out: partners first, then others FastQue can phone. */
function Alternatives({ r }: { r: SalonRequestDto }) {
  const { data } = useApi<SalonAlternativesDto>(`salon-requests/${r.id}/alternatives`);
  if (!data || !(data.partners.length + data.others.length)) return null;
  const far = (km: number | null) => (km === null ? "" : `${km} km`);
  return (
    <div className={s.others}>
      <strong>Other salons nearby</strong>
      <ul>
        {data.partners.map((x) => (
          <li key={x.id}>
            <div><span translate="no">{x.name}</span> <span className={`${s.tag} ${s.ok}`}>FastQue partner</span><p className={s.muted} translate="no">{far(x.distanceKm)}</p></div>
            <Link className={`${s.link} ${s.main}`} href={`/${x.countryCode.toLowerCase()}/${x.citySlug}/${x.slug}`}>Book now</Link>
          </li>
        ))}
        {data.others.map((x) => (
          <li key={x.id}>
            <div><span translate="no">{x.name}</span><p className={s.muted} translate="no">{[x.locality, x.city, far(x.distanceKm)].filter(Boolean).join(" · ")}</p></div>
            <Link className={s.link} href={`/ask-salon/${x.id}?service=${encodeURIComponent(r.service)}`}>Ask for a time</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
