import { CanActivate, HttpStatus, Injectable } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { TipErrorCode } from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { payPurposeEnabled, payRouteEnabled } from '../pay/pay-config';

/**
 * FastQue Digital Tips switches (docs/tips/ROLLOUT.md). Everything is off unless turned on.
 *
 *   TIPS_ENABLED=true     the tips API answers at all (404 everywhere otherwise)
 *   WEB_BASE_URL          origin printed in tipping links
 *
 * Tracked tips also need FastQue Pay (PAY_ENABLED, STAFF_TIP in PAY_PURPOSES) with split payments
 * (PAY_ROUTE_ENABLED): without them FastQue would be holding staff money, which it must never do.
 */
export const tipsEnabled = (): boolean => process.env.TIPS_ENABLED === 'true';

export const trackedTipsPossible = (): boolean =>
  payPurposeEnabled('STAFF_TIP') && payRouteEnabled();

export const tipError = (
  code: string,
  message: string,
  status: HttpStatus = HttpStatus.BAD_REQUEST,
  details?: Record<string, unknown>,
) => new AppException(code, message, status, details);

export const tipNotFound = (what = 'Tip') =>
  tipError(TipErrorCode.NOT_FOUND, `${what} was not found.`, HttpStatus.NOT_FOUND);
export const tipConflict = (message: string, code: string = TipErrorCode.INVALID_STATE, details?: Record<string, unknown>) =>
  tipError(code, message, HttpStatus.CONFLICT, details);
export const tipForbidden = (message = 'You cannot do this.') =>
  tipError(TipErrorCode.FORBIDDEN, message, HttpStatus.FORBIDDEN);

@Injectable()
export class TipsEnabledGuard implements CanActivate {
  canActivate(): boolean {
    if (!tipsEnabled()) throw tipError(TipErrorCode.DISABLED, 'Digital tips are not available.', HttpStatus.NOT_FOUND);
    return true;
  }
}

// ---------------------------------------------------------------- keys

function keyFor(use: string): Buffer {
  const base = process.env.JWT_ACCESS_SECRET;
  if (!base || base.length < 16) throw new Error('JWT_ACCESS_SECRET is not set.');
  return createHmac('sha256', base).update(use).digest();
}

/** Lets a guest read and finish the one order they made; never printed or put in a URL. */
export function guestOrderKey(orderId: string): string {
  return createHmac('sha256', keyFor('fastque-tip-order-v1')).update(orderId).digest('base64url');
}

export function isGuestOrderKey(orderId: string, key: string | undefined): boolean {
  if (!key) return false;
  const a = Buffer.from(guestOrderKey(orderId));
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

const HANDOFF_MS = 30 * 60_000;
const handoffSign = (orderId: string, customerId: string, until: string) =>
  createHmac('sha256', keyFor('fastque-tip-handoff-v1')).update(`${orderId}:${customerId}:${until}`).digest('base64url');

/** Lets a customer of the phone app pay their own order on the web page: this order only, for half an hour. */
export function handoffKey(orderId: string, customerId: string): string {
  const until = String(Date.now() + HANDOFF_MS);
  return `${until}.${handoffSign(orderId, customerId, until)}`;
}

export function isHandoffKey(orderId: string, customerId: string, key: string | undefined): boolean {
  const [until, sign] = (key ?? '').split('.');
  if (!sign || !/^\d{13}$/.test(until) || Number(until) < Date.now()) return false;
  const a = Buffer.from(handoffSign(orderId, customerId, until));
  const b = Buffer.from(sign);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Same UPI ID, same value; useless without the key. */
export function vpaFingerprint(vpa: string): string {
  return createHmac('sha256', keyFor('fastque-tip-vpa-v1')).update(vpa.trim().toLowerCase()).digest('hex');
}

/** 128 random bits. */
export const newLinkToken = (): string => randomBytes(16).toString('base64url');

/** Short number for people to read out: TIP-7KQ2M9XP. No look-alike letters. */
export function newTipReference(): string {
  const abc = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  return `TIP-${Array.from(randomBytes(8), (b) => abc[b % abc.length]).join('')}`;
}

/** The token sits after "#", so it never reaches server logs or a Referer header. */
export function tipLinkUrl(token: string): string {
  return `${(process.env.WEB_BASE_URL?.trim() || 'https://fastque.com').replace(/\/+$/, '')}/tip#${token}`;
}
export const tipHandoffUrl = (orderId: string, customerId: string): string => tipLinkUrl(`pay:${orderId}:${handoffKey(orderId, customerId)}`);
