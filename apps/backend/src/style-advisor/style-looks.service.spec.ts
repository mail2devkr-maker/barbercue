import sharp from 'sharp';
import { STYLE_LOOK_LIMITS } from '@barbercue/shared';
import type { PrismaService } from '../prisma/prisma.service';
import type { SalonAccessService } from '../common/salon-access/salon-access.service';
import { PrivateObjectStorageService, type PrivateStorageDriver } from '../storage/private-object-storage.service';
import { attachNextStyleLook, cleanLookLabel, StyleLooksService } from './style-looks.service';

type Look = {
  id: string;
  customerId: string;
  imageKey: string;
  imageType: string;
  label: string | null;
  useNext: boolean;
  createdAt: Date;
};

/** Just enough of Prisma's styleLook/booking/queueEntry API for these tests. */
function fakePrisma() {
  const looks: Look[] = [];
  const bookings: Record<string, string | null> = { b1: null };
  const queueEntries: Record<string, string | null> = { q1: null };
  const match = (l: Look, w: Record<string, unknown>) =>
    Object.entries(w).every(([k, v]) => {
      if (k === 'NOT') return !match(l, v as Record<string, unknown>);
      return (l as unknown as Record<string, unknown>)[k] === v;
    });
  let n = 0;
  const styleLook = {
    findMany: jest.fn(async ({ where }) => looks.filter((l) => match(l, where)).sort((a, b) => +b.createdAt - +a.createdAt)),
    count: jest.fn(async ({ where }) => looks.filter((l) => match(l, where)).length),
    create: jest.fn(async ({ data }) => {
      const look: Look = { id: `00000000-0000-4000-8000-00000000000${++n}`, useNext: false, createdAt: new Date(Date.now() + n), ...data };
      looks.push(look);
      return look;
    }),
    findFirst: jest.fn(async ({ where }) => looks.find((l) => match(l, where)) ?? null),
    updateMany: jest.fn(async ({ where, data }) => {
      const hit = looks.filter((l) => match(l, where));
      hit.forEach((l) => Object.assign(l, data));
      return { count: hit.length };
    }),
    update: jest.fn(async ({ where, data }) => Object.assign(looks.find((l) => l.id === where.id)!, data)),
    delete: jest.fn(async ({ where }) => looks.splice(looks.findIndex((l) => l.id === where.id), 1)[0]),
  };
  const prisma = {
    styleLook,
    booking: { update: jest.fn(async ({ where, data }) => (bookings[where.id] = data.styleLookId)) },
    queueEntry: { update: jest.fn(async ({ where, data }) => (queueEntries[where.id] = data.styleLookId)) },
    $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => cb(prisma)),
  };
  return { prisma, looks, bookings, queueEntries };
}

function memoryDriver(): PrivateStorageDriver & { files: Map<string, Buffer> } {
  const files = new Map<string, Buffer>();
  return {
    files,
    put: async (k, b) => void files.set(k, b),
    get: async (k) => files.get(k) ?? null,
    delete: async (k) => void files.delete(k),
  };
}

const photo = (format: 'png' | 'jpeg' = 'png') =>
  sharp({ create: { width: 2400, height: 1200, channels: 3, background: { r: 90, g: 60, b: 40 } } })
    .withMetadata({ exif: { IFD0: { Copyright: 'secret-gps-owner' } } })
    [format]()
    .toBuffer();

describe('AI Style Gallery (StyleLooksService)', () => {
  const CUSTOMER = 'c1';
  let fake: ReturnType<typeof fakePrisma>;
  let driver: ReturnType<typeof memoryDriver>;
  let access: { assertAccess: jest.Mock };
  let service: StyleLooksService;

  beforeEach(() => {
    fake = fakePrisma();
    driver = memoryDriver();
    access = { assertAccess: jest.fn().mockResolvedValue(undefined) };
    service = new StyleLooksService(
      fake.prisma as unknown as PrismaService,
      PrivateObjectStorageService.withDriver(driver),
      access as unknown as SalonAccessService,
    );
  });

  it('saves a picture privately as a re-encoded JPEG without its metadata', async () => {
    const look = await service.add(CUSTOMER, { buffer: await photo() }, '  Textured\ncrop  ');
    expect(look).toMatchObject({ label: 'Textured crop', useNext: false });
    const [key] = [...driver.files.keys()];
    expect(key).toMatch(new RegExp(`^style-looks/${CUSTOMER}/[0-9a-f-]+\\.jpg$`));
    const meta = await sharp(driver.files.get(key)!).metadata();
    expect(meta.format).toBe('jpeg');
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(1600);
    expect(meta.exif).toBeUndefined();
    const image = await service.image(CUSTOMER, look.id);
    expect(image.type).toBe('image/jpeg');
  });

  it('refuses a missing, non-image or too-large file, and a full gallery', async () => {
    await expect(service.add(CUSTOMER, undefined, null)).rejects.toMatchObject({ code: 'STYLE_LOOK_IMAGE_REQUIRED' });
    await expect(service.add(CUSTOMER, { buffer: Buffer.from('<svg/>') }, null)).rejects.toMatchObject({ code: 'STYLE_LOOK_BAD_IMAGE' });
    await expect(
      service.add(CUSTOMER, { buffer: Buffer.alloc(STYLE_LOOK_LIMITS.maxBytes + 1) }, null),
    ).rejects.toMatchObject({ code: 'STYLE_LOOK_TOO_LARGE' });
    fake.prisma.styleLook.count.mockResolvedValueOnce(STYLE_LOOK_LIMITS.maxLooks);
    await expect(service.add(CUSTOMER, { buffer: await photo('jpeg') }, null)).rejects.toMatchObject({ code: 'STYLE_LOOK_LIMIT' });
  });

  it('keeps one "next visit" look, and only the owner can touch a look', async () => {
    const a = await service.add(CUSTOMER, { buffer: await photo() }, 'A');
    const b = await service.add(CUSTOMER, { buffer: await photo() }, 'B');
    await service.setUseNext(CUSTOMER, a.id, true);
    await service.setUseNext(CUSTOMER, b.id, true);
    expect(fake.looks.filter((l) => l.useNext).map((l) => l.label)).toEqual(['B']);
    await expect(service.setUseNext('someone-else', b.id, true)).rejects.toMatchObject({ code: 'STYLE_LOOK_NOT_FOUND' });
    await expect(service.image('someone-else', b.id)).rejects.toMatchObject({ code: 'STYLE_LOOK_NOT_FOUND' });
    await service.setUseNext(CUSTOMER, b.id, false);
    expect(fake.looks.some((l) => l.useNext)).toBe(false);
  });

  it('attaches the picked look to the next booking once, then not again', async () => {
    const a = await service.add(CUSTOMER, { buffer: await photo() }, null);
    await service.setUseNext(CUSTOMER, a.id, true);
    const prisma = fake.prisma as unknown as PrismaService;
    await expect(attachNextStyleLook(prisma, CUSTOMER, { bookingId: 'b1' })).resolves.toBe(a.id);
    expect(fake.bookings.b1).toBe(a.id);
    await expect(attachNextStyleLook(prisma, CUSTOMER, { queueEntryId: 'q1' })).resolves.toBeNull();
    expect(fake.queueEntries.q1).toBeNull();
  });

  it('never fails a booking or queue join, and gives the pick back if linking fails', async () => {
    const a = await service.add(CUSTOMER, { buffer: await photo() }, null);
    await service.setUseNext(CUSTOMER, a.id, true);
    fake.prisma.queueEntry.update.mockRejectedValueOnce(new Error('db down'));
    const prisma = fake.prisma as unknown as PrismaService;
    await expect(attachNextStyleLook(prisma, CUSTOMER, { queueEntryId: 'q1' })).resolves.toBeNull();
    expect(fake.looks[0].useNext).toBe(true);
    // A client without the table (old test doubles) also just gets null.
    await expect(attachNextStyleLook({} as PrismaService, CUSTOMER, { bookingId: 'b1' })).resolves.toBeNull();
  });

  it('lets salon staff open a look only through a recent visit at their own salon', async () => {
    const a = await service.add(CUSTOMER, { buffer: await photo() }, null);
    const now = new Date('2026-12-08T10:00:00Z');
    fake.prisma.styleLook.findFirst.mockResolvedValueOnce(fake.looks[0]);
    await expect(service.salonImage('staff-1', 'salon-1', a.id, now)).resolves.toMatchObject({ type: 'image/jpeg' });
    expect(access.assertAccess).toHaveBeenCalledWith('staff-1', 'salon-1');
    const where = fake.prisma.styleLook.findFirst.mock.calls.at(-1)![0].where;
    const since = new Date(now.getTime() - STYLE_LOOK_LIMITS.salonAccessDays * 86_400_000);
    expect(where).toEqual({
      id: a.id,
      OR: [
        { bookings: { some: { salonId: 'salon-1', slotEnd: { gte: since }, status: { not: 'CANCELLED' } } } },
        { queueEntries: { some: { salonId: 'salon-1', joinedAt: { gte: since } } } },
      ],
    });
    fake.prisma.styleLook.findFirst.mockResolvedValueOnce(null);
    await expect(service.salonImage('staff-1', 'salon-1', a.id, now)).rejects.toMatchObject({ code: 'STYLE_LOOK_NOT_FOUND' });
    access.assertAccess.mockRejectedValueOnce(new Error('SALON_ACCESS_DENIED'));
    await expect(service.salonImage('staff-2', 'salon-1', a.id, now)).rejects.toThrow('SALON_ACCESS_DENIED');
  });

  it('deleting a look removes the stored picture too', async () => {
    const a = await service.add(CUSTOMER, { buffer: await photo() }, null);
    await service.remove(CUSTOMER, a.id);
    expect(driver.files.size).toBe(0);
    expect(fake.looks).toHaveLength(0);
  });

  it('cleans captions', () => {
    expect(cleanLookLabel('  ')).toBeNull();
    expect(cleanLookLabel(42)).toBeNull();
    expect(cleanLookLabel('x'.repeat(200))).toHaveLength(80);
  });
});
