"use client";

import { useState } from "react";
import Link from "next/link";
import type { SalonListingDto } from "@barbercue/shared";
import { useApi } from "../../lib/use-api";
import { salonRequestsEnabled } from "../../lib/dashboard-flags";
import s from "./salon-requests.module.css";

const STEP = 12;

/** Below the partner salons in search: salons that have not joined, where FastQue asks for a time by phone. */
export function NonPartnerSalons({ lat, lng, city, q }: { lat?: string | null; lng?: string | null; city?: string | null; q?: string | null }) {
  // One more than shown is asked for, to know whether there are more.
  const [show, setShow] = useState(STEP);
  const p = new URLSearchParams();
  if (lat && lng) {
    p.set("lat", lat);
    p.set("lng", lng);
  } else if (city) p.set("city", city);
  if (q) p.set("q", q.slice(0, 80));
  if (p.size) p.set("limit", String(show + 1));
  const { data } = useApi<SalonListingDto[]>(salonRequestsEnabled() && p.size ? `salon-requests/salons?${p}` : null);
  if (!data?.length) return null;
  return (
    <section className={s.section} aria-labelledby="np-title">
      <h2 id="np-title">More salons nearby</h2>
      <p className={s.muted}>These salons are not FastQue partners yet. We call the salon and ask for your time.</p>
      <ul className={s.grid}>
        {data.slice(0, show).map((x) => (
          <li key={x.id} className={s.card}>
            <h3 translate="no">{x.name}</h3>
            <span className={s.tag}>Not a partner yet</span>
            <p className={s.muted} translate="no">{[x.locality, x.city].filter(Boolean).join(", ")}{x.distanceKm !== null ? ` · ${x.distanceKm} km` : ""}</p>
            <Link className={s.link} href={`/ask-salon/${x.id}`}>Ask for a time</Link>
          </li>
        ))}
      </ul>
      {data.length > show && show + STEP < 200 && <div className={s.row}><button type="button" className={s.link} onClick={() => setShow(show + STEP)}>Show more salons</button></div>}
    </section>
  );
}
