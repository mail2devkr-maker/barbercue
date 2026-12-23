import { Prisma } from '@prisma/client';
import { type VisitOfferDto } from '@barbercue/shared';

// Live Queue visits and bookings use the same shop offers and the same limits. A booking's use is an
// OfferRedemption row; a Live Queue visit has no booking, so its use is ServiceSession.offerId.
// Every "how often was this offer used" question goes through here, so both are always counted.

type Db = Pick<
  Prisma.TransactionClient,
  'offer' | 'offerRedemption' | 'serviceSession'
>;

export interface OfferUser {
  customerId?: string | null;
  /** Live Queue visits often have only the number typed when joining. */
  phone?: string | null;
}

/** Uses per offer: online bookings + Live Queue visits. Offers never used are absent. */
export async function offerUses(
  db: Db,
  offerIds: string[],
): Promise<Map<string, number>> {
  const uses = new Map<string, number>();
  if (offerIds.length === 0) return uses;
  const [bookings, visits] = await Promise.all([
    db.offerRedemption.groupBy({
      by: ['offerId'],
      where: { offerId: { in: offerIds } },
      _count: { _all: true },
    }),
    db.serviceSession.groupBy({
      by: ['offerId'],
      where: { offerId: { in: offerIds } },
      _count: { _all: true },
    }),
  ]);
  for (const row of [...bookings, ...visits]) {
    if (row.offerId)
      uses.set(row.offerId, (uses.get(row.offerId) ?? 0) + row._count._all);
  }
  return uses;
}

/** How often one person used an offer, by account or by the phone number they gave. */
export async function offerUsesBy(
  db: Db,
  offerId: string,
  who: OfferUser,
): Promise<number> {
  const digits = who.phone?.replace(/\D/g, '').slice(-10);
  const phone = digits && digits.length === 10 ? digits : null;
  if (!who.customerId && !phone) return 0;
  const [bookings, visits] = await Promise.all([
    db.offerRedemption.count({
      where: {
        offerId,
        OR: [
          ...(who.customerId ? [{ customerId: who.customerId }] : []),
          ...(phone ? [{ customer: { phone: { endsWith: phone } } }] : []),
        ],
      },
    }),
    db.serviceSession.count({
      where: {
        offerId,
        queueEntry: {
          OR: [
            ...(who.customerId ? [{ customerId: who.customerId }] : []),
            ...(phone ? [{ contactPhone: { endsWith: phone } }] : []),
          ],
        },
      },
    }),
  ]);
  return bookings + visits;
}

/** Drops offers whose total use limit is reached. */
export async function withUsesLeft<
  T extends { id: string; maxRedemptions: number | null },
>(db: Db, offers: T[]): Promise<T[]> {
  const limited = offers.filter((offer) => offer.maxRedemptions !== null);
  if (limited.length === 0) return offers;
  const uses = await offerUses(
    db,
    limited.map((offer) => offer.id),
  );
  return offers.filter(
    (offer) =>
      offer.maxRedemptions === null ||
      (uses.get(offer.id) ?? 0) < offer.maxRedemptions,
  );
}

type OfferWithServices = Prisma.OfferGetPayload<{
  include: { services: { select: { serviceId: true } } };
}>;

/** A shop's published offers that were valid at `at` and still have uses left. */
export async function currentOffers(
  db: Db,
  salonId: string,
  at: Date,
): Promise<OfferWithServices[]> {
  const rows = await db.offer.findMany({
    where: {
      salonId,
      status: 'ACTIVE',
      validFrom: { lte: at },
      validTo: { gt: at },
    },
    include: { services: { select: { serviceId: true } } },
    orderBy: [{ validTo: 'asc' }, { id: 'asc' }],
  });
  return withUsesLeft(db, rows);
}

/** The offers anyone can use, as sent to the website and app for pricing a whole visit. */
export function toVisitOffers(offers: OfferWithServices[]): VisitOfferDto[] {
  const num = (value: Prisma.Decimal | null) =>
    value === null ? null : Number(value);
  return offers
    .filter((offer) => offer.audience === 'ALL')
    .map((offer) => ({
      id: offer.id,
      title: offer.title,
      discountType: offer.discountType,
      discountValue: Number(offer.discountValue),
      serviceIds: offer.services.map((s) => s.serviceId),
      minimumBookingAmount: num(offer.minimumBookingAmount),
      maximumDiscountAmount: num(offer.maximumDiscountAmount),
      perCustomerLimit: offer.perCustomerLimit,
      applicableDays: offer.applicableDays,
      dailyStartTime: offer.dailyStartTime,
      dailyEndTime: offer.dailyEndTime,
    }));
}
