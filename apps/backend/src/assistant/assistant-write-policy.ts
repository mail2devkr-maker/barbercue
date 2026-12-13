import { AssistantActionId, type AssistantPreviewRow } from '@barbercue/shared';

/**
 * Issue #372: the single policy every Assistant WRITE goes through, for current and future actions.
 *
 *  1. The first command NEVER changes data. While a write is being previewed, the handler gets a
 *     READ-ONLY view of the services (`readOnly`): any data-changing call throws, and nothing is written.
 *     The only way to change data is the sealed, single-use confirmation, which re-checks the release
 *     gate, the shop/action allowlist, roles and shop ownership, and the record's before-state.
 *  2. Every preview asks a plain question: "Do you really want to ...?" plus Before → After.
 *  3. HIGH-RISK actions (deactivate, remove, cancel, price and hours changes...) carry a consequence
 *     warning and need an extra on-screen acknowledgement, enforced on the server at confirmation.
 *  4. Voice never confirms: "haan / yes / ok" is never a confirmation; only the Confirm button is.
 */
const A = AssistantActionId;

export const HIGH_RISK = new Set<string>([
  A.STAFF_SET_STATUS,
  A.SERVICE_ARCHIVE,
  A.SERVICE_SET_PRICE,
  A.CHAIRS_SET_STATUS,
  A.HOURS_SET,
  A.STAFF_HOURS_SET,
  A.QUEUE_NO_SHOW,
  A.QUEUE_CANCEL,
  A.BOOKING_CANCEL_BY_SHOP,
  A.BOOKING_RESCHEDULE_BY_SHOP,
  A.BOOKING_NO_SHOW,
  A.BOOKING_CORRECT_COMPLETED,
  A.MY_BOOKING_CANCEL,
  A.MY_BOOKING_RESCHEDULE,
  A.MY_QUEUE_LEAVE,
  A.OFFERS_PAUSE,
  A.SALON_PROFILE_SET,
  A.AUTO_ASSIGN_SET,
]);

/** What a high-risk change does beyond the row itself, in plain English. */
const CONSEQUENCE: Record<string, string> = {
  [A.STAFF_SET_STATUS]:
    'Inactive staff are not given new bookings or queue customers. Their existing records stay; this is not a permanent delete.',
  [A.SERVICE_ARCHIVE]:
    'Customers will not be able to book this service. It is hidden, not permanently deleted; it can be restored.',
  [A.SERVICE_SET_PRICE]:
    'New bookings will use the new price.',
  [A.CHAIRS_SET_STATUS]:
    'This changes how many chairs can be used; it is not a permanent delete.',
  [A.HOURS_SET]:
    'Customers will see the new timings and the booking slots will change.',
  [A.STAFF_HOURS_SET]: 'The booking slots for this staff member will change.',
  [A.QUEUE_NO_SHOW]: 'The customer will be marked as a no-show.',
  [A.QUEUE_CANCEL]: 'The customer will be removed from the queue.',
  [A.BOOKING_CANCEL_BY_SHOP]:
    'The booking will be cancelled and the customer will lose the slot.',
  [A.BOOKING_RESCHEDULE_BY_SHOP]: 'The time of the customer booking will change.',
  [A.BOOKING_NO_SHOW]: 'The booking will be marked as a no-show.',
  [A.BOOKING_CORRECT_COMPLETED]:
    'The record of a past booking will change.',
  [A.MY_BOOKING_CANCEL]: 'Your booking will be cancelled.',
  [A.MY_BOOKING_RESCHEDULE]: 'The time of your booking will change.',
  [A.MY_QUEUE_LEAVE]: 'You will leave the queue and lose your place.',
  [A.OFFERS_PAUSE]: 'Customers will stop seeing this offer.',
  [A.SALON_PROFILE_SET]: 'The public details of the shop will change.',
  [A.AUTO_ASSIGN_SET]: 'The way staff are assigned in the queue will change.',
};

export function isHighRisk(actionId: string): boolean {
  return HIGH_RISK.has(actionId);
}

export function consequenceFor(actionId: string): string | undefined {
  return CONSEQUENCE[actionId];
}

const clean = (v: string | null | undefined) => (v ?? '').toString().trim();

/**
 * The confirmation question shown on screen and spoken in a voice conversation. Built from the
 * exact preview rows, so it names the real target and values (never a guess).
 */
export function confirmationQuestion(
  actionId: string,
  title: string,
  rows: AssistantPreviewRow[],
): string {
  const r = rows[0];
  const label = clean(r?.label);
  const before = clean(r?.before);
  const after = clean(r?.after);
  const subject = label.replace(
    /\s+(status|price|name|duration|hours|timing|timings)$/i,
    '',
  );
  if (actionId === A.SERVICE_SET_PRICE && before && after)
    return `Do you want to change the ${subject} price from ${before} to ${after}?`;
  if (
    (actionId === A.CHAIRS_SET_STATUS || actionId === A.STAFF_SET_STATUS) &&
    after
  ) {
    const off = /off|inactive|band|repair|maintenance|removed|hata/i.test(
      after,
    );
    const what =
      subject ||
      (actionId === A.CHAIRS_SET_STATUS ? 'this chair' : 'this staff member');
    return off
      ? `Do you really want to take ${what} out of service (${after})?`
      : `Do you really want to bring ${what} back into service (${after})?`;
  }
  if (actionId === A.SERVICE_ARCHIVE)
    return `Do you really want to remove ${subject || 'this service'}?`;
  if (actionId === A.BOOKING_CANCEL_BY_SHOP || actionId === A.MY_BOOKING_CANCEL)
    return `Do you really want to cancel ${subject || 'this booking'}?`;
  if (label && after && before)
    return `Do you really want to change ${label} from ${before} to ${after}?`;
  if (label && after)
    return `Do you really want to continue with ${label}: ${after}?`;
  return `Do you really want to make this change: ${title}?`;
}

export const PREVIEW_FOOTER =
  'Check Before → After below, then press Confirm or Cancel on the screen. Nothing has changed yet.';
export const CANCELLED_MESSAGE =
  'Cancelled. Nothing was changed.';
export const EDIT_DISABLED_MESSAGE =
  'Editing is disabled for this testing account; nothing was changed.';
export const ACK_REQUIRED_MESSAGE =
  'This is a significant change. Tick the "I understand" box first, then press Confirm. Nothing was changed.';
export const VOICE_YES_MESSAGE =
  'Changes are confirmed only with the Confirm button on the screen, not by saying "yes". Nothing was changed.';

/** "haan", "yes", "ok", "confirm"... alone: never a confirmation. */
export const BARE_YES =
  /^(?:haan|haa|han|ha|haan ji|ji haan|ji|yes|yeah|yep|ok|okay|okk|confirm|confirmed|kar do|kardo|kar dijiye|theek hai|thik hai|sure|done|go ahead|हाँ|हां|हा|जी हाँ|जी हां|ओके|ठीक है|कर दो)$/u;

export function isBareYes(text: string): boolean {
  const t = text
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/[^\p{L}\p{M}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return BARE_YES.test(t);
}

// ---------------------------------------------------------------- read-only services for previews

export class PreviewMutationError extends Error {
  constructor(readonly method: string) {
    super(
      `A data-changing call (${method}) was attempted while previewing; refused.`,
    );
  }
}

// Method names that change data. Reads (get, list, find, count, summarize...) pass through.
const MUTATING =
  /^(create|update|upsert|delete|remove|set|add|archive|restore|rename|cancel|reschedule|mark|call|complete|take|assign|start|end|close|open|publish|pause|resume|reply|join|leave|approve|reject|toggle|record|issue|refund|book|correct|log|schedule|save|send|apply|confirm|execute|import|activate|deactivate|clear|reset|write|edit|insert|move|transfer)(?=[A-Z]|$)/;
const PRISMA_WRITES = new Set([
  'create',
  'createMany',
  'createManyAndReturn',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'upsert',
  'delete',
  'deleteMany',
  '$executeRaw',
  '$executeRawUnsafe',
  '$transaction',
]);

function guard<T extends object>(
  target: T,
  path: string,
  prismaLike: boolean,
): T {
  return new Proxy(target, {
    get(obj, prop, receiver) {
      const value = Reflect.get(obj, prop, receiver) as unknown;
      if (typeof prop !== 'string') return value;
      const name = `${path}.${prop}`;
      if (typeof value === 'function') {
        if (prismaLike ? PRISMA_WRITES.has(prop) : MUTATING.test(prop))
          return () => {
            throw new PreviewMutationError(name);
          };
        return (value as (...a: unknown[]) => unknown).bind(obj);
      }
      // Prisma model delegates (prisma.chair, prisma.salon...) are objects: guard their methods too.
      if (prismaLike && value && typeof value === 'object')
        return guard(value as object, name, true);
      return value;
    },
  });
}

/** The services a write PREVIEW may use: reads only. Any data-changing method throws. */
export function readOnly<D extends Record<string, unknown>>(deps: D): D {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(deps))
    out[k] =
      v && typeof v === 'object' ? guard(v as object, k, k === 'prisma') : v;
  return out as D;
}
