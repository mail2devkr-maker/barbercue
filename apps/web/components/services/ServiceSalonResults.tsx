"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  DISCOVERY_PATHS,
  MAX_WALK_IN_SERVICES,
  formatDistance,
  formatMoney,
  withViewerDistance,
  type SalonServiceMatchDto,
  type SalonServiceMatchesDto,
} from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { SalonImage } from "../ui/SalonImage";
import { Button } from "../ui/Button";
import { offerHeadlineText, queueEtaText, salonStatus } from "../discovery/SalonResultCard";
import { coordsIfAllowed } from "../customer-dashboard/LiveQueueRecommended";
import styles from "./service-salons.module.css";

type Sort = "match" | "price" | "distance" | "rating";

/** Links into the existing flows, carrying this salon's own service ids. */
export function salonServiceLinks({ salon, services }: SalonServiceMatchDto): { book: string; queue: string; profile: string } {
  const query = new URLSearchParams({ city: salon.citySlug, country: salon.countryCode, serviceId: services.map((s) => s.id).join(",") });
  const book = new URLSearchParams(query);
  // Same rule as the search card: the best sure offer on a chosen service, else the salon's top one.
  // The booking flow re-checks it on the server.
  const offer = salon.serviceOffers?.find((o) => services.some((s) => s.id === o.serviceId))?.offerId ?? salon.offers?.[0]?.id;
  if (offer) book.set("offer", offer);
  return {
    book: `/book/${salon.slug}?${book}`,
    queue: `/queue/${salon.slug}?${query}`,
    profile: `/${salon.countryCode.toLowerCase()}/${salon.citySlug}/${salon.slug}`,
  };
}

/** Always complete matches first; the chosen order applies within each group. */
export function sortSalonMatches(items: readonly SalonServiceMatchDto[], sort: Sort): SalonServiceMatchDto[] {
  const compare: Record<Sort, (a: SalonServiceMatchDto, b: SalonServiceMatchDto) => number> = {
    match: () => 0, // the server's order: fewest missing, then lowest total
    price: (a, b) => a.totalPrice - b.totalPrice,
    distance: (a, b) => (a.salon.distanceKm ?? Infinity) - (b.salon.distanceKm ?? Infinity) || 0,
    rating: (a, b) => (b.salon.ratingAverage ?? 0) - (a.salon.ratingAverage ?? 0) || b.salon.ratingCount - a.salon.ratingCount,
  };
  return [...items].sort((a, b) => a.missingKeys.length - b.missingKeys.length || compare[sort](a, b));
}

export function ServiceSalonResults({ scope, place, selected, onEdit }: {
  scope: string;
  place: string;
  selected: Array<{ key: string; name: string }>;
  onEdit: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const keys = selected.map((s) => s.key).join(",");
  const request = `${scope}&${new URLSearchParams({ keys })}`;
  const requestId = `${request}#${attempt}`;
  const [loaded, setLoaded] = useState<{ requestId: string; items: SalonServiceMatchDto[] | null } | null>(null);
  const [viewer, setViewer] = useState<{ lat: number; lng: number } | null>(null);
  const [sort, setSort] = useState<Sort>("match");

  useEffect(() => {
    let cancelled = false;
    apiFetch<SalonServiceMatchesDto>(`${DISCOVERY_PATHS.salons}/${DISCOVERY_PATHS.serviceMatches}?${request}`)
      .then(({ items }) => { if (!cancelled) setLoaded({ requestId, items }); })
      .catch(() => { if (!cancelled) setLoaded({ requestId, items: null }); });
    return () => { cancelled = true; };
  }, [request, requestId]);
  // Distances only when location is already allowed; this page never prompts.
  useEffect(() => {
    let cancelled = false;
    void coordsIfAllowed().then((coords) => { if (!cancelled) setViewer(coords); });
    return () => { cancelled = true; };
  }, []);

  const ready = loaded?.requestId === requestId ? loaded : null;
  const items = useMemo(() => {
    const rows = ready?.items ?? [];
    const salons = withViewerDistance(rows.map((r) => r.salon), viewer);
    return sortSalonMatches(rows.map((r, i) => ({ ...r, salon: salons[i] })), sort);
  }, [ready, viewer, sort]);
  const complete = items.filter((i) => i.missingKeys.length === 0);
  const partial = items.filter((i) => i.missingKeys.length > 0);
  const names = new Map(selected.map((s) => [s.key, s.name]));

  return (
    <section className={styles.results} aria-labelledby="service-salons-title">
      <div className={styles.head}>
        <div>
          <h2 id="service-salons-title">Salons offering your services</h2>
          <p>{selected.map((s) => s.name).join(" + ")}</p>
        </div>
        <Button type="button" variant="outline" onClick={onEdit}>Edit services</Button>
      </div>

      {!ready ? (
        <p className={styles.state} role="status">Finding salons…</p>
      ) : !ready.items ? (
        <div className={styles.state} role="alert">
          <p>Salons could not be loaded. Check your connection and try again.</p>
          <Button type="button" variant="primary" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
        </div>
      ) : items.length === 0 ? (
        <div className={styles.state}>
          <p>No salon in {place} offers these services right now.</p>
          <Button type="button" variant="primary" onClick={onEdit}>Choose other services</Button>
        </div>
      ) : (
        <>
          <div className={styles.bar}>
            <p role="status">
              {complete.length > 0
                ? `${complete.length} salon${complete.length === 1 ? "" : "s"} in ${place} ${complete.length === 1 ? "offers" : "offer"} ${selected.length === 1 ? "this service" : `all ${selected.length} services`}`
                : `No salon in ${place} offers all ${selected.length} services together. These offer some of them.`}
            </p>
            <label>
              Sort by{" "}
              <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                <option value="match">Best match</option>
                <option value="price">Lowest total</option>
                {items.some((i) => i.salon.distanceKm !== null) && <option value="distance">Nearest</option>}
                <option value="rating">Highest rated</option>
              </select>
            </label>
          </div>
          <ul className={styles.list}>
            {complete.map((match) => <SalonMatch key={match.salon.id} match={match} names={names} />)}
          </ul>
          {partial.length > 0 && (
            <>
              {complete.length > 0 && <h3 className={styles.partialTitle}>Offer some of your services</h3>}
              <ul className={styles.list}>
                {partial.map((match) => <SalonMatch key={match.salon.id} match={match} names={names} />)}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}

function SalonMatch({ match, names }: { match: SalonServiceMatchDto; names: Map<string, string> }) {
  const { salon, services, missingKeys } = match;
  const links = salonServiceLinks(match);
  const status = salonStatus(salon);
  const money = (amount: number) => formatMoney(amount, salon.currency, salon.countryCode);
  const offer = offerHeadlineText(salon);
  const discount = salon.onlineBookingDiscountPercent ?? 0;
  const tooManyForQueue = services.length > MAX_WALK_IN_SERVICES;
  const queueOff = salon.isClosedForToday || salon.isOpenNow === false ? "Queue closed" : salon.queuePaused ? "Queue paused" : tooManyForQueue ? `Queue takes up to ${MAX_WALK_IN_SERVICES} services` : null;
  const bookOff = salon.isClosedForToday ? "Closed today" : salon.bookingsPaused ? "Bookings paused" : null;

  return (
    <li className={styles.salon}>
      <div className={styles.photo}><SalonImage url={salon.coverPhotoUrl ?? salon.photoUrls?.[0] ?? null} alt={`${salon.name} salon`} sizes="(max-width: 700px) 100vw, 220px" /></div>
      <div className={styles.about}>
        <h4><Link href={links.profile}>{salon.name}</Link>{salon.verified && <span className={styles.verified}> ✓ Verified</span>}</h4>
        <p className={styles.muted}>{salon.addressLine}</p>
        <p className={styles.facts}>
          {salon.ratingAverage !== null && <span aria-label={`Rated ${salon.ratingAverage.toFixed(1)} from ${salon.ratingCount} reviews`}>★ {salon.ratingAverage.toFixed(1)} ({salon.ratingCount})</span>}
          {salon.distanceKm !== null && <span>{formatDistance(salon.distanceKm, salon.countryCode)} away</span>}
          <span data-tone={status.tone}>{status.text}</span>
          {salon.queueWait && !queueOff && <span>{queueEtaText(salon.queueWait).eta}</span>}
        </p>
        {offer && <p className={styles.offer}>{offer}</p>}
      </div>
      <div className={styles.prices}>
        <ul>
          {services.map((s) => (
            <li key={s.id}><span>{s.name}<small> {s.durationMinutes} min</small></span><strong>{money(s.price)}</strong></li>
          ))}
          {missingKeys.map((key) => (
            <li key={key} className={styles.missing}><span>{names.get(key) ?? "Service"}</span><span>Not offered</span></li>
          ))}
        </ul>
        <p className={styles.total}><span>Total <small>{match.totalMinutes} min</small></span><strong>{money(match.totalPrice)}</strong></p>
        {discount > 0 && !bookOff && <p className={styles.muted}>{discount}% off when you book online</p>}
      </div>
      <div className={styles.actions}>
        {queueOff ? <span className={styles.off}>{queueOff}</span> : <Link href={links.queue} className={styles.queue} aria-label={`Join the live queue at ${salon.name}`}>Join Live Queue</Link>}
        {bookOff ? <span className={styles.off}>{bookOff}</span> : <Link href={links.book} className={styles.book} aria-label={`Book at ${salon.name}`}>Book Appointment</Link>}
      </div>
    </li>
  );
}
