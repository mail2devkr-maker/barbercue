"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  DISCOVERY_PATHS,
  rankRecommendedShops,
  withViewerDistance,
  type PaginatedResult,
  type SalonListItemDto,
} from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import styles from "./liveQueue.module.css";

type Load = { state: "loading" } | { state: "error" } | { state: "ready"; data: SalonListItemDto[] };

/** The visitor's position, but only when location is ALREADY allowed — this page never prompts. */
export async function coordsIfAllowed(): Promise<{ lat: number; lng: number } | null> {
  try {
    if (typeof navigator === "undefined" || !navigator.permissions || !navigator.geolocation) return null;
    const status = await navigator.permissions.query({ name: "geolocation" as PermissionName });
    if (status.state !== "granted") return null;
    return await new Promise((resolve) =>
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
        () => resolve(null),
        { maximumAge: 300_000, timeout: 5_000 },
      ),
    );
  } catch {
    return null;
  }
}

/**
 * Owner request (6 Dec): "Join Live Queue" opened a page with nothing to do. This page shows the
 * live queue hero, real numbers (summed from the same results the list shows — never invented)
 * and recommended shops with their own photos, each with Join Queue and Book Now.
 */
export function LiveQueueRecommended() {
  const [shops, setShops] = useState<Load>({ state: "loading" });

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const viewer = await coordsIfAllowed();
        const params = new URLSearchParams({ limit: "24" });
        if (viewer) {
          params.set("lat", String(viewer.lat));
          params.set("lng", String(viewer.lng));
        }
        const result = await apiFetch<PaginatedResult<SalonListItemDto>>(`${DISCOVERY_PATHS.salons}?${params}`);
        if (alive) setShops({ state: "ready", data: rankRecommendedShops(withViewerDistance(result.items, viewer)) });
      } catch {
        if (alive) setShops({ state: "error" });
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const ready = shops.state === "ready" ? shops.data : null;
  const waiting = ready ? ready.reduce((sum, s) => sum + (s.waitingCount ?? 0), 0) : null;
  const openNow = ready ? ready.filter((s) => s.isOpenNow === true).length : null;

  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <div className={styles.heroText}>
          <span className={styles.livePill}><span className={styles.liveDot} aria-hidden="true" />Live Queue</span>
          <h1 className={styles.title}>Queue Status</h1>
          <p className={styles.sub}>Real-time updates for your nearby shops</p>
          <Link href="/account/bookings?tab=queue" className={styles.track}>Track my queue →</Link>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- static decorative art */}
        <img src="/dashboard/queue_hero.webp" alt="" className={styles.heroArt} width={370} height={292} />
      </section>

      <section className={styles.stats} aria-label="Nearby queue">
        <div className={styles.stat}>
          <span className={styles.ring} aria-hidden="true">👥</span>
          <div><strong>{waiting ?? "—"}</strong><span>People in queue nearby</span></div>
        </div>
        <div className={styles.divider} aria-hidden="true" />
        <div className={styles.stat}>
          <span className={styles.clock} aria-hidden="true">🕒</span>
          <div><strong>{openNow ?? "—"}</strong><span>Shops open now</span></div>
        </div>
      </section>

      <div className={styles.headRow}>
        <h2 className={styles.headTitle}><span aria-hidden="true">★</span> Recommended Shops Near You</h2>
        <Link href="/account/discover" className={styles.seeAll}>See All →</Link>
      </div>

      {shops.state === "loading" && <div className={styles.skeleton} aria-label="Loading" />}
      {shops.state === "error" && <p className={styles.muted}>Couldn’t load nearby shops.</p>}
      {shops.state === "ready" && shops.data.length === 0 && <p className={styles.muted}>No shops found near you yet.</p>}
      {ready && ready.length > 0 && (
        <ul className={styles.list}>
          {ready.map((shop) => <ShopRow key={shop.id} shop={shop} />)}
        </ul>
      )}
    </div>
  );
}

function ShopRow({ shop }: { shop: SalonListItemDto }) {
  const query = new URLSearchParams({ city: shop.citySlug, country: shop.countryCode }).toString();
  const queueOpen = shop.isOpenNow !== false && !shop.queuePaused;
  const meta = [
    shop.distanceKm !== null ? `${shop.distanceKm} km` : null,
    shop.isOpenNow === true ? "Open now" : shop.isOpenNow === false ? "Closed now" : null,
  ].filter(Boolean);
  return (
    <li className={styles.card}>
      <Link href={`/${shop.countryCode.toLowerCase()}/${shop.citySlug}/${shop.slug}`} className={styles.photo3d} aria-label={shop.name}>
        {shop.coverPhotoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- remote shop photo, as on search cards
          <img src={shop.coverPhotoUrl} alt="" loading="lazy" />
        ) : (
          <span className={styles.initial}>{shop.name.trim().charAt(0).toUpperCase() || "★"}</span>
        )}
      </Link>
      <div className={styles.body}>
        <h3 className={styles.name}>
          {shop.name}
          {shop.verified && <span className={styles.verified} aria-label="Verified"> ✔</span>}
        </h3>
        {meta.length > 0 && <p className={styles.meta}>📍 {meta.join(" • ")}</p>}
        {shop.ratingAverage !== null && <p className={styles.meta}>⭐ {shop.ratingAverage.toFixed(1)} ({shop.ratingCount})</p>}
        {shop.waitingCount > 0 && <p className={styles.waiting}>{shop.waitingCount} in queue</p>}
      </div>
      <div className={styles.actions}>
        {queueOpen ? (
          <Link href={`/queue/${shop.slug}?${query}`} className={`${styles.btn3d} ${styles.join}`}>
            <span aria-hidden="true">👥</span>Join Queue
          </Link>
        ) : (
          <span className={`${styles.btn3d} ${styles.join} ${styles.off}`} aria-disabled="true"><span aria-hidden="true">👥</span>Join Queue</span>
        )}
        {shop.bookingsPaused ? (
          <span className={`${styles.btn3d} ${styles.book} ${styles.off}`} aria-disabled="true"><span aria-hidden="true">📅</span>Book Now</span>
        ) : (
          <Link href={`/book/${shop.slug}?${query}`} className={`${styles.btn3d} ${styles.book}`}>
            <span aria-hidden="true">📅</span>Book Now
          </Link>
        )}
      </div>
    </li>
  );
}
