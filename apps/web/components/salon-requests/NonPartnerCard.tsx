import Link from "next/link";
import { formatDistance, type SalonListingDto } from "@barbercue/shared";
import { photosUrl } from "../../lib/salon-requests";
import s from "./salon-requests.module.css";

/** A salon that has not joined, between the partners in search. Its own page explains that we phone it. */
export function NonPartnerCard({ salon }: { salon: SalonListingDto }) {
  return (
    <article className={`${s.card} ${s.result}`} aria-labelledby={`salon-${salon.id}`}>
      <div>
        <h3 id={`salon-${salon.id}`} translate="no"><Link href={`/ask-salon/${salon.id}`}>{salon.name}</Link></h3>
        <p className={s.muted} translate="no">{salon.addressLine}</p>
        {salon.distanceKm !== null && <p className={s.away}>{formatDistance(salon.distanceKm, "IN")} away</p>}
        {salon.minPrice !== null && <p className={s.away}><span>Prices from</span> <span translate="no">₹{salon.minPrice.toLocaleString("en-IN")}</span></p>}
        <span className={s.tag}>Non-partner salon</span>
      </div>
      <div className={s.row}>
        <a className={s.link} href={photosUrl(salon)} target="_blank" rel="noopener noreferrer">See photos</a>
        <Link className={s.link} href={`/ask-salon/${salon.id}`}>Ask for a time</Link>
      </div>
    </article>
  );
}
