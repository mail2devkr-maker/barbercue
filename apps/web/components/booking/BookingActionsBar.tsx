"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChatWithSalonButton } from "../connect/ChatWithSalonButton";
import { Button } from "../ui/Button";
import { CancelBookingButton } from "./CancelBookingButton";
import { isCustomerBookingActionable, telHrefFor, type BookingDetailDto } from "@barbercue/shared";
import { directionsUrl, rebookUrl, salonPageUrl, shareOrCopy, whatsappShareUrl } from "../../lib/booking-actions";
import styles from "./booking.module.css";

const CANCELLABLE_STATUSES = new Set(["CONFIRMED", "PENDING_PAYMENT"]);

type BookingConfirmationActions = {
  /** Chat is hidden for cancelled bookings; the component also honours the Connect feature flag. */
  showChat: boolean;
  onBookAnother: () => void;
  /** Passed only while the booking is genuinely cancellable. */
  onCancel?: () => void;
};

// Small inline icons so each action is recognisable at a glance: a map pin for directions, a phone
// handset for calling, the WhatsApp chat bubble, a share node, a repeat arrow and a calendar.
function PinIcon() {
  return (
    <svg className={styles.actionIcon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Z" />
      <circle cx="12" cy="9" r="2.6" fill="#fff" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg className={styles.actionIcon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2Z"
      />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg className={styles.actionIcon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M18 16.1c-.8 0-1.5.3-2 .8l-7.1-4.2a3 3 0 0 0 0-1.4L16 7.2a3 3 0 1 0-1-2.2c0 .2 0 .5.1.7L8 9.8a3 3 0 1 0 0 4.4l7.1 4.2-.1.6a3 3 0 1 0 3-2.9Z"
      />
    </svg>
  );
}

function RepeatIcon() {
  return (
    <svg className={styles.actionIcon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M7 7h10v3l4-4-4-4v3H5v6h2V7Zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4Z"
      />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg className={styles.actionIcon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M7 2h2v2h6V2h2v2h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2V2Zm12 8H5v9h14v-9Zm-7 1.5 1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3-1.7-1.6 2.3-.3 1-2.1Z"
      />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg className={styles.actionIcon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"
      />
    </svg>
  );
}

/** Directions/Share/Book again/Reschedule — the convenience actions available on any booking row,
 * shared by "my bookings", the next-chair card, and the post-confirm view so the four never drift
 * apart into subtly different implementations. */
export function BookingActionsBar({
  booking,
  onReschedule,
  chatSlot,
  cancelSlot,
  confirmation,
}: {
  booking: BookingDetailDto;
  onReschedule?: (booking: BookingDetailDto) => void;
  /** "Chat with Salon" — placed right before "Call shop" so both ways to reach the shop sit together. */
  chatSlot?: ReactNode;
  /** The page's cancel control — placed second last, just before "Book again". */
  cancelSlot?: ReactNode;
  /** When present, renders the unified post-confirmation action order. Other booking-list usages keep their existing layout. */
  confirmation?: BookingConfirmationActions;
}) {
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  async function handleShare() {
    const result = await shareOrCopy({
      title: booking.salonName,
      text: `Book at ${booking.salonName} on FastQue`,
      url: salonPageUrl(booking),
    });
    if (result === "shared") setShareStatus(null);
    else if (result === "copied") setShareStatus("Link copied to clipboard.");
    else if (result === "unsupported") setShareStatus("Sharing isn't supported on this browser.");
    else setShareStatus(null);
  }

  // The confirmation screen uses one DOM tree so visual order, keyboard order and screen-reader
  // order cannot drift between the old two action groups.
  if (confirmation) {
    const phoneHref = telHrefFor(booking.shopPhone);
    const canReschedule =
      !!onReschedule &&
      CANCELLABLE_STATUSES.has(booking.status) &&
      isCustomerBookingActionable(booking);

    return (
      <div className={styles.confirmationActions} role="group" aria-label="Booking actions" data-testid="booking-confirmation-actions">
        <div className={styles.confirmationActionItem} data-action="directions">
          <a
            href={directionsUrl(booking)}
            target="_blank"
            rel="noopener noreferrer"
            className={`${styles.actionPill} ${styles.actionMaps} ${styles.confirmationAction}`}
          >
            <PinIcon />
            Get Directions
          </a>
        </div>

        <div className={styles.confirmationContactRow} data-testid="booking-confirmation-contact-actions">
          {confirmation.showChat && (
            <div className={styles.confirmationContactItem} data-action="chat">
              <ChatWithSalonButton
                bookingId={booking.id}
                className={`${styles.actionPill} ${styles.confirmationAction} ${styles.actionChat}`}
              />
            </div>
          )}
          {phoneHref && (
            <div className={styles.confirmationContactItem} data-action="call">
              <a href={phoneHref} className={`${styles.actionPill} ${styles.actionCall} ${styles.confirmationAction}`}>
                <PhoneIcon />
                Call shop
              </a>
            </div>
          )}
        </div>

        <div className={styles.confirmationActionItem} data-action="book-another">
          <Button
            type="button"
            variant="primary"
            className={`${styles.confirmationAction} ${styles.confirmationBookAnother}`}
            onClick={confirmation.onBookAnother}
          >
            Book another service
          </Button>
        </div>

        <div className={styles.confirmationActionItem} data-action="view-bookings">
          <Link
            href="/account/bookings"
            className={`${styles.actionPill} ${styles.confirmationAction} ${styles.confirmationViewBookings}`}
          >
            View my bookings
          </Link>
        </div>

        <div className={styles.confirmationShareRow}>
          <div className={styles.confirmationActionItem} data-action="share">
            <button
              type="button"
              className={`${styles.actionPill} ${styles.actionShare} ${styles.confirmationAction}`}
              onClick={() => void handleShare()}
            >
              <ShareIcon />
              Share
            </button>
          </div>
          <div className={styles.confirmationActionItem} data-action="whatsapp">
            <a
              href={whatsappShareUrl(`Check out ${booking.salonName} on FastQue: ${salonPageUrl(booking)}`)}
              target="_blank"
              rel="noopener noreferrer"
              className={`${styles.actionPill} ${styles.actionWhatsApp} ${styles.confirmationAction}`}
            >
              <WhatsAppIcon />
              Share on WhatsApp
            </a>
          </div>
        </div>

        {shareStatus && <span className={styles.shareStatus} role="status">{shareStatus}</span>}

        {canReschedule && (
          <div className={styles.confirmationActionItem} data-action="reschedule">
            <button
              type="button"
              className={`${styles.actionPill} ${styles.actionReschedule} ${styles.confirmationAction}`}
              onClick={() => onReschedule?.(booking)}
            >
              <CalendarIcon />
              Reschedule
            </button>
          </div>
        )}

        {confirmation.onCancel && (
          <div className={styles.confirmationActionItem} data-action="cancel">
            <CancelBookingButton
              label="Cancel this booking"
              onClick={confirmation.onCancel}
            />
          </div>
        )}

        <div className={styles.confirmationActionItem} data-action="book-again">
          <Link
            href={rebookUrl(booking)}
            className={`${styles.actionPill} ${styles.actionRebook} ${styles.confirmationAction}`}
          >
            <RepeatIcon />
            Book again
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.actionsBar}>
      <a href={directionsUrl(booking)} target="_blank" rel="noopener noreferrer" className={`${styles.actionPill} ${styles.actionMaps}`}>
        <PinIcon />
        Get Directions
      </a>
      {chatSlot}
      {/* Present only when the shop owner chose to publish their number (see Shop settings). */}
      {telHrefFor(booking.shopPhone) && (
        <a href={telHrefFor(booking.shopPhone)!} className={`${styles.actionPill} ${styles.actionCall}`}>
          <PhoneIcon />
          Call shop
        </a>
      )}
      <button type="button" className={`${styles.actionPill} ${styles.actionShare}`} onClick={() => void handleShare()}>
        <ShareIcon />
        Share
      </button>
      <a
        href={whatsappShareUrl(`Check out ${booking.salonName} on FastQue: ${salonPageUrl(booking)}`)}
        target="_blank"
        rel="noopener noreferrer"
        className={`${styles.actionPill} ${styles.actionWhatsApp}`}
      >
        <WhatsAppIcon />
        Share on WhatsApp
      </a>
      {onReschedule && CANCELLABLE_STATUSES.has(booking.status) && isCustomerBookingActionable(booking) && (
        <button type="button" className={`${styles.actionPill} ${styles.actionReschedule}`} onClick={() => onReschedule(booking)}>
          <CalendarIcon />
          Reschedule
        </button>
      )}
      {cancelSlot}
      <Link href={rebookUrl(booking)} className={`${styles.actionPill} ${styles.actionRebook}`}>
        <RepeatIcon />
        Book again
      </Link>
      {shareStatus && <span className={styles.shareStatus}>{shareStatus}</span>}
    </div>
  );
}
