import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma, SrIndiaSalon } from '@prisma/client';
import {
  leadBrandKey,
  leadNameKey,
  type SalonDeskCheckDto,
  type SalonIndiaStateDto,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { SalonRequestsService, hours } from './salon-requests.service';
import { srFail } from './sr-support';

const PAGE = 25;

/**
 * Salons all over India from open business lists. Only admins and co-founders see them; nothing here is
 * ever read for customers. The list lives in its own table, so the daily work on leads does not touch it.
 */
@Injectable()
export class SrIndiaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly requests: SalonRequestsService,
  ) {}

  async states(): Promise<SalonIndiaStateDto[]> {
    const rows = await this.prisma.srIndiaSalon.groupBy({
      by: ['state'],
      _count: { _all: true },
    });
    return rows
      .flatMap((r) =>
        r.state ? [{ state: r.state, salons: r._count._all }] : [],
      )
      .sort((a, b) => a.state.localeCompare(b.state));
  }

  async list(q: {
    state?: string;
    city?: string;
    area?: string;
    name?: string;
    page: number;
  }): Promise<{ items: SalonDeskCheckDto[]; total: number }> {
    const like = (contains: string) => ({
      contains,
      mode: 'insensitive' as const,
    });
    const partners = await this.requests.partnerPhones();
    const where: Prisma.SrIndiaSalonWhereInput = {
      ...(q.state ? { state: q.state } : {}),
      ...(q.city ? { city: like(q.city) } : {}),
      ...(q.name ? { name: like(q.name) } : {}),
      ...(q.area
        ? { OR: [{ addressLine: like(q.area) }, { postalCode: q.area }] }
        : {}),
      // A salon that has joined FastQue meanwhile is not offered as a non-partner.
      phone: { notIn: [...partners].map((d) => `+91${d}`) },
    };
    const [rows, total] = await Promise.all([
      this.prisma.srIndiaSalon.findMany({
        where,
        orderBy: [{ state: 'asc' }, { city: 'asc' }, { id: 'asc' }],
        skip: (q.page - 1) * PAGE,
        take: PAGE,
      }),
      this.prisma.srIndiaSalon.count({ where }),
    ]);
    return {
      total,
      items: rows.map((s) => ({
        prospectId: s.id,
        name: s.name,
        category: s.category,
        phone: s.phone,
        addressLine: s.addressLine,
        locality: null,
        city: s.city,
        calls: 0,
        lastOutcome: null,
        lastCallAt: null,
        removalAsked: null,
        status: 'TO_CHECK',
        hours: hours(null),
        priceNote: null,
        whatsapp: null,
        photos: [],
        live: false,
        teamOnly: true,
      })),
    };
  }

  /**
   * Before a call, message or photo is recorded. A salon of the all-India list becomes a lead, still for the
   * team only; somebody who may not see that list does not reach such a salon by its id either.
   */
  async open(id: string, allIndia: boolean): Promise<void> {
    if (!allIndia) {
      if (
        await this.prisma.srListing.count({
          where: { prospectId: id, teamOnly: true },
        })
      )
        throw srFail('NOT_FOUND', 'Salon not found.', HttpStatus.NOT_FOUND);
      return;
    }
    await this.prisma.$transaction(async (tx) => {
      // Of two people at the same time one moves it; the other then finds the lead.
      const [s] = await tx.$queryRaw<
        SrIndiaSalon[]
      >`DELETE FROM "sr_india_salons" WHERE "id" = ${id}::uuid RETURNING *`;
      if (!s) return;
      await tx.liProspect.create({
        data: {
          id: s.id,
          name: s.name,
          nameKey: leadNameKey(s.name).slice(0, 200),
          brandKey: leadBrandKey(s.name).slice(0, 200),
          category: s.category,
          ownerStatus: 'GENERAL_CONTACT',
          phone: s.phone,
          addressLine: s.addressLine,
          city: s.city,
          state: s.state,
          postalCode: s.postalCode,
          lat: s.lat,
          lng: s.lng,
          sources: [s.batch.startsWith('osm') ? 'OSM' : 'OVERTURE'],
          requestListing: { create: { teamOnly: true } },
        },
      });
    });
  }
}
