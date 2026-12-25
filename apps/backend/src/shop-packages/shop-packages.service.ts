import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, type ShopPackage } from '@prisma/client';
import {
  BookingErrorCode,
  PACKAGE_MAX_PER_SHOP,
  PACKAGE_UNDO_HOURS,
  SalonStatus,
  normalizeContactName,
  normalizeContactPhone,
  packageExpiry,
  packageFullPrice,
  packageRefund,
  type CreatePackageInput,
  type OwnerPackagesDto,
  type PackageItemDto,
  type SellPackageInput,
  type ShopPackageDto,
  type SoldPackageDto,
  type SoldPackagesPageDto,
  type SoldPackagesQuery,
  type UsePackageInput,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

type OfferItem = { serviceId: string; times: number };

const SOLD = {
  salon: { select: { name: true } },
  uses: { orderBy: [{ usedAt: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.SoldPackageInclude;
type SoldRow = Prisma.SoldPackageGetPayload<{ include: typeof SOLD }>;

const MY_PACKAGES = '/account/packages';

const refuse = (message: string, status = HttpStatus.CONFLICT) =>
  new AppException(BookingErrorCode.INVALID_FILTER, message, status);

export function soldPackageDto(row: SoldRow, now: Date): SoldPackageDto {
  const items = row.items as unknown as PackageItemDto[];
  const usedOf = (id: string) =>
    row.uses.filter((u) => u.serviceId === id).length;
  const list = items.map((i) => {
    const used = usedOf(i.serviceId);
    return { ...i, used, left: Math.max(0, i.times - used) };
  });
  const state = row.leftAt
    ? 'LEFT'
    : list.every((i) => i.left === 0)
      ? 'USED_UP'
      : row.expiresAt <= now
        ? 'EXPIRED'
        : 'ACTIVE';
  const byId = new Map(items.map((i) => [i.serviceId, i]));
  const undoFrom = now.getTime() - PACKAGE_UNDO_HOURS * 3_600_000;
  return {
    id: row.id,
    shopName: row.salon.name,
    packageName: row.packageName,
    paid: Number(row.paid),
    currency: row.currency,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    soldAt: row.soldAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    state,
    items: list,
    uses: row.uses.map((u) => ({
      id: u.id,
      name: byId.get(u.serviceId)?.name ?? '',
      usedAt: u.usedAt.toISOString(),
      canUndo: !row.leftAt && u.usedAt.getTime() > undoFrom,
    })),
    refundNow:
      state === 'ACTIVE'
        ? packageRefund(
            Number(row.paid),
            row.uses.map((u) => byId.get(u.serviceId)?.fullPrice ?? 0),
          )
        : null,
    refunded: row.refunded === null ? null : Number(row.refunded),
  };
}

/**
 * Shop packages. The shop sells them at its counter and takes the money itself; FastQue keeps the count and works out
 * the refund. The owner is never told whether a phone number has a FastQue account.
 */
@Injectable()
export class ShopPackagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly salonAccess: SalonAccessService,
    private readonly notifications: NotificationsService,
  ) {}

  async forOwner(userId: string, salonId: string): Promise<OwnerPackagesDto> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    const [salon, rows] = await Promise.all([
      this.prisma.salon.findUniqueOrThrow({
        where: { id: salonId },
        select: { currency: true },
      }),
      this.prisma.shopPackage.findMany({
        where: { salonId },
        orderBy: [{ active: 'desc' }, { createdAt: 'desc' }],
      }),
    ]);
    return {
      currency: salon.currency ?? 'INR',
      packages: await this.withServices(salonId, rows, false),
    };
  }

  /** What every visitor of the shop page may see: packages on offer whose services the shop still gives. */
  async forVisitors(salonId: string): Promise<OwnerPackagesDto> {
    const salon = await this.prisma.salon.findFirst({
      where: { id: salonId, status: SalonStatus.ACTIVE },
      select: { currency: true },
    });
    const rows = salon
      ? await this.prisma.shopPackage.findMany({
          where: { salonId, active: true },
          orderBy: { price: 'asc' },
        })
      : [];
    return {
      currency: salon?.currency ?? 'INR',
      packages: await this.withServices(salonId, rows, true),
    };
  }

  async create(
    userId: string,
    salonId: string,
    input: CreatePackageInput,
  ): Promise<ShopPackageDto> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    const items = await this.priced(this.prisma, salonId, input.items);
    if (input.price > packageFullPrice(items)) {
      throw refuse(
        'The package costs more than the same services one by one. Lower the price.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    if (
      (await this.prisma.shopPackage.count({
        where: { salonId, active: true },
      })) >= PACKAGE_MAX_PER_SHOP
    ) {
      throw refuse(
        `A shop can offer at most ${PACKAGE_MAX_PER_SHOP} packages. Stop one first.`,
      );
    }
    const row = await this.prisma.shopPackage.create({
      data: {
        salonId,
        name: input.name,
        price: input.price,
        items: input.items as unknown as Prisma.InputJsonValue,
      },
    });
    return this.offerDto(row, items);
  }

  /** Stopping a package only ends new sales; the ones already sold stay valid. */
  async setActive(
    userId: string,
    salonId: string,
    id: string,
    active: boolean,
  ): Promise<{ active: boolean }> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    const { count } = await this.prisma.shopPackage.updateMany({
      where: { id, salonId },
      data: { active },
    });
    if (count === 0)
      throw refuse('This package was not found.', HttpStatus.NOT_FOUND);
    return { active };
  }

  async sold(
    userId: string,
    salonId: string,
    query: SoldPackagesQuery,
  ): Promise<SoldPackagesPageDto> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    const where: Prisma.SoldPackageWhereInput = { salonId };
    if (query.q) {
      const digits = query.q.replace(/\D/g, '');
      where.OR = [
        { customerName: { contains: query.q, mode: 'insensitive' } },
        ...(digits ? [{ customerPhone: { contains: digits } }] : []),
      ];
    }
    const [total, rows] = await Promise.all([
      this.prisma.soldPackage.count({ where }),
      this.prisma.soldPackage.findMany({
        where,
        include: SOLD,
        orderBy: [{ soldAt: 'desc' }, { id: 'asc' }],
        skip: query.offset,
        take: query.limit,
      }),
    ]);
    const end = query.offset + rows.length;
    const now = new Date();
    return {
      items: rows.map((r) => soldPackageDto(r, now)),
      total,
      nextOffset: rows.length > 0 && end < total ? end : null,
    };
  }

  async sell(
    userId: string,
    salonId: string,
    input: SellPackageInput,
  ): Promise<SoldPackageDto> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    const phone = normalizeContactPhone(input.phone);
    if (!phone) {
      throw refuse(
        'Enter a valid phone number.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const key = {
      salonId_requestKey: { salonId, requestKey: input.requestKey },
    };
    const before = await this.prisma.soldPackage.findUnique({
      where: key,
      include: SOLD,
    });
    if (before) return soldPackageDto(before, new Date());

    const offer = await this.prisma.shopPackage.findFirst({
      where: { id: input.packageId, salonId, active: true },
      include: { salon: { select: { currency: true } } },
    });
    if (!offer)
      throw refuse('This package is no longer on offer.', HttpStatus.NOT_FOUND);
    if (Number(offer.price) !== input.price)
      throw refuse('The price changed. Open the package again.');
    const items = await this.priced(
      this.prisma,
      salonId,
      offer.items as unknown as OfferItem[],
    );
    const soldAt = new Date();
    try {
      const row = await this.prisma.soldPackage.create({
        data: {
          salonId,
          packageId: offer.id,
          packageName: offer.name,
          items: items as unknown as Prisma.InputJsonValue,
          paid: offer.price,
          currency: offer.salon.currency ?? 'INR',
          paidBy: input.paidBy,
          customerPhone: phone,
          customerName: normalizeContactName(input.name),
          requestKey: input.requestKey,
          soldAt,
          expiresAt: packageExpiry(soldAt),
        },
        include: SOLD,
      });
      await this.tell(row, 'SOLD');
      return soldPackageDto(row, soldAt);
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const same = await this.prisma.soldPackage.findUniqueOrThrow({
          where: key,
          include: SOLD,
        });
        return soldPackageDto(same, new Date());
      }
      throw err;
    }
  }

  async use(
    userId: string,
    salonId: string,
    id: string,
    input: UsePackageInput,
  ): Promise<SoldPackageDto> {
    let added = false;
    const row = await this.change(userId, salonId, id, async (tx, sold, dto) => {
      if (sold.uses.some((u) => u.requestKey === input.requestKey)) return;
      if (dto.state !== 'ACTIVE') throw refuse('This package is over.');
      const item = dto.items.find((i) => i.serviceId === input.serviceId);
      if (!item || item.left === 0)
        throw refuse('None of this service is left in the package.');
      await tx.soldPackageUse.create({
        data: {
          soldPackageId: id,
          serviceId: input.serviceId,
          requestKey: input.requestKey,
          usedAt: new Date(),
        },
      });
      added = true;
    });
    if (added) await this.tell(row, 'USED');
    return soldPackageDto(row, new Date());
  }

  async undo(
    userId: string,
    salonId: string,
    id: string,
    useId: string,
  ): Promise<SoldPackageDto> {
    const row = await this.change(userId, salonId, id, async (tx, _sold, dto) => {
      const use = dto.uses.find((u) => u.id === useId);
      if (!use) return;
      if (!use.canUndo)
        throw refuse(
          `A use can be taken back for ${PACKAGE_UNDO_HOURS} hours only.`,
        );
      await tx.soldPackageUse.delete({ where: { id: useId } });
    });
    return soldPackageDto(row, new Date());
  }

  /** The customer leaves early. The shop pays the refund itself; this records it and closes the package. */
  async leave(
    userId: string,
    salonId: string,
    id: string,
    refund: number,
  ): Promise<SoldPackageDto> {
    let closed = false;
    const row = await this.change(userId, salonId, id, async (tx, _sold, dto) => {
      if (dto.state === 'LEFT') return;
      if (dto.refundNow === null) throw refuse('This package is over.');
      if (dto.refundNow !== refund)
        throw refuse('The refund changed. Check the amount again.');
      await tx.soldPackage.update({
        where: { id },
        data: { leftAt: new Date(), refunded: refund },
      });
      closed = true;
    });
    if (closed) await this.tell(row, 'LEFT');
    return soldPackageDto(row, new Date());
  }

  /** The signed-in customer's own packages, found by the phone number they proved to be theirs. */
  async mine(userId: string): Promise<SoldPackageDto[]> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { phone: true, phoneVerifiedAt: true },
    });
    const phone = user?.phoneVerifiedAt
      ? normalizeContactPhone(user.phone)
      : null;
    if (!phone) return [];
    const rows = await this.prisma.soldPackage.findMany({
      where: { customerPhone: phone },
      include: SOLD,
      orderBy: [{ soldAt: 'desc' }, { id: 'asc' }],
      take: 100,
    });
    return rows.map((r) => this.forCustomer(r));
  }

  async card(id: string): Promise<SoldPackageDto> {
    const row = await this.prisma.soldPackage.findUnique({
      where: { id },
      include: SOLD,
    });
    if (!row)
      throw refuse('This package was not found.', HttpStatus.NOT_FOUND);
    return {
      ...this.forCustomer(row),
      customerName: null,
      customerPhone: null,
    };
  }

  private forCustomer(row: SoldRow): SoldPackageDto {
    const dto = soldPackageDto(row, new Date());
    return { ...dto, uses: dto.uses.map((u) => ({ ...u, canUndo: false })) };
  }

  /** One change at a time per sold package, so two taps cannot use the last service twice or refund a used one. */
  private async change(
    userId: string,
    salonId: string,
    id: string,
    apply: (
      tx: Prisma.TransactionClient,
      row: SoldRow,
      dto: SoldPackageDto,
    ) => Promise<void>,
  ): Promise<SoldRow> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "sold_packages" WHERE "id" = ${id} AND "salonId" = ${salonId} FOR UPDATE`;
      const row = await tx.soldPackage.findFirst({
        where: { id, salonId },
        include: SOLD,
      });
      if (!row)
        throw refuse('This package was not found.', HttpStatus.NOT_FOUND);
      await apply(tx, row, soldPackageDto(row, new Date()));
      return tx.soldPackage.findUniqueOrThrow({ where: { id }, include: SOLD });
    });
  }

  private async priced(
    db: Prisma.TransactionClient,
    salonId: string,
    items: OfferItem[],
  ): Promise<PackageItemDto[]> {
    const services = await this.services(db, salonId, items);
    return items.map((i) => {
      const s = services.get(i.serviceId);
      if (!s) {
        throw refuse(
          'A service of this package is no longer in the shop.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      return { ...i, name: s.name, fullPrice: Number(s.price) };
    });
  }

  private async services(
    db: Prisma.TransactionClient,
    salonId: string,
    items: OfferItem[],
  ) {
    const rows = await db.service.findMany({
      where: {
        salonId,
        isActive: true,
        id: { in: [...new Set(items.map((i) => i.serviceId))] },
      },
      select: { id: true, name: true, price: true },
    });
    return new Map(rows.map((s) => [s.id, s]));
  }

  /** Packages with a service the shop no longer gives: hidden from visitors, shown as stopped to the owner. */
  private async withServices(
    salonId: string,
    rows: ShopPackage[],
    onlyComplete: boolean,
  ): Promise<ShopPackageDto[]> {
    const itemsOf = (r: ShopPackage) => r.items as unknown as OfferItem[];
    const services = await this.services(
      this.prisma,
      salonId,
      rows.flatMap(itemsOf),
    );
    return rows.flatMap((r) => {
      const items = itemsOf(r).flatMap((i) => {
        const s = services.get(i.serviceId);
        return s ? [{ ...i, name: s.name, fullPrice: Number(s.price) }] : [];
      });
      const complete = items.length === itemsOf(r).length;
      if (!complete && onlyComplete) return [];
      return [this.offerDto({ ...r, active: r.active && complete }, items)];
    });
  }

  private offerDto(row: ShopPackage, items: PackageItemDto[]): ShopPackageDto {
    return {
      id: row.id,
      name: row.name,
      price: Number(row.price),
      fullPrice: packageFullPrice(items),
      active: row.active,
      items,
    };
  }

  /** So that a customer sees at once when the shop records something on their package. Never blocks the shop. */
  private async tell(
    row: SoldRow,
    event: 'SOLD' | 'USED' | 'LEFT',
  ): Promise<void> {
    if (!row.customerPhone) return;
    try {
      const user = await this.prisma.user.findFirst({
        where: {
          phone: row.customerPhone,
          phoneVerifiedAt: { not: null },
          deletedAt: null,
        },
        select: { id: true },
      });
      if (!user) return;
      await this.notifications.notify(
        user.id,
        'shop.package',
        {
          salonId: row.salonId,
          salonName: row.salon.name,
          serviceName: row.packageName,
          event,
        },
        MY_PACKAGES,
      );
    } catch {
      // The record at the shop is what counts.
    }
  }
}
