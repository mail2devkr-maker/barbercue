import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { BookingStatus, InvoiceStatus, Prisma, QueueEntryStatus, ServiceSessionStatus, type TipVisitCredit } from '@prisma/client';
import { TipErrorCode, decimalStringToPaise, type AuthenticatedUser, type TipVisitStaffInput } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ServiceCompletedHook } from '../queue/service-completed.hook';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { resolveEffectiveBookingServices } from '../bookings/effective-booking-services';
import type { Tx } from '../pay/payables/payable';
import { TipAuditService } from './tip-audit.service';
import { TipNotifyService } from './tip-notify.service';
import { TipSettingsService } from './tip-settings.service';
import { newLinkToken, tipConflict, tipError, tipForbidden, tipLinkUrl, tipNotFound } from './tips-config';

/** How a customer or a printed bill points at a visit. */
export interface TipSource {
  link?: string;
  bookingId?: string;
  queueEntryId?: string;
  invoiceId?: string;
}

const DAY = 86_400_000;
/** An owner may still correct who did a service this long after the visit. */
export const CORRECTION_HOURS = 48;

export const visitInclude = {
  salon: { select: { id: true, name: true, status: true, ownerUserId: true, timezone: true } },
  credits: { where: { supersededAt: null }, orderBy: { lineNo: 'asc' } },
} satisfies Prisma.TipVisitInclude;
export type TipVisitFull = Prisma.TipVisitGetPayload<{ include: typeof visitInclude }>;

/**
 * Who did what, frozen when the visit was completed. The completed service session names the
 * person; nothing is guessed when there is none.
 */
@Injectable()
export class TipVisitsService implements OnModuleInit {
  private readonly logger = new Logger(TipVisitsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly hook: ServiceCompletedHook,
    private readonly settings: TipSettingsService,
    private readonly audit: TipAuditService,
    private readonly notify: TipNotifyService,
    private readonly salonAccess: SalonAccessService,
  ) {}

  onModuleInit(): void {
    this.hook.register(async (e) => {
      const { active, setting } = await this.settings.salon(e.salonId);
      if (!active) return;
      const visit = await this.ensure({ queueEntryId: e.queueEntryId });
      if (visit && setting?.remindersEnabled) await this.notify.remind(visit);
    });
  }

  // ---------------------------------------------------------------- snapshot

  /** The visit's record, created on first need. Null when the visit is not completed (any more). */
  async ensure(ref: { bookingId?: string | null; queueEntryId?: string | null }): Promise<TipVisitFull | null> {
    const src = ref.bookingId ? await this.readBooking(ref.bookingId) : ref.queueEntryId ? await this.readQueue(ref.queueEntryId) : null;
    if (!src) return null;
    const where = src.bookingId ? { bookingId: src.bookingId } : { queueEntryId: src.queueEntryId! };
    const existing = await this.prisma.tipVisit.findUnique({ where, include: visitInclude });
    if (existing) return existing;
    try {
      return await this.prisma.tipVisit.create({
        data: {
          salonId: src.salonId,
          bookingId: src.bookingId,
          queueEntryId: src.queueEntryId,
          customerId: src.customerId,
          completedAt: src.completedAt,
          credits: {
            create: src.lines.map((l, i) => ({
              lineNo: i,
              serviceId: l.serviceId,
              serviceName: l.name.slice(0, 200),
              pricePaise: l.pricePaise,
              staffId: src.performer?.id ?? null,
              staffName: src.performer?.name.slice(0, 120) ?? null,
              source: src.performer ? 'SESSION' : null,
            })),
          },
        },
        include: visitInclude,
      });
    } catch (e) {
      // Two requests at once: the first one wins, both use it.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return this.prisma.tipVisit.findUnique({ where, include: visitInclude });
      throw e;
    }
  }

  private async readQueue(id: string): Promise<SourceVisit | null> {
    const q = await this.prisma.queueEntry.findUnique({ where: { id }, include: queueInclude });
    if (!q || q.status !== QueueEntryStatus.COMPLETED) return null;
    if (q.bookingId) return this.readBooking(q.bookingId);
    const s = q.serviceSessions[0];
    const service = s?.service ?? q.service;
    return {
      salonId: q.salonId,
      bookingId: null,
      queueEntryId: q.id,
      customerId: q.customerId,
      completedAt: q.serviceCompletedAt ?? s?.endedAt ?? q.updatedAt,
      performer: s ? { id: s.staff.id, name: s.staff.displayName } : null,
      lines: [
        ...(service ? [{ serviceId: service.id, name: service.name, pricePaise: paise(service.price) }] : []),
        ...q.addOns.map((a) => ({ serviceId: a.serviceId, name: a.name, pricePaise: paise(a.price) })),
      ],
    };
  }

  private async readBooking(id: string): Promise<SourceVisit | null> {
    const b = await this.prisma.booking.findUnique({
      where: { id },
      include: { service: { select: { name: true, durationMinutes: true, price: true } }, services: { orderBy: { sortOrder: 'asc' } }, queueEntries: { take: 1, include: queueInclude } },
    });
    if (!b || b.status !== BookingStatus.COMPLETED) return null;
    const q = b.queueEntries[0];
    const s = q?.serviceSessions[0];
    return {
      salonId: b.salonId,
      bookingId: b.id,
      queueEntryId: q?.id ?? null,
      customerId: b.customerId,
      completedAt: q?.serviceCompletedAt ?? s?.endedAt ?? b.slotEnd,
      performer: s ? { id: s.staff.id, name: s.staff.displayName } : null,
      lines: [
        ...resolveEffectiveBookingServices(b).map((x) => ({ serviceId: x.serviceId, name: x.serviceName, pricePaise: paise(x.price) })),
        ...(q?.addOns ?? []).map((a) => ({ serviceId: a.serviceId, name: a.name, pricePaise: paise(a.price) })),
      ],
    };
  }

  // ---------------------------------------------------------------- finding a visit

  /** A customer's own visit, or the visit behind a valid link. Says "not found" for anything else. */
  async resolve(source: TipSource, user: AuthenticatedUser | null): Promise<{ visit: TipVisitFull; viaLink: boolean }> {
    if (source.link) return { visit: await this.byLink(source.link), viaLink: true };
    if (!user) throw tipNotFound('Visit');
    let ref: { bookingId?: string | null; queueEntryId?: string | null } = source;
    if (source.invoiceId) {
      const inv = await this.prisma.invoice.findUnique({ where: { id: source.invoiceId }, select: { customerId: true, bookingId: true, queueEntryId: true } });
      if (!inv || inv.customerId !== user.id) throw tipNotFound('Visit');
      ref = inv;
    }
    const visit = await this.ensure(ref);
    if (!visit || visit.customerId !== user.id) throw tipNotFound('Visit');
    return { visit, viaLink: false };
  }

  async byLink(token: string): Promise<TipVisitFull> {
    const invalid = () => tipError(TipErrorCode.LINK_INVALID, 'This tipping link is not valid.', 404);
    if (!/^[A-Za-z0-9_-]{22}$/.test(token)) throw invalid();
    const link = await this.prisma.tipLink.findUnique({ where: { token }, include: { visit: true } });
    if (!link || link.revokedAt) throw invalid();
    if (link.expiresAt <= new Date()) throw tipError(TipErrorCode.LINK_EXPIRED, 'This tipping link has expired.', 410);
    const visit = await this.ensure(link.visit);
    if (!visit) throw invalid();
    await this.prisma.tipLink.update({ where: { id: link.id }, data: { openCount: { increment: 1 }, lastOpenedAt: new Date() } });
    return visit;
  }

  /** True while this visit may still be tipped. */
  inWindow(visit: { completedAt: Date }, tipWindowDays: number): boolean {
    return visit.completedAt.getTime() + tipWindowDays * DAY > Date.now();
  }

  // ---------------------------------------------------------------- links

  /** The invoice's tipping address; null when this visit cannot be tipped. One link per visit is kept. */
  async linkFor(ref: { bookingId?: string | null; queueEntryId?: string | null }): Promise<{ url: string; names: string[] } | null> {
    const visit = await this.ensure(ref);
    if (!visit) return null;
    const { active, config, setting } = await this.settings.salon(visit.salonId);
    if (!active || !setting?.invoiceQrEnabled || !this.inWindow(visit, config.tipWindowDays)) return null;
    const staffIds = [...new Set(visit.credits.flatMap((c) => c.staffId ?? []))];
    const ready = staffIds.length ? await this.prisma.salonStaff.findMany({ where: { id: { in: staffIds }, ...payableStaff }, select: { id: true } }) : [];
    if (!ready.length) return null;
    const names = [...new Set(visit.credits.filter((c) => ready.some((r) => r.id === c.staffId)).map((c) => c.staffName ?? ''))].filter(Boolean);
    const link = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tip_visits WHERE id = ${visit.id} FOR UPDATE`;
      const last = await tx.tipLink.findFirst({ where: { visitId: visit.id }, orderBy: { createdAt: 'desc' } });
      // A revoked link is not replaced behind the shop's back: newLink() does that on request.
      if (last) return last.revokedAt ? null : last;
      return this.createLink(tx, visit, config.tipWindowDays);
    });
    return link && link.expiresAt > new Date() ? { url: tipLinkUrl(link.token), names } : null;
  }

  private createLink(tx: Tx, visit: { id: string; completedAt: Date }, days: number) {
    return tx.tipLink.create({ data: { token: newLinkToken(), visitId: visit.id, expiresAt: new Date(visit.completedAt.getTime() + days * DAY) } });
  }

  async revokeLink(actorId: string, salonId: string, ref: { bookingId?: string; queueEntryId?: string }, replace: boolean): Promise<{ url: string | null }> {
    const visit = await this.ensure(ref);
    if (!visit || visit.salonId !== salonId) throw tipNotFound('Visit');
    const config = await this.settings.config();
    const url = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tip_visits WHERE id = ${visit.id} FOR UPDATE`;
      await tx.tipLink.updateMany({ where: { visitId: visit.id, revokedAt: null }, data: { revokedAt: new Date(), revokedById: actorId } });
      const next = replace ? await this.createLink(tx, visit, config.tipWindowDays) : null;
      await this.audit.log(tx, { actorUserId: actorId, action: replace ? 'TIP_LINK_REPLACED' : 'TIP_LINK_REVOKED', salonId, entityId: visit.id });
      return next ? tipLinkUrl(next.token) : null;
    });
    return { url };
  }

  // ---------------------------------------------------------------- the shop names the performer

  async shopVisit(actor: AuthenticatedUser, salonId: string, ref: { bookingId?: string; queueEntryId?: string }) {
    await this.salonAccess.assertAccessOrAdminAccess(actor.id, salonId);
    const visit = await this.ensure(ref);
    if (!visit || visit.salonId !== salonId) throw tipNotFound('Visit');
    return {
      completedAt: visit.completedAt.toISOString(),
      canCorrect: visit.completedAt.getTime() + CORRECTION_HOURS * 3_600_000 > Date.now(),
      lines: visit.credits.map((c) => ({ id: c.id, serviceName: c.serviceName, staffId: c.staffId, staffName: c.staffName, source: c.source })),
    };
  }

  async setPerformer(actor: AuthenticatedUser, salonId: string, creditId: string, input: TipVisitStaffInput): Promise<void> {
    await this.salonAccess.assertOwnerOrAdminAccess(actor.id, salonId);
    const staff = await this.prisma.salonStaff.findFirst({ where: { id: input.staffId, salonId }, select: { id: true, displayName: true, userId: true } });
    if (!staff) throw tipNotFound('Staff member');
    const changed = await this.prisma.$transaction(async (tx) => {
      const first = await tx.tipVisitCredit.findUnique({ where: { id: creditId }, select: { visitId: true } });
      if (!first) throw tipNotFound('Service');
      await tx.$queryRaw`SELECT id FROM tip_visits WHERE id = ${first.visitId} FOR UPDATE`;
      const credit = await tx.tipVisitCredit.findUniqueOrThrow({ where: { id: creditId }, include: { visit: true, staff: { select: { id: true, userId: true } } } });
      if (credit.visit.salonId !== salonId || credit.supersededAt) throw tipNotFound('Service');
      if (credit.staffId === staff.id) return null;
      if (credit.staffId) {
        // Changing a recorded person is the way money could be redirected, so it is narrow.
        if (credit.visit.completedAt.getTime() + CORRECTION_HOURS * 3_600_000 < Date.now()) throw tipConflict('This can be corrected only within 48 hours of the visit.');
        if (!input.reason) throw tipError(TipErrorCode.INVALID, 'Write why this is changed.');
        if (staff.userId === actor.id) throw tipForbidden('You cannot put yourself in place of another staff member.');
      } else if (staff.userId === actor.id && (await this.bookedWithSomeoneElse(tx, credit.visit, staff.id))) {
        throw tipForbidden('This visit was booked with another staff member. Ask FastQue support to record it.');
      }
      const paid = await tx.tipOrder.count({ where: { visitId: credit.visitId, status: { notIn: ['FAILED', 'CANCELLED', 'EXPIRED'] } } });
      if (paid) throw tipConflict('This visit has already been tipped, so it cannot be changed.');
      await tx.tipVisitCredit.update({ where: { id: credit.id }, data: { supersededAt: new Date() } });
      await tx.tipVisitCredit.create({
        data: {
          visitId: credit.visitId,
          lineNo: credit.lineNo,
          serviceId: credit.serviceId,
          serviceName: credit.serviceName,
          pricePaise: credit.pricePaise,
          staffId: staff.id,
          staffName: staff.displayName.slice(0, 120),
          source: 'SHOP',
          setById: actor.id,
          reason: input.reason ?? null,
        },
      });
      await this.audit.log(tx, { actorUserId: actor.id, action: 'PERFORMER_SET', salonId, staffId: staff.id, entityId: credit.visitId, metadata: { service: credit.serviceName, previousStaffId: credit.staffId, reason: input.reason ?? null } });
      return { credit, previousUserId: credit.staff?.userId ?? null };
    });
    if (changed) await this.notify.performerChanged(changed.credit as TipVisitCredit, salonId, staff.userId, changed.previousUserId, input.staffId);
  }

  private async bookedWithSomeoneElse(tx: Tx, visit: { bookingId: string | null; queueEntryId: string | null }, staffId: string): Promise<boolean> {
    const b = visit.bookingId ? await tx.booking.findUnique({ where: { id: visit.bookingId }, select: { preferredStaffId: true } }) : null;
    const q = visit.queueEntryId ? await tx.queueEntry.findUnique({ where: { id: visit.queueEntryId }, select: { preferredStaffId: true, assignedStaffId: true } }) : null;
    return [b?.preferredStaffId, q?.preferredStaffId, q?.assignedStaffId].some((x) => !!x && x !== staffId);
  }

  /** The visit's current bill, if any. */
  invoiceOf(visit: { bookingId: string | null; queueEntryId: string | null }) {
    const or = [...(visit.bookingId ? [{ bookingId: visit.bookingId }] : []), ...(visit.queueEntryId ? [{ queueEntryId: visit.queueEntryId }] : [])];
    return this.prisma.invoice.findFirst({ where: { OR: or, status: InvoiceStatus.ISSUED }, orderBy: { issuedAt: 'desc' }, select: { id: true, number: true, customerId: true } });
  }
}

/** Staff who can be paid at all: switched on, with a verified account and a working FastQue login. */
export const payableStaff = {
  tipProfile: { is: { enabled: true } },
  tipDestinations: { some: { status: 'VERIFIED' } },
  user: { is: { status: 'ACTIVE', deletedAt: null } },
} satisfies Prisma.SalonStaffWhereInput;

interface SourceVisit {
  salonId: string;
  bookingId: string | null;
  queueEntryId: string | null;
  customerId: string | null;
  completedAt: Date;
  performer: { id: string; name: string } | null;
  lines: Array<{ serviceId: string; name: string; pricePaise: number }>;
}

const queueInclude = {
  service: { select: { id: true, name: true, price: true } },
  addOns: { orderBy: { createdAt: 'asc' as const }, select: { serviceId: true, name: true, price: true } },
  serviceSessions: {
    where: { status: ServiceSessionStatus.COMPLETED },
    orderBy: { endedAt: 'desc' as const },
    take: 1,
    include: { staff: { select: { id: true, displayName: true } }, service: { select: { id: true, name: true, price: true } } },
  },
};
const paise = (d: Prisma.Decimal) => decimalStringToPaise(d.toString());
