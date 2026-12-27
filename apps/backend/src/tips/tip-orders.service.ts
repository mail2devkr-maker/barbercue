import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma, type TipChannel, type TipDestination } from '@prisma/client';
import {
  TIP_OPEN_STATUSES,
  TipErrorCode,
  splitTip,
  type AuthenticatedUser,
  type PayVerifyCheckoutInput,
  type TipCreateOrderInput,
  type TipMethod,
  type TipOrderCreatedDto,
  type TipOrderDto,
  type TipPersonDto,
  type TipReportDirectInput,
  type TipVisitDto,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PayIntentsService } from '../pay/pay-intents.service';
import { cancelTipOrder, invoiceBalancePaise } from './tip-ledger';
import { renderTipReceipt } from './tip-statement-pdf';
import { TipAuditService } from './tip-audit.service';
import { TipDestinationsService } from './tip-destinations.service';
import { TipNotifyService } from './tip-notify.service';
import { TipSettingsService, type TipConfig } from './tip-settings.service';
import { TipVisitsService, payableStaff, type TipSource, type TipVisitFull } from './tip-visits.service';
import { guestOrderKey, isGuestOrderKey, isHandoffKey, tipHandoffUrl, newTipReference, tipConflict, tipError, tipNotFound, trackedTipsPossible } from './tips-config';

/** A second tip to the same person this soon needs a clear yes. */
const DUPLICATE_MINUTES = 10;
const PAID = ['CONFIRMED', 'PARTIALLY_REFUNDED'] as const;

const orderInclude = {
  allocations: { orderBy: [{ staffName: 'asc' }, { id: 'asc' }], include: { staff: { select: { photoUrl: true, tipProfile: { select: { showPhoto: true } } } } } },
  visit: { select: { bookingId: true, queueEntryId: true, salon: { select: { name: true } } } },
} satisfies Prisma.TipOrderInclude;
type OrderFull = Prisma.TipOrderGetPayload<{ include: typeof orderInclude }>;
type Person = TipPersonDto & { destination: TipDestination | null };

/** A guest acts only on the one order they made. */
export const guestActor = (orderId: string): AuthenticatedUser => ({ id: `guest:${orderId}`, roles: [] }) as unknown as AuthenticatedUser;
const payerOf = (o: { id: string; customerId: string | null }): AuthenticatedUser => (o.customerId ? ({ id: o.customerId, roles: [] } as unknown as AuthenticatedUser) : guestActor(o.id));

/**
 * The one way to tip, whichever screen it starts from. The server works out who can be tipped, the
 * amounts and the receiving accounts; the client only says whom and how much.
 */
@Injectable()
export class TipOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly visits: TipVisitsService,
    private readonly settings: TipSettingsService,
    private readonly destinations: TipDestinationsService,
    private readonly intents: PayIntentsService,
    private readonly audit: TipAuditService,
    private readonly notify: TipNotifyService,
  ) {}

  // ---------------------------------------------------------------- what can be tipped

  private async people(visit: TipVisitFull, config: TipConfig, user: AuthenticatedUser | null): Promise<Person[]> {
    const ids = [...new Set(visit.credits.flatMap((c) => c.staffId ?? []))];
    if (!ids.length) return [];
    const [staff, dests, tipped] = await Promise.all([
      this.prisma.salonStaff.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, photoUrl: true, tipProfile: true } }),
      this.destinations.verifiedOf(ids),
      this.prisma.tipAllocation.findMany({ where: { order: { visitId: visit.id }, paymentStatus: { in: [...PAID] } }, select: { staffId: true, amountPaise: true, refundedPaise: true, adjustedPaise: true } }),
    ]);
    const payable = new Set((await this.prisma.salonStaff.findMany({ where: { id: { in: ids }, ...payableStaff }, select: { id: true } })).map((s) => s.id));
    return ids.map((id) => {
      const lines = visit.credits.filter((c) => c.staffId === id);
      const s = staff.find((x) => x.id === id);
      const destination = dests.find((d) => d.staffId === id) ?? null;
      const ok = payable.has(id) && !!destination && s?.userId !== user?.id;
      const methods: TipMethod[] = !ok
        ? []
        : [...(config.providerEnabled && trackedTipsPossible() && destination.providerAccountId ? (['PROVIDER'] as const) : []), ...(config.directUpiEnabled ? (['DIRECT_UPI'] as const) : [])];
      return {
        staffId: id,
        // The name as it was at the visit; the photo only if the person shows it.
        name: lines[0].staffName ?? '',
        photoUrl: s?.tipProfile?.showPhoto ? s.photoUrl : null,
        services: lines.map((l) => l.serviceName),
        servicePaise: lines.reduce((t, l) => t + l.pricePaise, 0),
        canReceive: methods.length > 0,
        methods,
        alreadyTippedPaise: tipped.filter((t) => t.staffId === id).reduce((t, a) => t + a.amountPaise - a.refundedPaise + a.adjustedPaise, 0),
        destination,
      };
    });
  }

  /** Why nobody can be tipped here right now, in words a customer understands. */
  private async closedReason(visit: TipVisitFull, active: boolean, config: TipConfig): Promise<string | null> {
    if (!active || visit.salon.status !== 'ACTIVE') return 'This salon does not take digital tips.';
    if (!this.visits.inWindow(visit, config.tipWindowDays)) return 'This visit was too long ago to tip online.';
    // A bill that was voided and not written again means the visit is being corrected.
    const where = visit.bookingId ? { bookingId: visit.bookingId } : { queueEntryId: visit.queueEntryId };
    const invoices = await this.prisma.invoice.findMany({ where, select: { status: true } });
    if (invoices.length && invoices.every((i) => i.status === 'VOID')) return 'The bill for this visit is being corrected.';
    return null;
  }

  async view(source: TipSource, user: AuthenticatedUser | null): Promise<TipVisitDto> {
    const { visit } = await this.visits.resolve(source, user);
    const { config, setting, active } = await this.settings.salon(visit.salonId);
    const [reason, people, invoice] = await Promise.all([this.closedReason(visit, active, config), this.people(visit, config, user), this.visits.invoiceOf(visit)]);
    // Without an account nobody sees what others paid or wrote, only that a tip was already given.
    const history = user ? await this.prisma.tipOrder.findMany({ where: { visitId: visit.id, customerId: user.id, status: { notIn: ['CREATED', 'CANCELLED', 'EXPIRED'] } }, include: orderInclude, orderBy: { createdAt: 'desc' }, take: 20 }) : [];
    const bill = reason || !people.some((p) => p.canReceive) ? null : await this.openBill(visit, invoice, config, user);
    return {
      salonId: visit.salonId,
      salonName: visit.salon.name,
      completedAt: visit.completedAt.toISOString(),
      invoiceNumber: invoice?.number ?? null,
      people: people.map(({ destination: _d, ...p }) => (reason ? { ...p, canReceive: false, methods: [] } : p)),
      suggestedPaise: this.settings.suggested(config, setting),
      minPaise: config.minPaise,
      maxPaise: config.maxPaise,
      bill: bill && { duePaise: bill.duePaise },
      unassignedServices: visit.credits.filter((c) => !c.staffId).map((c) => c.serviceName),
      unavailableReason: reason,
      signedIn: !!user,
      testMode: this.intents.gateway.testMode,
      history: history.map((o) => this.toDto(o, invoice?.number ?? null)),
    };
  }

  /** The visit's unpaid bill, when it may be paid together with the tip. */
  private async openBill(visit: TipVisitFull, invoice: { id: string } | null, config: TipConfig, user: AuthenticatedUser | null) {
    if (!invoice || !config.combinedCheckoutEnabled || !config.providerEnabled || !trackedTipsPossible()) return null;
    const [balance, account, policy] = await Promise.all([
      invoiceBalancePaise(this.prisma, invoice.id),
      this.prisma.payLinkedAccount.findFirst({ where: { payeeType: 'SALON', payeeId: visit.salonId, provider: this.intents.gateway.name, status: 'ACTIVE' }, select: { id: true } }),
      this.prisma.salonPaymentPolicy.findUnique({ where: { salonId: visit.salonId }, select: { gatewayEnabled: true } }),
    ]);
    // The salon must be able to receive its part directly, and only the bill's own customer pays it.
    if (!balance || balance.duePaise < 100 || !account || !policy?.gatewayEnabled || (balance.customerId ?? null) !== (user?.id ?? null)) return null;
    return { invoiceId: invoice.id, duePaise: balance.duePaise };
  }

  /** For lists of past visits: which ones show "Tip your stylist". */
  async eligible(user: AuthenticatedUser, refs: { bookingIds: string[]; queueEntryIds: string[] }) {
    const out: Array<{ bookingId: string | null; queueEntryId: string | null; canTip: boolean; tippedPaise: number; names: string[] }> = [];
    const config = await this.settings.config();
    if (!config.enabled) return out;
    const [bookings, entries] = await Promise.all([
      this.prisma.booking.findMany({ where: { id: { in: refs.bookingIds }, customerId: user.id, status: 'COMPLETED' }, select: { id: true, salonId: true } }),
      this.prisma.queueEntry.findMany({ where: { id: { in: refs.queueEntryIds }, customerId: user.id, status: 'COMPLETED' }, select: { id: true, salonId: true } }),
    ]);
    const salons = new Set(
      (await this.prisma.tipSalonSetting.findMany({ where: { salonId: { in: [...bookings, ...entries].map((x) => x.salonId) }, allowed: true, enabled: true }, select: { salonId: true } })).map((s) => s.salonId),
    );
    const wanted = [...bookings.map((b) => ({ ...b, ref: { bookingId: b.id } })), ...entries.map((q) => ({ ...q, ref: { queueEntryId: q.id } }))].filter((x) => salons.has(x.salonId));
    for (const w of wanted) {
      const visit = await this.visits.ensure(w.ref);
      if (!visit || !this.visits.inWindow(visit, config.tipWindowDays)) continue;
      const people = await this.people(visit, config, user);
      const ready = people.filter((p) => p.canReceive);
      const tippedPaise = people.reduce((t, p) => t + p.alreadyTippedPaise, 0);
      if (ready.length || tippedPaise) out.push({ bookingId: visit.bookingId, queueEntryId: visit.queueEntryId, canTip: ready.length > 0, tippedPaise, names: (ready.length ? ready : people).map((p) => p.name) });
    }
    return out;
  }

  // ---------------------------------------------------------------- create

  async create(source: TipSource, channel: TipChannel, input: TipCreateOrderInput, user: AuthenticatedUser | null, idempotencyKey: string | undefined): Promise<TipOrderCreatedDto> {
    if (!idempotencyKey || !/^[A-Za-z0-9_-]{8,100}$/.test(idempotencyKey))
      throw tipError(TipErrorCode.IDEMPOTENCY_KEY_REQUIRED, 'An Idempotency-Key header (8-100 letters, digits, - or _) is required.');
    const { visit } = await this.visits.resolve(source, user);
    const key = `${user?.id ?? `visit:${visit.id}`}:${idempotencyKey}`;
    const replay = await this.prisma.tipOrder.findUnique({ where: { idempotencyKey: key }, include: orderInclude });
    if (replay) return this.replay(replay, visit, input, user);

    const { config, active } = await this.settings.salon(visit.salonId);
    const reason = await this.closedReason(visit, active, config);
    if (reason) throw tipConflict(reason, TipErrorCode.NOT_ELIGIBLE);
    const people = await this.people(visit, config, user);
    const parts = this.allocate(input, people);
    for (const p of parts) {
      const person = people.find((x) => x.staffId === p.staffId);
      if (!person) throw tipConflict('This person did not serve you on this visit.', TipErrorCode.NOT_ELIGIBLE);
      if (!person.methods.includes(input.method)) throw tipConflict(`${person.name} cannot receive this kind of tip yet.`, TipErrorCode.STAFF_NOT_READY, { staffId: p.staffId });
      if (p.amountPaise < config.minPaise || p.amountPaise > config.maxPaise)
        throw tipError(TipErrorCode.INVALID, 'The amount for each person is outside the allowed range.', 400, { minPaise: config.minPaise, maxPaise: config.maxPaise });
    }
    if (input.method === 'DIRECT_UPI' && parts.length !== 1) throw tipError(TipErrorCode.INVALID, 'A direct UPI tip goes to one person at a time.');
    let bill: { invoiceId: string; duePaise: number } | null = null;
    if (input.includeBill) {
      bill = input.method === 'PROVIDER' ? await this.openBill(visit, await this.visits.invoiceOf(visit), config, user) : null;
      if (!bill) throw tipConflict('This bill cannot be paid together with the tip.', TipErrorCode.NOT_ELIGIBLE);
    }

    const order = await this.prisma
      .$transaction(async (tx) => {
        // One at a time per visit, so two quick taps cannot both miss each other.
        await tx.$queryRaw`SELECT id FROM tip_visits WHERE id = ${visit.id} FOR UPDATE`;
        if (!input.additional) {
          const since = new Date(Date.now() - DUPLICATE_MINUTES * 60_000);
          const recent = await tx.tipAllocation.findFirst({
            where: { staffId: { in: parts.map((p) => p.staffId) }, order: { visitId: visit.id, OR: [{ confirmedAt: { gt: since } }, { reportedAt: { gt: since } }] } },
            select: { staffName: true },
          });
          if (recent) throw tipConflict(`You tipped ${recent.staffName} a moment ago. Do you want to send another tip?`, TipErrorCode.DUPLICATE);
        }
        return tx.tipOrder.create({
          data: {
            reference: newTipReference(),
            visitId: visit.id,
            salonId: visit.salonId,
            customerId: user?.id ?? null,
            channel,
            method: input.method,
            splitMode: input.splitMode,
            totalPaise: parts.reduce((t, p) => t + p.amountPaise, 0),
            billPaise: bill?.duePaise ?? 0,
            billInvoiceId: bill?.invoiceId ?? null,
            message: input.message || null,
            anonymous: input.anonymous,
            displayName: input.anonymous ? null : input.displayName || null,
            idempotencyKey: key,
            allocations: {
              create: parts.map((p) => {
                const person = people.find((x) => x.staffId === p.staffId)!;
                return { salonId: visit.salonId, staffId: p.staffId, destinationId: person.destination!.id, staffName: person.name, services: person.services, amountPaise: p.amountPaise };
              }),
            },
          },
          include: orderInclude,
        });
      })
      .catch(async (e) => {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          const winner = await this.prisma.tipOrder.findUnique({ where: { idempotencyKey: key }, include: orderInclude });
          if (winner) return winner;
        }
        throw e;
      });
    return this.start(order, user);
  }

  /** The server's split; the client never sends the parts of a shared tip. */
  private allocate(input: TipCreateOrderInput, people: Person[]): Array<{ staffId: string; amountPaise: number }> {
    if (input.splitMode === 'INDIVIDUAL') return input.allocations!;
    const chosen = input.staffIds!.map((id) => people.find((p) => p.staffId === id) ?? { staffId: id, servicePaise: 0 });
    return splitTip(input.totalPaise!, chosen, input.splitMode);
  }

  private replay(order: OrderFull, visit: TipVisitFull, input: TipCreateOrderInput, user: AuthenticatedUser | null) {
    const total = input.splitMode === 'INDIVIDUAL' ? input.allocations!.reduce((t, a) => t + a.amountPaise, 0) : input.totalPaise;
    if (order.visitId !== visit.id || order.totalPaise !== total || order.method !== input.method) throw tipConflict('This Idempotency-Key was already used for a different tip.');
    return this.start(order, user);
  }

  /** Opens (or resumes) the payment of an order that is not paid yet. */
  private async start(order: OrderFull, user: AuthenticatedUser | null): Promise<TipOrderCreatedDto> {
    const accessKey = order.customerId ? null : guestOrderKey(order.id);
    const payable = [...TIP_OPEN_STATUSES, 'FAILED', 'EXPIRED'].includes(order.status);
    if (!payable) return { order: await this.dto(order.id), accessKey, checkout: null };
    if (order.method === 'DIRECT_UPI') {
      await this.setInitiated(order.id, null);
      return { order: await this.dto(order.id, true), accessKey, checkout: null };
    }
    const checkout = await this.intents.createIntent(user ?? payerOf(order), { purpose: 'STAFF_TIP', referenceId: order.id, kind: 'FULL' }, `tip-${randomUUID()}`);
    await this.setInitiated(order.id, checkout.intentId);
    return { order: await this.dto(order.id), accessKey, checkout };
  }

  private async setInitiated(orderId: string, payIntentId: string | null) {
    const from = ['CREATED', 'FAILED', 'EXPIRED'] as const;
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tip_orders WHERE id = ${orderId} FOR UPDATE`;
      // Not when an earlier attempt was paid meanwhile: that payment is the order's payment.
      if (payIntentId) await tx.tipOrder.updateMany({ where: { id: orderId, confirmedAt: null }, data: { payIntentId } });
      const n = await tx.tipOrder.updateMany({ where: { id: orderId, status: { in: [...from] } }, data: { status: 'INITIATED', failureReason: null } });
      if (n.count) await tx.tipAllocation.updateMany({ where: { orderId, paymentStatus: { in: [...from] } }, data: { paymentStatus: 'INITIATED' } });
    });
  }

  // ---------------------------------------------------------------- one order

  /** The signed-in customer's own order, the guest's with its key, or the app customer's on the web page with a short-lived one. */
  private async own(orderId: string, user: AuthenticatedUser | null, accessKey: string | undefined): Promise<OrderFull> {
    const o = await this.prisma.tipOrder.findUnique({ where: { id: orderId }, include: orderInclude });
    const mine = o && (user ? o.customerId === user.id : o.customerId ? isHandoffKey(o.id, o.customerId, accessKey) : isGuestOrderKey(o.id, accessKey));
    if (!mine) throw tipNotFound();
    return o;
  }

  async get(orderId: string, user: AuthenticatedUser | null, accessKey?: string): Promise<TipOrderDto> {
    await this.own(orderId, user, accessKey);
    return this.dto(orderId);
  }

  /** The phone app takes no payments itself: it opens this order on the web page, paid as the same customer. */
  async webPay(orderId: string, user: AuthenticatedUser): Promise<{ url: string }> {
    const o = await this.own(orderId, user, undefined);
    if (o.confirmedAt || o.method !== 'PROVIDER') throw tipConflict('This tip has no payment to open.');
    return { url: tipHandoffUrl(o.id, user.id) };
  }

  /** Try a failed or unfinished payment again. Everything that made it allowed is checked again. */
  async retry(orderId: string, user: AuthenticatedUser | null, accessKey?: string): Promise<TipOrderCreatedDto> {
    const o = await this.own(orderId, user, accessKey);
    const visit = await this.visits.ensure(o.visit);
    if (!visit) throw tipConflict('This visit can no longer be tipped.', TipErrorCode.NOT_ELIGIBLE);
    const { config, active } = await this.settings.salon(o.salonId);
    const reason = await this.closedReason(visit, active, config);
    if (reason) throw tipConflict(reason, TipErrorCode.NOT_ELIGIBLE);
    const people = await this.people(visit, config, user ?? payerOf(o));
    for (const a of o.allocations) {
      const p = people.find((x) => x.staffId === a.staffId);
      if (!p?.methods.includes(o.method)) throw tipConflict(`${a.staffName} cannot receive this tip right now.`, TipErrorCode.STAFF_NOT_READY);
      // The account may have been replaced since; use the one verified now, still the same person's.
      if (p.destination!.id !== a.destinationId) await this.prisma.tipAllocation.updateMany({ where: { id: a.id, confirmedAt: null }, data: { destinationId: p.destination!.id } });
    }
    return this.start(o, user);
  }

  async verify(orderId: string, input: PayVerifyCheckoutInput, user: AuthenticatedUser | null, accessKey?: string): Promise<TipOrderDto> {
    const o = await this.own(orderId, user, accessKey);
    if (!o.payIntentId) throw tipConflict('This tip has no payment to check.');
    await this.intents.verifyCheckout(user ?? payerOf(o), o.payIntentId, input);
    return this.dto(orderId);
  }

  async cancel(orderId: string, user: AuthenticatedUser | null, accessKey?: string): Promise<TipOrderDto> {
    const o = await this.own(orderId, user, accessKey);
    await this.prisma.$transaction((tx) => cancelTipOrder(tx, o.id));
    // A payment that finishes anyway is still a payment: it then confirms the tip.
    if (o.payIntentId) await this.intents.expireIntent(o.payIntentId, 'Cancelled by the customer.');
    return this.dto(orderId);
  }

  /** "I have paid" for a direct UPI tip: noted, never treated as proof. */
  async reportDirect(orderId: string, input: TipReportDirectInput, user: AuthenticatedUser | null, accessKey?: string): Promise<TipOrderDto> {
    const o = await this.own(orderId, user, accessKey);
    if (o.method !== 'DIRECT_UPI') throw tipConflict('FastQue checks this payment by itself.');
    if (o.status !== 'UNVERIFIED') {
      const from = [...TIP_OPEN_STATUSES, 'EXPIRED' as const];
      const done = await this.prisma.$transaction(async (tx) => {
        const n = await tx.tipOrder.updateMany({ where: { id: o.id, status: { in: from } }, data: { status: 'UNVERIFIED', reportedAt: new Date(), reportedUtr: input.utr ?? null } });
        if (n.count) await tx.tipAllocation.updateMany({ where: { orderId: o.id }, data: { paymentStatus: 'UNVERIFIED' } });
        return n.count === 1;
      });
      if (!done) throw tipConflict('This tip is already closed.');
      await this.notify.reported(o.id);
    }
    return this.dto(orderId);
  }

  // ---------------------------------------------------------------- history

  async mine(user: AuthenticatedUser, cursor?: string, limit = 20) {
    const where: Prisma.TipOrderWhereInput = { customerId: user.id, status: { notIn: ['CREATED', 'CANCELLED', 'EXPIRED'] } };
    const [rows, total] = await Promise.all([
      this.prisma.tipOrder.findMany({ where, include: orderInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) }),
      this.prisma.tipAllocation.aggregate({ where: { order: { customerId: user.id }, paymentStatus: { in: [...PAID] } }, _sum: { amountPaise: true, refundedPaise: true } }),
    ]);
    const page = rows.slice(0, limit);
    const numbers = await this.invoiceNumbers(page);
    return {
      totalPaise: (total._sum.amountPaise ?? 0) - (total._sum.refundedPaise ?? 0),
      items: page.map((o) => this.toDto(o, numbers(o))),
      nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    };
  }

  async receipt(orderId: string, user: AuthenticatedUser): Promise<{ pdf: Buffer; reference: string }> {
    const o = await this.get(orderId, user);
    if (!o.confirmedAt) throw tipConflict('There is a receipt only for a paid tip.');
    return { pdf: renderTipReceipt(o), reference: o.reference };
  }

  async invoiceNumbers(orders: Array<{ visit: { bookingId: string | null; queueEntryId: string | null } }>) {
    const b = orders.flatMap((o) => o.visit.bookingId ?? []);
    const q = orders.flatMap((o) => o.visit.queueEntryId ?? []);
    const inv = b.length || q.length ? await this.prisma.invoice.findMany({ where: { status: 'ISSUED', OR: [{ bookingId: { in: b } }, { queueEntryId: { in: q } }] }, select: { number: true, bookingId: true, queueEntryId: true } }) : [];
    return (o: { visit: { bookingId: string | null; queueEntryId: string | null } }) =>
      inv.find((i) => (i.bookingId && i.bookingId === o.visit.bookingId) || (i.queueEntryId && i.queueEntryId === o.visit.queueEntryId))?.number ?? null;
  }

  private async dto(orderId: string, withUpi = false): Promise<TipOrderDto> {
    const o = await this.prisma.tipOrder.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
    const dto = this.toDto(o, (await this.invoiceNumbers([o]))(o));
    const open = o.method === 'DIRECT_UPI' && TIP_OPEN_STATUSES.includes(o.status);
    if (withUpi || open) {
      const a = o.allocations[0];
      const d = await this.prisma.tipDestination.findUnique({ where: { id: a.destinationId } });
      if (d?.status === 'VERIFIED') dto.upiUri = this.destinations.upiUri(d, a.amountPaise, o.reference);
    }
    return dto;
  }

  toDto(o: OrderFull, invoiceNumber: string | null): TipOrderDto {
    return {
      id: o.id,
      reference: o.reference,
      channel: o.channel,
      method: o.method,
      status: o.status,
      totalPaise: o.totalPaise,
      billPaise: o.billPaise,
      currency: o.currency,
      salonName: o.visit.salon.name,
      // A guest's screen needs no internal ids of the visit.
      bookingId: o.customerId ? o.visit.bookingId : null,
      queueEntryId: o.customerId ? o.visit.queueEntryId : null,
      invoiceNumber,
      message: o.message,
      anonymous: o.anonymous,
      allocations: o.allocations.map((a) => ({
        id: a.id,
        staffId: a.staffId,
        staffName: a.staffName,
        staffPhotoUrl: a.staff.tipProfile?.showPhoto ? a.staff.photoUrl : null,
        services: a.services,
        amountPaise: a.amountPaise,
        refundedPaise: a.refundedPaise,
        adjustedPaise: a.adjustedPaise,
        paymentStatus: a.paymentStatus,
        settlementStatus: a.settlementStatus,
      })),
      paymentReference: o.providerPaymentId,
      failureReason: o.failureReason,
      createdAt: o.createdAt.toISOString(),
      confirmedAt: o.confirmedAt?.toISOString() ?? null,
      upiUri: null,
    };
  }
}
