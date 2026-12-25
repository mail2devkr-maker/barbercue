import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';

interface Invite {
  salonId: string;
  kind: 'WIN_BACK' | 'JOIN';
  /** Account id, or the phone number of someone without an account. */
  person: string;
  channel: 'APP' | 'WHATSAPP';
  now: Date;
  /** Write only when this person was not asked after this moment. */
  notSince?: Date;
}

// The columns are TIMESTAMP(3) without a time zone, holding UTC; a Date parameter would follow the connection's zone.
const utc = (at: Date) =>
  Prisma.sql`CAST(${at.toISOString().replace(/Z$/, '')} AS TIMESTAMP(3))`;

/** Remembers that the shop asked this person now. False when somebody was faster (see `notSince`). */
export async function recordInvite(
  db: Pick<Prisma.TransactionClient, '$executeRaw'>,
  invite: Invite,
): Promise<boolean> {
  const { salonId, kind, person, channel, now, notSince } = invite;
  const count = await db.$executeRaw(Prisma.sql`
    INSERT INTO "salon_customer_invites" ("id", "salonId", "kind", "person", "channel", "invitedAt")
    VALUES (${randomUUID()}, ${salonId}, ${kind}, ${person}, ${channel}, ${utc(now)})
    ON CONFLICT ("salonId", "kind", "person")
    DO UPDATE SET "channel" = EXCLUDED."channel", "invitedAt" = EXCLUDED."invitedAt"
    ${notSince ? Prisma.sql`WHERE "salon_customer_invites"."invitedAt" <= ${utc(notSince)}` : Prisma.empty}
  `);
  return count > 0;
}
