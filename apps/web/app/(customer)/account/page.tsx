"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  BOOKING_PATHS,
  CREDITS_PATHS,
  NOTIFICATION_PATHS,
  QUEUE_ENTRIES_PATH,
  formatBookingArrivalTime,
  formatMoney,
  greetingForHour,
  isCustomerBookingUpcoming,
  presetRange,
  isCustomerActivityType,
} from "@barbercue/shared";
import type {
  BookingDetailDto,
  CustomerCreditBalanceDto,
  NotificationDto,
  PaginatedResult,
  QueueEntryDetailDto,
} from "@barbercue/shared";
import { apiFetch } from "../../../lib/api";
import { notificationHref } from "../../../lib/notification-links";
import { useAssistantRefresh } from "../../../lib/assistant-events";
import { useFavorites } from "../../../lib/favorites";
import { giftCardsEnabled } from "../../../lib/dashboard-flags";
import { directionsUrl } from "../../../lib/booking-actions";
import { QueueStatusPanel } from "../../../components/queue/QueueStatusPanel";
import { RecentlyViewedList } from "../../../components/customer-dashboard/RecentlyViewedList";
import { DashIcon } from "../../../components/customer-dashboard/icons";
import { TYPE_LABEL, timeAgo } from "../../../components/layout/NotificationBell";
import { HeroMotion, splitGreeting } from "../../../components/customer-dashboard/HeroMotion";
import styles from "../../../components/customer-dashboard/dash.module.css";
import premium from "../../../components/customer-dashboard/premium.module.css";
import home from "./home.module.css";

const noopSubscribe = () => () => undefined;

type Load<T> = { state: "loading" } | { state: "error" } | { state: "ready"; data: T };

const ART = {
  calendar: "/dashboard/calendar_clock.webp",
  live: "/dashboard/live_board.webp",
  gift: "/dashboard/gift_box.webp",
  robot: "/dashboard/assistant_robot.webp",
  coins: "/dashboard/rewards_coins.svg",
  giftCard: "/dashboard/gift_card.svg",
} as const;

// Owner (6 Dec): title beside the icon, no second line of hint text.
const QUICK_ACTIONS: Array<{ href: string; label: string; art: string }> = [
  { href: "/account/discover", label: "Book an Appointment", art: ART.calendar },
  { href: "/account/live-queue", label: "Join Live Queue", art: ART.live },
  { href: "/account/bookings", label: "View Appointments", art: ART.calendar },
  { href: "/account/rewards", label: "My Rewards", art: ART.gift },
];

function whenLabel(booking: BookingDetailDto): string {
  const arrival = formatBookingArrivalTime(booking.slotStart, booking.salonTimezone);
  return `${arrival.date} · ${arrival.time}${arrival.isDeviceLocalTimezone ? "" : " (shop time)"}`;
}

/** Customer dashboard home. Every figure comes from the customer's own records; nothing is sample data. */
export default function DashboardHomePage() {
  // Viewer's local hour; the server render (no clock of the viewer's) says "Welcome back".
  const greeting = useSyncExternalStore(noopSubscribe, () => greetingForHour(new Date().getHours()), () => "Welcome back");
  const [greetingFirst, greetingRest] = splitGreeting(greeting);
  const [queue, setQueue] = useState<QueueEntryDetailDto | null>(null);
  const [next, setNext] = useState<Load<BookingDetailDto | null>>({ state: "loading" });
  const [credits, setCredits] = useState<Load<number>>({ state: "loading" });
  const [activity, setActivity] = useState<Load<NotificationDto[]>>({ state: "loading" });
  const { savedIds, loaded: favoritesLoaded } = useFavorites();


  function loadQueue() {
    apiFetch<QueueEntryDetailDto | null>(`${QUEUE_ENTRIES_PATH}/mine/active`).then(setQueue).catch(() => undefined);
  }
  function loadNext() {
    // Yesterday (local) as the lower bound covers every salon time zone; upcoming-ness is then
    // checked exactly by the shared rule.
    const query = new URLSearchParams({ status: "CONFIRMED,PENDING_PAYMENT", sort: "oldest" });
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    query.set("from", presetRange("today", yesterday).from);
    apiFetch<PaginatedResult<BookingDetailDto>>(`${BOOKING_PATHS.bookings}/${BOOKING_PATHS.mine}?${query}`)
      .then((page) => setNext({ state: "ready", data: page.items.find((b) => isCustomerBookingUpcoming(b)) ?? null }))
      .catch(() => setNext({ state: "error" }));
  }

  useEffect(() => {
    loadQueue();
    loadNext();
    apiFetch<CustomerCreditBalanceDto>(`${CREDITS_PATHS.credits}/${CREDITS_PATHS.balance}`)
      .then((r) => setCredits({ state: "ready", data: r.balance }))
      .catch(() => setCredits({ state: "error" }));
    apiFetch<{ items: NotificationDto[] }>(`${NOTIFICATION_PATHS.notifications}/${NOTIFICATION_PATHS.mine}`)
      .then((r) => setActivity({ state: "ready", data: r.items.filter((n) => isCustomerActivityType(n.type)).slice(0, 5) }))
      .catch(() => setActivity({ state: "error" }));
  }, []);
  useAssistantRefresh("myQueue", loadQueue);
  useAssistantRefresh("myBookings", loadNext);

  return (
    <div className={styles.page}>
      <header className={premium.hero}>
        <HeroMotion />
        <div className={premium.heroText}>
          <p className={premium.kicker}>DASHBOARD</p>
          <h1 className={premium.greeting}>
            {greetingFirst}
            {greetingRest ? <em>{greetingRest}!</em> : "!"}
          </h1>
          <p className={premium.lead}>Ready for your next great look?</p>
        </div>
      </header>

      <nav className={premium.quick} aria-label="Quick actions">
        {QUICK_ACTIONS.map((action) => (
          <Link key={action.href} href={action.href} className={premium.quickCard}>
            {/* eslint-disable-next-line @next/next/no-img-element -- small pre-optimised WebP art */}
            <img className={premium.quickArt} src={action.art} alt="" width={160} height={160} loading="lazy" decoding="async" />
            <strong className={premium.quickTitle}>{action.label}</strong>
            <span className={premium.quickGo} aria-hidden="true">›</span>
          </Link>
        ))}
      </nav>

      {/* An active live-queue entry always comes first. */}
      {queue && (
        <section className={`${styles.card} ${home.queueCard}`} aria-labelledby="live-queue-title">
          <div className={styles.cardHead}>
            <h2 id="live-queue-title" className={styles.sectionTitle}>
              Your Live Queue <span className={`${styles.badge} ${styles.badgeGreen}`}>In queue</span>
            </h2>
            <Link href="/account/bookings?tab=queue" className={styles.btnGhost}>Track live queue →</Link>
          </div>
          <QueueStatusPanel entry={queue} onEntryChange={setQueue} />
        </section>
      )}

      <div className={styles.grid3}>
        <section className={`${styles.card} ${premium.nextCard}`} aria-labelledby="next-title">
          <h2 id="next-title" className={premium.nextRibbon}>
            <DashIcon name="calendar" />Your Next Appointment
          </h2>
          {next.state === "loading" && <div className={premium.nextInner}><div className={styles.skeleton} style={{ height: 110 }} aria-label="Loading" /></div>}
          {next.state === "error" && (
            <div className={premium.nextEmpty}>
              <p>Couldn’t load your appointments. <Link href="/account/bookings" style={{ color: "#f6c453" }}>Open appointments</Link></p>
            </div>
          )}
          {next.state === "ready" && next.data && (
            <div className={premium.nextInner}>
              <p className={premium.nextWhen}>{whenLabel(next.data)}</p>
              <p className={premium.nextSalon}>{next.data.salonName}</p>
              <p>{next.data.services.map((s) => s.name).join(" + ") || next.data.serviceName}</p>
              {next.data.preferredStaffName && <p>With {next.data.preferredStaffName}</p>}
              <p className={premium.nextPrice}>{formatMoney(next.data.payableAmount, next.data.currency)}</p>
              <div className={premium.nextActions}>
                <Link href={`/account/bookings#booking-${next.data.id}`} className={premium.btnDark}>View Details</Link>
                <a href={directionsUrl(next.data)} target="_blank" rel="noopener noreferrer" className={premium.btnGold}>
                  Directions
                </a>
              </div>
            </div>
          )}
          {next.state === "ready" && !next.data && (
            <div className={premium.nextEmpty}>
              <p>Your next great look is waiting.</p>
              <Link href="/account/discover" className={premium.btnGold} style={{ padding: "0 20px" }}>Find a Salon</Link>
            </div>
          )}
        </section>

        <section className={`${styles.card} ${premium.artCard}`} aria-labelledby="rewards-title">
          <div className={styles.cardHead}>
            <h2 id="rewards-title" className={styles.sectionTitle}>
              <span className={styles.cardIcon}><DashIcon name="trophy" /></span>Your Rewards
            </h2>
          </div>
          {credits.state === "loading" && <div className={styles.skeleton} style={{ height: 80 }} aria-label="Loading" />}
          {credits.state === "error" && <p className={styles.meta}>Couldn’t load your credits right now.</p>}
          {credits.state === "ready" && (
            <>
              <p className={home.bigNumber}>{formatMoney(credits.data, "INR", "IN")}</p>
              <p className={styles.meta}>FastQue Credits available</p>
            </>
          )}
          <Link href="/account/rewards" className={styles.btnGhost} style={{ marginTop: 10 }}>View Rewards →</Link>
          {/* eslint-disable-next-line @next/next/no-img-element -- small static SVG art */}
          <img className={premium.blockArt} src={ART.coins} alt="" width={240} height={200} loading="lazy" decoding="async" />
        </section>

        <section className={`${styles.card} ${premium.artCard}`} aria-labelledby="gift-title">
          <div className={styles.cardHead}>
            <h2 id="gift-title" className={styles.sectionTitle}>
              {/* eslint-disable-next-line @next/next/no-img-element -- small pre-optimised WebP art */}
              <img className={premium.titleArt} src={ART.gift} alt="" width={40} height={40} loading="lazy" decoding="async" />Gift Cards
            </h2>
          </div>
          {giftCardsEnabled() ? (
            <p className={styles.meta}>Gift cards are in preview. No gift card can be bought or redeemed yet.</p>
          ) : (
            <p className={styles.meta}>Salon gift cards are coming soon. You don’t have any gift cards.</p>
          )}
          <Link href="/account/rewards?tab=gifts" className={styles.btnGhost} style={{ marginTop: 10 }}>Learn more →</Link>
          {/* eslint-disable-next-line @next/next/no-img-element -- small static SVG art */}
          <img className={premium.blockArt} src={ART.giftCard} alt="" width={240} height={200} loading="lazy" decoding="async" />
        </section>
      </div>

      <div className={home.split}>
        <section className={styles.card} aria-labelledby="discover-title">
          <div className={styles.cardHead}>
            <h2 id="discover-title" className={styles.sectionTitle}>
              {/* eslint-disable-next-line @next/next/no-img-element -- small pre-optimised WebP art */}
              <img className={premium.robot} src={ART.robot} alt="" width={64} height={64} loading="lazy" decoding="async" />
              Pick up where you left off
            </h2>
            <div className={styles.actions}>
              <Link href="/account/discover?favorites=1" className={styles.btn}>
                Favourites{favoritesLoaded ? ` (${savedIds.size})` : ""}
              </Link>
              <Link href="/account/discover" className={styles.btnPrimary}>Discover Salons</Link>
            </div>
          </div>
          <RecentlyViewedList limit={3} compact />
          <Link href="/account/discover?tab=recent" className={styles.btnGhost} style={{ marginTop: 10 }}>All recently viewed →</Link>
        </section>

        <section className={styles.card} aria-labelledby="activity-title">
          <div className={styles.cardHead}>
            <h2 id="activity-title" className={styles.sectionTitle}>
              <span className={styles.cardIcon}><DashIcon name="clock" /></span>Recent Activity
            </h2>
          </div>
          {activity.state === "loading" && <div className={styles.skeleton} style={{ height: 120 }} aria-label="Loading" />}
          {activity.state === "error" && <p className={styles.meta}>Couldn’t load recent activity.</p>}
          {activity.state === "ready" && activity.data.length === 0 && (
            <p className={styles.meta}>Booking updates, queue alerts and credits will show up here.</p>
          )}
          {activity.state === "ready" && activity.data.length > 0 && (
            <ul className={home.activity}>
              {activity.data.map((n) => (
                <li key={n.id} className={n.readAt ? undefined : home.unread}>
                  {notificationHref(n.deepLink) ? <Link href={notificationHref(n.deepLink)!}>{TYPE_LABEL[n.type] ?? "Update"}</Link> : <span>{TYPE_LABEL[n.type] ?? "Update"}</span>}
                  <small>{timeAgo(n.createdAt)}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
