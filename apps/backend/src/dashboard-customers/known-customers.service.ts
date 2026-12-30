import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  BookingErrorCode,
  KNOWN_CUSTOMERS_MAX_PER_SALON,
  normalizeContactName,
  normalizeContactPhone,
  type KnownCustomersImportInput,
  type KnownCustomersImportResultDto,
  type KnownCustomersPageDto,
  type KnownCustomersQuery,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { recordInvite } from './customer-invites';
import { phoneDigits } from './phone-digits';

/**
 * Issue DropBox #11: the shop's own list of customers it had before FastQue. Only the shop's owner reads or changes it,
 * it is never compared with another shop's list, and no answer says whether a number has a FastQue account.
 */
@Injectable()
export class KnownCustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly salonAccess: SalonAccessService,
  ) {}

  async list(
    userId: string,
    salonId: string,
    query: KnownCustomersQuery,
  ): Promise<KnownCustomersPageDto> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    const where: Prisma.SalonKnownCustomerWhereInput = { salonId };
    if (query.q) {
      const digits = phoneDigits(query.q);
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        ...(digits ? [{ phone: { contains: digits } }] : []),
      ];
    }
    const [total, rows] = await Promise.all([
      this.prisma.salonKnownCustomer.count({ where }),
      this.prisma.salonKnownCustomer.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: query.offset,
        take: query.limit,
        select: { id: true, phone: true, name: true },
      }),
    ]);
    const invites =
      rows.length === 0
        ? []
        : await this.prisma.salonCustomerInvite.findMany({
            where: {
              salonId,
              kind: 'JOIN',
              person: { in: rows.map((r) => r.phone) },
            },
            select: { person: true, invitedAt: true },
          });
    const at = new Map(
      invites.map((i) => [i.person, i.invitedAt.toISOString()]),
    );
    const end = query.offset + rows.length;
    return {
      total,
      items: rows.map((r) => ({ ...r, invitedAt: at.get(r.phone) ?? null })),
      nextOffset: rows.length > 0 && end < total ? end : null,
    };
  }

  async import(
    userId: string,
    salonId: string,
    input: KnownCustomersImportInput,
  ): Promise<KnownCustomersImportResultDto> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    const people = new Map<string, string | null>();
    const invalid: number[] = [];
    let repeatedInList = 0;
    input.contacts.forEach((contact, index) => {
      const phone = normalizeContactPhone(contact.phone);
      if (!phone) invalid.push(index);
      else if (people.has(phone)) repeatedInList += 1;
      else people.set(phone, normalizeContactName(contact.name));
    });

    const onList = await this.prisma.salonKnownCustomer.findMany({
      where: { salonId, phone: { in: [...people.keys()] } },
      select: { phone: true },
    });
    for (const row of onList) people.delete(row.phone);

    const result: KnownCustomersImportResultDto = {
      saved: false,
      total: input.contacts.length,
      added: people.size,
      alreadyOnList: onList.length,
      repeatedInList,
      invalid,
    };
    if (people.size > 0) {
      const current = await this.prisma.salonKnownCustomer.count({
        where: { salonId },
      });
      if (current + people.size > KNOWN_CUSTOMERS_MAX_PER_SALON) {
        throw new AppException(
          BookingErrorCode.INVALID_FILTER,
          `A shop can keep at most ${KNOWN_CUSTOMERS_MAX_PER_SALON} existing customers on its list. Nothing was saved.`,
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    }
    if (!input.save) return result;

    // skipDuplicates: the same list saved twice at once adds each number only once.
    const { count } = await this.prisma.salonKnownCustomer.createMany({
      data: [...people].map(([phone, name]) => ({ salonId, phone, name })),
      skipDuplicates: true,
    });
    return {
      ...result,
      saved: true,
      added: count,
      alreadyOnList: result.alreadyOnList + (people.size - count),
    };
  }

  async remove(
    userId: string,
    salonId: string,
    id: string,
  ): Promise<{ removed: number }> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    const row = await this.prisma.salonKnownCustomer.findFirst({
      where: { id, salonId },
      select: { phone: true },
    });
    if (!row) return { removed: 0 };
    const [{ count }] = await this.prisma.$transaction([
      this.prisma.salonKnownCustomer.deleteMany({ where: { id, salonId } }),
      this.prisma.salonCustomerInvite.deleteMany({
        where: { salonId, kind: 'JOIN', person: row.phone },
      }),
    ]);
    return { removed: count };
  }

  /** The shop opened a ready WhatsApp invitation for this person on its own phone. FastQue sends nothing. */
  async markInvited(
    userId: string,
    salonId: string,
    id: string,
  ): Promise<{ invitedAt: string }> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    const row = await this.prisma.salonKnownCustomer.findFirst({
      where: { id, salonId },
      select: { phone: true },
    });
    if (!row) {
      throw new AppException(
        BookingErrorCode.INVALID_FILTER,
        'This person is no longer on your list.',
        HttpStatus.NOT_FOUND,
      );
    }
    const now = new Date();
    await recordInvite(this.prisma, {
      salonId,
      kind: 'JOIN',
      person: row.phone,
      channel: 'WHATSAPP',
      now,
    });
    return { invitedAt: now.toISOString() };
  }
}
