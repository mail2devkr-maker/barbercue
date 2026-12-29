import { createHash, randomBytes } from 'crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { SrRequest } from '@prisma/client';
import {
  indianPhone,
  Role,
  SessionAudience,
  UserStatus,
  type HooterBookingDto,
  type HooterDto,
  type HooterStateDto,
  type HooterTakeDto,
} from '@barbercue/shared';
import { CrmAccessService } from '../crm/crm-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { srFail } from './sr-support';

const HOUR = 3_600_000;
const hash = (code: string) => createHash('sha256').update(code).digest('hex');
export interface HooterOwner {
  id: string;
  userId: string;
  name: string;
}

/**
 * The booking hooter on the callers' laptops. Every laptop has its own code, made on the Salon Calls page by
 * somebody who may record calls there; it opens nothing but this, and stops with that person's own access.
 * The laptops ask every few seconds, so while no booking waits they are answered without the database.
 */
@Injectable()
export class SrHooterService {
  private readonly known = new Map<string, { h: HooterOwner; until: number }>();
  private readonly seen = new Map<string, number>();
  private readonly took = new Map<string, { name: string; at: number }>();
  private quietUntil = 0;
  private version = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CrmAccessService,
  ) {}

  /** A booking came or changed: the next question is answered from the database. */
  changed(): void {
    this.version++;
    this.quietUntil = 0;
  }

  /** Somebody called without pressing OK on a hooter. */
  async takenBy(requestId: string, userId: string, takenAt: Date) {
    const u = await this.prisma.userProfile.findUnique({
      where: { userId },
      select: { displayName: true },
    });
    const name = u?.displayName?.trim().slice(0, 60) || 'FastQue team';
    this.took.set(requestId, { name, at: takenAt.getTime() });
    return { takenById: userId, takenByName: name, takenAt };
  }

  // ---------- Codes, on the Salon Calls page ----------

  async list(): Promise<HooterDto[]> {
    const rows = await this.prisma.srHooter.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      createdAt: r.createdAt.toISOString(),
      lastSeenAt: this.seen.has(r.id)
        ? new Date(this.seen.get(r.id)!).toISOString()
        : null,
    }));
  }

  /** The code is shown once; only its hash is kept. */
  async add(userId: string, name: string): Promise<{ code: string }> {
    if ((await this.prisma.srHooter.count({ where: { userId } })) >= 5)
      throw srFail(
        'HOOTERS',
        'You already have 5 laptops. Remove one first.',
        HttpStatus.CONFLICT,
      );
    const code = `FQH-${randomBytes(20).toString('hex')}`;
    await this.prisma.srHooter.create({
      data: { userId, name, codeHash: hash(code) },
    });
    return { code };
  }

  async remove(id: string): Promise<{ ok: true }> {
    await this.prisma.srHooter.deleteMany({ where: { id } });
    for (const [k, v] of this.known) if (v.h.id === id) this.known.delete(k);
    this.seen.delete(id);
    return { ok: true };
  }

  // ---------- The laptops ----------

  async who(code: string, fresh: boolean): Promise<HooterOwner> {
    const no = () =>
      srFail(
        'HOOTER_CODE',
        'This code does not work any more. Please make a new one on the Salon Calls page.',
        HttpStatus.UNAUTHORIZED,
      );
    if (!/^FQH-[0-9a-f]{40}$/.test(code)) throw no();
    const key = hash(code);
    const kept = this.known.get(key);
    if (!fresh && kept && kept.until > Date.now()) {
      this.seen.set(kept.h.id, Date.now());
      return kept.h;
    }
    this.known.delete(key);
    const row = await this.prisma.srHooter.findUnique({
      where: { codeHash: key },
      include: { user: { select: { status: true } } },
    });
    if (!row || row.user.status !== UserStatus.ACTIVE) throw no();
    // The person's roles are read from the database: the code never allows more than they may do today.
    const actor = await this.access
      .actor({
        id: row.userId,
        roles: Object.values(Role),
        audience: SessionAudience.ADMIN,
      })
      .catch(() => null);
    if (!actor?.team || !actor.manage) throw no();
    const h = { id: row.id, userId: row.userId, name: row.name };
    this.known.set(key, { h, until: Date.now() + 3 * HOUR });
    this.seen.set(h.id, Date.now());
    return h;
  }

  /** Bookings nobody has taken yet, without phone numbers: those come to the person who takes one. */
  async state(code: string): Promise<HooterStateDto> {
    let me = await this.who(code, false);
    let bookings: HooterBookingDto[] = [];
    if (this.quietUntil <= Date.now()) {
      const version = this.version;
      me = await this.who(code, true);
      const rows = await this.prisma.srRequest.findMany({
        where: {
          status: 'ASKING',
          takenAt: null,
          wantedAt: { gt: new Date() },
        },
        orderBy: { createdAt: 'asc' },
        take: 20,
      });
      if (!rows.length && version === this.version)
        this.quietUntil = Date.now() + 3 * HOUR;
      bookings = rows.map(bookingDto);
    }
    for (const [id, t] of this.took)
      if (t.at < Date.now() - HOUR) this.took.delete(id);
    return {
      name: me.name,
      bookings,
      taken: Object.fromEntries([...this.took].map(([id, t]) => [id, t.name])),
    };
  }

  /** The first OK wins, however close together two come. */
  async take(code: string, id: string): Promise<HooterTakeDto> {
    const me = await this.who(code, true);
    const at = new Date();
    const mine = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.srRequest.updateMany({
        where: { id, status: 'ASKING', takenAt: null, wantedAt: { gt: at } },
        data: {
          takenById: me.userId,
          takenByName: me.name,
          takenHooterId: me.id,
          takenAt: at,
        },
      });
      if (count)
        await tx.srTake.create({
          data: {
            requestId: id,
            userId: me.userId,
            name: me.name,
            action: 'TAKEN',
          },
        });
      return count === 1;
    });
    const r = await this.prisma.srRequest.findUnique({
      where: { id },
      include: {
        listing: { include: { prospect: true } },
        customer: {
          select: {
            phone: true,
            profile: { select: { displayName: true } },
          },
        },
      },
    });
    if (mine) {
      this.took.set(id, { name: me.name, at: at.getTime() });
      this.changed();
    }
    // Pressing OK twice, or again after a lost answer, still gives the numbers to the same laptop.
    if (!r || r.status !== 'ASKING' || r.takenHooterId !== me.id)
      return { mine: false, takenBy: r?.takenByName ?? null, booking: null };
    const p = r.listing?.prospect;
    return {
      mine: true,
      takenBy: me.name,
      booking: {
        ...bookingDto(r),
        address:
          [p?.addressLine, p?.locality, p?.city].filter(Boolean).join(', ') ||
          r.salonArea,
        salonPhone: r.listing?.noCalls ? null : indianPhone(p?.phone),
        customerName:
          r.customerName || r.customer.profile?.displayName?.trim() || null,
        customerPhone: r.customerPhone || r.customer.phone || null,
        note: r.note,
      },
    };
  }

  /** The person cannot call after all: it sounds again for everyone. */
  async giveBack(code: string, id: string): Promise<{ ok: boolean }> {
    const me = await this.who(code, true);
    const { count } = await this.prisma.srRequest.updateMany({
      where: { id, status: 'ASKING', takenHooterId: me.id, calls: 0 },
      data: {
        takenById: null,
        takenByName: null,
        takenHooterId: null,
        takenAt: null,
      },
    });
    if (!count) return { ok: false };
    await this.prisma.srTake.create({
      data: {
        requestId: id,
        userId: me.userId,
        name: me.name,
        action: 'GIVEN_BACK',
      },
    });
    this.took.delete(id);
    this.changed();
    return { ok: true };
  }
}

const bookingDto = (r: SrRequest): HooterBookingDto => ({
  id: r.id,
  salonName: r.salonName,
  salonArea: r.salonArea,
  service: r.service,
  wantedAt: r.wantedAt.toISOString(),
  wantedUntil: r.wantedUntil?.toISOString() ?? null,
  listPrice: r.listPrice,
  listPriceFrom: r.listPriceFrom,
});
