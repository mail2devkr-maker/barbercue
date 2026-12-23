import { createHmac, timingSafeEqual } from 'node:crypto';
import type { VisitFeedbackDto } from '@barbercue/shared';

// The link a shop sends a customer to rate a finished visit. Most Live Queue customers have no
// account, and their own ticket token is stored only as a hash, so the link carries a signature
// over the visit id instead. It allows one thing: reading and giving that visit's feedback (which
// only the shop sees). It sits after "#", so it never reaches server logs or a Referer header.

/** How long after the service a link keeps working. */
export const FEEDBACK_LINK_DAYS = 30;

function sign(queueEntryId: string): string | null {
  const base = process.env.JWT_ACCESS_SECRET;
  if (!base || base.length < 16) return null;
  const key = createHmac('sha256', base)
    .update('fastque-visit-feedback-link-v1')
    .digest();
  return createHmac('sha256', key).update(queueEntryId).digest('base64url');
}

export function isFeedbackToken(queueEntryId: string, token: string): boolean {
  const expected = sign(queueEntryId);
  if (!expected) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

function webOrigin(): string {
  return (process.env.WEB_BASE_URL?.trim() || 'https://fastque.com').replace(
    /\/+$/,
    '',
  );
}

type Rating = { rating: number; comment: string | null } | null | undefined;

/** A completed Live Queue visit (or an in-shop appointment, which has no account to sign in with). */
export function queueVisitFeedback(visit: {
  id: string;
  serviceCompletedAt: Date | null;
  queueFeedback?: Rating;
}): VisitFeedbackDto {
  if (visit.queueFeedback)
    return {
      rating: visit.queueFeedback.rating,
      comment: visit.queueFeedback.comment,
      link: null,
    };
  const tooOld =
    !visit.serviceCompletedAt ||
    Date.now() - visit.serviceCompletedAt.getTime() >
      FEEDBACK_LINK_DAYS * 24 * 60 * 60_000;
  const token = tooOld ? null : sign(visit.id);
  return {
    rating: null,
    comment: null,
    link: token ? `${webOrigin()}/feedback/${visit.id}#${token}` : null,
  };
}

/** A completed appointment booked from an account: rated there as a public review, after sign-in. */
export function bookingFeedback(review: Rating): VisitFeedbackDto {
  return review
    ? { rating: review.rating, comment: review.comment, link: null }
    : { rating: null, comment: null, link: `${webOrigin()}/account/reviews` };
}
