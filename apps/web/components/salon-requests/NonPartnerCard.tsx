import Link from "next/link";
import { formatDistance, type SalonListingDto } from "@barbercue/shared";
import s from "./salon-requests.module.css";

/** A salon that has not joined, between the partners in search. */
export function NonPartnerCard({ salon }: { salon: SalonListingDto }) {
  return (
    <article className={`${s.card} ${s.result}`} aria-labelledby={`salon-${salon.id}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {salon.coverPhotoUrl && <Link href={`/ask-salon/${salon.id}`} className={s.cover} tabIndex={-1} aria-hidden="true"><img src={salon.coverPhotoUrl} alt="" loading="lazy" /></Link>}
      <div>
        <h3 id={`salon-${salon.id}`} translate="no"><Link href={`/ask-salon/${salon.id}`}>{salon.name}</Link></h3>
        <p className={s.muted} translate="no">{salon.addressLine}</p>
        {salon.distanceKm !== null && <p className={s.away}>{formatDistance(salon.distanceKm, "IN")} away</p>}
        {salon.minPrice !== null && <p className={s.away}><span>Prices from</span> <span translate="no">₹{salon.minPrice.toLocaleString("en-IN")}</span></p>}
        <span className={s.tag}>Non-partner salon</span>
      </div>
      <div className={s.row}>
        <Link className={s.link} href={`/ask-salon/${salon.id}`}>Request booking</Link>
      </div>
    </article>
  );
}
