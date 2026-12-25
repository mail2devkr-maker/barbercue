import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  BookingErrorCode,
  SalonStatus,
  WIN_BACK_AFTER_DAYS,
  WIN_BACK_AGAIN_DAYS,
  WIN_BACK_UP_TO_DAYS,
  normalizeContactPhone,
  pushCopyFor,
  type Language,
  type WinBackDto,
  type WinBackPersonDto,
  type WinBackSendResultDto,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PushDispatchService } from '../push-notifications/push-dispatch.service';
import { recordInvite } from './customer-invites';

const DAY = 24 * 60 * 60 * 1000;
const LIST_LIMIT = 200;
/** One press; a bigger shop presses again for the rest. */
const SEND_LIMIT = 300;

export interface VisitorRow {
  customerId: string | null;
  accountPhone: string | null;
  givenPhone: string | null;
  name: string | null;
  lastService: string | null;
  /** The latest booking or queue visit that was not cancelled or missed; a coming appointment lies ahead. */
  lastSeen: Date;
  lastVisitAt: Date | null;
  visits: number;
  /** Turned offers off in the notification settings. */
  optedOut: boolean;
}

/**
 * Who has not come for a month or more. The same person can be in the rows twice, once with an account and once
 * as a counter customer with only a phone number: a later visit, or a "no offers" choice, on either counts for both.
 */
export function winBackPeople(
  rows: readonly VisitorRow[],
  now: Date,
): Array<Omit<WinBackPersonDto, 'invitedAt'>> {
  const phoneOf = (r: VisitorRow) =>
    normalizeContactPhone(r.accountPhone) ?? normalizeContactPhone(r.givenPhone);
  const groups = new Map<string, VisitorRow[]>();
  for (const row of rows) {
    const id = phoneOf(row) ?? row.customerId;
    if (id) groups.set(id, [...(groups.get(id) ?? []), row]);
  }
  const people: Array<Omit<WinBackPersonDto, 'invitedAt'>> = [];
  for (const group of groups.values()) {
    if (group.some((r) => r.optedOut)) continue;
    const seen = Math.max(...group.map((r) => r.lastSeen.getTime()));
    if (seen > now.getTime() - WIN_BACK_AFTER_DAYS * DAY) continue;
    const visited = group
      .filter((r) => r.lastVisitAt !== null)
      .sort((a, b) => b.lastVisitAt!.getTime() - a.lastVisitAt!.getTime());
    if (visited.length === 0) continue;
    const last = visited[0].lastVisitAt!;
    if (last.getTime() < now.getTime() - WIN_BACK_UP_TO_DAYS * DAY) continue;
    const account = group.find((r) => r.customerId !== null);
    const phone = group.map(phoneOf).find((p) => p !== null) ?? null;
    people.push({
      key: account?.customerId ?? phone!,
      name: visited.find((r) => r.name)?.name ?? null,
      phone,
      lastVisitAt: last.toISOString(),
      visits: visited.reduce((sum, r) => sum + r.visits, 0),
      lastService: visited[0].lastService,
      inApp: account !== undefined,
    });
  }
  return people.sort((a, b) => b.lastVisitAt.localeCompare(a.lastVisitAt));
}

/** "Call them back": the shop's customers who have not come for a month, and one press to ask them again. */
@Injectable()
export class WinBackService {
  private readonly logger = new Logger(WinBackService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly salonAccess: SalonAccessService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly push?: PushDispatchService,
  ) {}

  async list(userId: string, salonId: string): Promise<WinBackDto> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    const people = await this.people(salonId, new Date());
    return {
      total: people.length,
      canNotify: people.filter((p) => p.inApp && !p.invitedAt).length,
      people: people.slice(0, LIST_LIMIT),
    };
  }

  /** How many are on the list and were not asked this month, for the shop's morning report. */
  async waiting(salonId: string, now: Date): Promise<number> {
    return (await this.people(salonId, now)).filter((p) => !p.invitedAt).length;
  }

  /** One press: an in-app message to everyone on the list who has an account and was not asked this month. */
  async send(userId: string, salonId: string): Promise<WinBackSendResultDto> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    const salon = await this.prisma.salon.findUniqueOrThrow({
      where: { id: salonId },
      select: {
        name: true,
        slug: true,
        status: true,
        city: { select: { slug: true, countryCode: true } },
      },
    });
    if (salon.status !== (SalonStatus.ACTIVE as string)) {
      throw new AppException(
        BookingErrorCode.INVALID_FILTER,
        'Your shop is not open to the public yet, so customers cannot book.',
        HttpStatus.CONFLICT,
      );
    }
    const now = new Date();
    const wanted = (await this.people(salonId, now))
      .filter((p) => p.inApp && !p.invitedAt)
      .slice(0, SEND_LIMIT);
    const link = `book/${salon.slug}?country=${salon.city.countryCode.toLowerCase()}&city=${salon.city.slug}`;
    const sent = await this.prisma.$transaction(
      async (tx) => {
        const claimed: string[] = [];
        for (const person of wanted) {
          // Two presses at once: only the one that wrote the row sends the message.
          const first = await recordInvite(tx, {
            salonId,
            kind: 'WIN_BACK',
            person: person.key,
            channel: 'APP',
            now,
            notSince: new Date(now.getTime() - WIN_BACK_AGAIN_DAYS * DAY),
          });
          if (!first) continue;
          await this.notifications.notifyInTransaction(
            tx,
            person.key,
            'shop.win_back',
            { salonId, salonName: salon.name, serviceName: salon.name },
            link,
          );
          claimed.push(person.key);
        }
        await tx.auditLog.create({
          data: {
            actorUserId: userId,
            action: 'WIN_BACK_SENT',
            entityType: 'Salon',
            entityId: salonId,
            metadata: { recipients: claimed.length },
          },
        });
        return claimed;
      },
      { timeout: 20_000 },
    );
    // Phone notifications go out in the background; the message in the app is already saved.
    void this.pushAll(sent, salon.name, salonId, link);
    return { sent: sent.length };
  }

  /** The shop opened a ready WhatsApp message for this person. */
  async markInvited(
    userId: string,
    salonId: string,
    key: string,
  ): Promise<{ invitedAt: string }> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    const now = new Date();
    const known = (await this.people(salonId, now)).some((p) => p.key === key);
    if (!known) {
      throw new AppException(
        BookingErrorCode.INVALID_FILTER,
        'This customer is no longer on the list.',
        HttpStatus.NOT_FOUND,
      );
    }
    await recordInvite(this.prisma, {
      salonId,
      kind: 'WIN_BACK',
      person: key,
      channel: 'WHATSAPP',
      now,
    });
    return { invitedAt: now.toISOString() };
  }

  private async people(
    salonId: string,
    now: Date,
  ): Promise<WinBackPersonDto[]> {
    const people = winBackPeople(await this.visitors(salonId), now);
    if (people.length === 0) return [];
    const asked = await this.prisma.salonCustomerInvite.findMany({
      where: {
        salonId,
        kind: 'WIN_BACK',
        invitedAt: { gt: new Date(now.getTime() - WIN_BACK_AGAIN_DAYS * DAY) },
      },
      select: { person: true, invitedAt: true },
    });
    const at = new Map(asked.map((a) => [a.person, a.invitedAt.toISOString()]));
    return people.map((p) => ({ ...p, invitedAt: at.get(p.key) ?? null }));
  }

  private visitors(salonId: string): Promise<VisitorRow[]> {
    return this.prisma.$queryRaw<VisitorRow[]>(Prisma.sql`
      SELECT
        v."customerId",
        u."phone" AS "accountPhone",
        (ARRAY_AGG(v."phone" ORDER BY v."at" DESC) FILTER (WHERE v."phone" IS NOT NULL))[1] AS "givenPhone",
        (ARRAY_AGG(v."name" ORDER BY v."at" DESC) FILTER (WHERE v."name" IS NOT NULL))[1] AS "name",
        (ARRAY_AGG(v."service" ORDER BY v."at" DESC) FILTER (WHERE v."done"))[1] AS "lastService",
        MAX(v."at") AS "lastSeen",
        MAX(v."at") FILTER (WHERE v."done") AS "lastVisitAt",
        (COUNT(*) FILTER (WHERE v."done"))::int AS "visits",
        EXISTS (
          SELECT 1 FROM "notification_preferences" p
          WHERE p."userId" = v."customerId" AND p."category"::text = 'PROMOTIONAL' AND p."enabled" = false
        ) AS "optedOut"
      FROM (
        SELECT b."customerId", NULLIF(BTRIM(b."guestName"), '') AS "name", b."guestPhone" AS "phone",
               s."name" AS "service", b."slotStart" AS "at", b."status"::text = 'COMPLETED' AS "done"
        FROM "bookings" b
        LEFT JOIN "services" s ON s."id" = b."serviceId"
        WHERE b."salonId" = ${salonId} AND b."status"::text IN ('PENDING_PAYMENT', 'CONFIRMED', 'COMPLETED')
        UNION ALL
        SELECT q."customerId", NULLIF(BTRIM(q."contactName"), ''), q."contactPhone",
               s."name", COALESCE(q."serviceCompletedAt", q."joinedAt"), q."status"::text = 'COMPLETED'
        FROM "queue_entries" q
        LEFT JOIN "services" s ON s."id" = q."serviceId"
        WHERE q."salonId" = ${salonId} AND q."bookingId" IS NULL
          AND q."status"::text IN ('WAITING', 'CALLED', 'IN_SERVICE', 'COMPLETED')
      ) v
      LEFT JOIN "users" u ON u."id" = v."customerId"
      WHERE (v."customerId" IS NULL AND v."phone" IS NOT NULL)
         OR (u."deletedAt" IS NULL AND u."status"::text = 'ACTIVE')
      GROUP BY v."customerId", CASE WHEN v."customerId" IS NULL THEN v."phone" END, u."phone"
      ORDER BY MAX(v."at") DESC
      LIMIT 5000
    `);
  }

  private async pushAll(
    userIds: string[],
    shopName: string,
    salonId: string,
    path: string,
  ): Promise<void> {
    if (!this.push || userIds.length === 0) return;
    try {
      const users = await this.prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, preferredLanguage: true },
      });
      for (const user of users) {
        await this.push.dispatchToUser(user.id, {
          ...pushCopyFor(user.preferredLanguage as Language | null).winBack({
            shopName,
          }),
          data: { type: 'shop.win_back', salonId, path },
        });
      }
    } catch (err) {
      this.logger.warn(
        `Win-back push stopped: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
    }
  }
}
