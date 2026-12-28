"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { NOTIFICATION_PATHS, notificationTypeLabel } from "@barbercue/shared";
import type { Language, NotificationDto } from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { notificationHref } from "../../lib/notification-links";
import styles from "./notification-bell.module.css";
import { setVisibleInterval } from "../../lib/visible-interval";
import { useSiteLanguage } from "../../lib/site-language/use-site-language";

const POLL_INTERVAL_MS = 60_000;

export const TYPE_LABEL: Record<string, string> = {
  "booking.confirmed": "Booking confirmed",
  "booking.cancelled": "Booking cancelled",
  "booking.no_show": "Booking marked as no-show",
  "booking.expired": "Booking hold expired",
  "booking.corrected": "Booking corrected: marked completed",
  "queue.turn_approaching": "Your turn is approaching",
  "owner.booking.created": "New booking",
  "owner.booking.cancelled": "Booking cancelled",
  "owner.booking.no_show": "Customer no-show",
  "owner.booking.expired": "Unpaid booking expired",
  "owner.walk_in.joined": "New Live Queue customer",
  "shop.offer": "Offer from your shop",
  "shop.win_back": "Time for your next visit",
  "shop.package": "Your package at the shop",
  "booking.time_open": "A time opened",
  "style.look.ready": "Your new look is ready",
  "queue.feedback_request": "How was your visit? Rate it",
  "staff.assigned": "You were assigned a customer",
  "owner.booking.arrival_check": "Appointment arrival check",
  "owner.booking.visit_check": "Did the customer come?",
  "booking.reminder": "Your appointment is coming up",
  "booking.cancelled_by_shop": "Appointment cancelled by the shop",
  "booking.rescheduled_by_shop": "Appointment time changed by the shop",
  "owner.inventory.reorder": "Time to reorder stock",
  "owner.inventory.expiring": "Stock expiring soon",
  "work.assignment.accepted": "A worker accepted your job",
  "work.offer.received": "You received a job offer",
  "work.submission.received": "Work submitted for your review",
  "work.submission.approved": "Your work was approved",
  "work.rework.requested": "Changes requested on your work",
  "work.payout.sent": "Payout sent",
  "work.payout.failed": "Payout failed — we will retry",
  "work.dispute.updated": "Dispute update",
  "commerce.order.updated": "Your FastQue order was updated",
  "commerce.return.updated": "Your return was updated",
  "commerce.ticket.updated": "Support replied about your order",
  "commerce.stock.alert": "FastQue stock needs attention",
  "shop.order.updated": "Marketplace order update",
  "onboarding.submitted": "Salon onboarding submitted for review",
  "onboarding.changes_requested": "Changes requested on a salon application",
  "onboarding.approved": "Salon application approved",
  "onboarding.rejected": "Salon application rejected",
  "onboarding.owner_activated": "Salon owner activated their account",
  "onboarding.published": "Salon is now live on FastQue",
};

export function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/**
 * Notification Center bell (Phase 11) — shared by DashboardHeader (owner/staff/admin) and
 * CustomerHeader, since "my own notifications" is identical regardless of role; only the deep
 * links each notification carries differ, and those come from the backend already resolved.
 * Polls unread-count on an interval rather than a dedicated realtime channel — acceptable latency
 * for a notification-center badge, and avoids adding a new socket event just for this.
 *
 * `onlyTypes` (customer dashboard): show and count only notifications of those types, so an account
 * that is also an owner/admin does not see shop or admin events (e.g. onboarding.submitted) there.
 * In that mode the badge is counted from the list itself and "Mark all read" marks only the visible
 * items, leaving the other notifications unread for the owner/admin dashboards.
 */
export function NotificationBell({ onlyTypes }: { onlyTypes?: (type: string) => boolean } = {}) {
  const { language } = useSiteLanguage();
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [items, setItems] = useState<NotificationDto[] | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const loadItems = useCallback(
    () =>
      apiFetch<{ items: NotificationDto[] }>(`${NOTIFICATION_PATHS.notifications}/${NOTIFICATION_PATHS.mine}`).then((r) => {
        const shown = onlyTypes ? r.items.filter((n) => onlyTypes(n.type)) : r.items;
        setItems(shown);
        return shown;
      }),
    [onlyTypes],
  );

  const refreshCount = useCallback(() => {
    if (onlyTypes) {
      loadItems()
        .then((shown) => setUnreadCount(shown.filter((n) => !n.readAt).length))
        .catch(() => {
          /* non-critical widget */
        });
      return;
    }
    apiFetch<{ count: number }>(`${NOTIFICATION_PATHS.notifications}/${NOTIFICATION_PATHS.mine}/${NOTIFICATION_PATHS.unreadCount}`)
      .then((r) => setUnreadCount(r.count))
      .catch(() => {
        /* non-critical widget */
      });
  }, [onlyTypes, loadItems]);

  useEffect(() => {
    refreshCount();
    return setVisibleInterval(refreshCount, POLL_INTERVAL_MS);
  }, [refreshCount]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function toggleOpen() {
    const next = !open;
    setOpen(next);
    if (next && items === null) loadItems().catch(() => setItems([]));
  }

  function handleItemClick(n: NotificationDto) {
    if (!n.readAt) {
      apiFetch(`${NOTIFICATION_PATHS.notifications}/${n.id}/${NOTIFICATION_PATHS.read}`, { method: "POST" }).catch(() => {});
      setItems((prev) => (prev ?? []).map((it) => (it.id === n.id ? { ...it, readAt: new Date().toISOString() } : it)));
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    setOpen(false);
  }

  function markAllRead() {
    if (onlyTypes) {
      const unread = (items ?? []).filter((n) => !n.readAt);
      unread.forEach((n) => apiFetch(`${NOTIFICATION_PATHS.notifications}/${n.id}/${NOTIFICATION_PATHS.read}`, { method: "POST" }).catch(() => {}));
      setUnreadCount(0);
      setItems((prev) => (prev ?? []).map((it) => ({ ...it, readAt: it.readAt ?? new Date().toISOString() })));
      return;
    }
    apiFetch(`${NOTIFICATION_PATHS.notifications}/${NOTIFICATION_PATHS.mine}/${NOTIFICATION_PATHS.readAll}`, { method: "POST" })
      .then(() => {
        setUnreadCount(0);
        setItems((prev) => (prev ?? []).map((it) => ({ ...it, readAt: it.readAt ?? new Date().toISOString() })));
      })
      .catch(() => {});
  }

  return (
    <div ref={containerRef} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={toggleOpen}
        aria-label="Notifications"
        aria-expanded={open}
        style={{
          position: "relative",
          background: "none",
          border: "1px solid var(--bc-border)",
          borderRadius: 8,
          width: 36,
          height: 36,
          cursor: "pointer",
          fontSize: 16,
        }}
      >
        🔔
        {unreadCount > 0 && (
          <span
            style={{
              position: "absolute",
              top: -4,
              right: -4,
              background: "var(--bc-accent)",
              color: "#fff",
              fontSize: 10,
              fontWeight: 700,
              borderRadius: 999,
              minWidth: 16,
              height: 16,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "0 3px",
            }}
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className={styles.panel}
          style={{
            background: "var(--bc-surface)",
            border: "1px solid var(--bc-border)",
            borderRadius: "var(--bc-radius-md)",
            boxShadow: "var(--bc-shadow-lg)",
            zIndex: 60,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", borderBottom: "1px solid var(--bc-border)" }}>
            <strong style={{ fontSize: 13 }}>Notifications</strong>
            {unreadCount > 0 && (
              <button type="button" onClick={markAllRead} style={{ background: "none", border: "none", color: "var(--bc-muted)", fontSize: 12, cursor: "pointer", textDecoration: "underline" }}>
                Mark all read
              </button>
            )}
          </div>
          {items === null && <p style={{ padding: 14, fontSize: 13, color: "var(--bc-muted)" }}>Loading…</p>}
          {items?.length === 0 && <p style={{ padding: 14, fontSize: 13, color: "var(--bc-muted)" }}>No notifications yet.</p>}
          {items?.map((n) => {
            // These notices say themselves which salon and what happened.
            const own = n.type.startsWith("salon_request.") ? n.payload : null;
            const content = (
              <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                {!n.readAt && (
                  <span style={{ width: 7, height: 7, borderRadius: 999, background: "var(--bc-accent)", marginTop: 5, flexShrink: 0 }} />
                )}
                <div>
                  <div style={{ fontSize: 13, fontWeight: n.readAt ? 500 : 700, color: "var(--bc-ink)" }}>
                    {typeof own?.title === "string" ? own.title : (TYPE_LABEL[n.type] ?? notificationTypeLabel(language as Language, n.type))}
                  </div>
                  {(n.type === "shop.offer" || n.type === "shop.win_back" || n.type === "shop.package" || n.type === "booking.time_open") && typeof n.payload?.serviceName === "string" && (
                    <div style={{ fontSize: 12, color: "var(--bc-ink)" }}>{n.payload.serviceName}</div>
                  )}
                  {typeof own?.body === "string" && <div style={{ fontSize: 12, color: "var(--bc-ink)" }}>{own.body}</div>}
                  <div style={{ fontSize: 11, color: "var(--bc-muted)", marginTop: 2 }}>{timeAgo(n.createdAt)}</div>
                </div>
              </div>
            );
            const href = notificationHref(n.deepLink);
            return href ? (
              <Link
                key={n.id}
                href={href}
                role="menuitem"
                onClick={() => handleItemClick(n)}
                style={{ display: "block", padding: "10px 14px", borderBottom: "1px solid var(--bc-border)" }}
              >
                {content}
              </Link>
            ) : (
              <div
                key={n.id}
                role="menuitem"
                tabIndex={0}
                onClick={() => handleItemClick(n)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleItemClick(n);
                  }
                }}
                style={{ padding: "10px 14px", borderBottom: "1px solid var(--bc-border)", cursor: "pointer" }}
              >
                {content}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
