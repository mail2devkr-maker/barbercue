import Link from "next/link";
import { formatDistance, type SalonListingDto } from "@barbercue/shared";
import s from "./salon-requests.module.css";

/** A salon that has not joined, between the partners in search. Its own page explains that we phone it. */
export function NonPartnerCard({ salon }: { salon: SalonListingDto }) {
  return (
    <article className={`${s.card} ${s.result}`} aria-labelledby={`salon-${salon.id}`}>
      <div>
        <h3 id={`salon-${salon.id}`} translate="no"><Link href={`/ask-salon/${salon.id}`}>{salon.name}</Link></h3>
        <p className={s.muted} translate="no">{salon.addressLine ?? [salon.locality, salon.city].filter(Boolean).join(", ")}</p>
        {salon.distanceKm !== null && <p className={s.away}>{formatDistance(salon.distanceKm, "IN")} away</p>}
        <span className={s.tag}>Non-partner salon</span>
      </div>
      <Link className={s.link} href={`/ask-salon/${salon.id}`}>Ask for a time</Link>
    </article>
  );
}
