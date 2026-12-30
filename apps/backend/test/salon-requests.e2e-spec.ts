import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import type { Prisma } from '@prisma/client';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types';
import {
  earliestSalonRequest,
  Role,
  SessionAudience,
  UserStatus,
  type CityDto,
  type HooterDto,
  type HooterStateDto,
  type HooterTakeDto,
  type SalonAlternativesDto,
  type SalonDeskCheckDto,
  type SalonDeskDto,
  type SalonInfoCardDto,
  type SalonIndiaStateDto,
  type SalonInfoDto,
  type SalonListingDto,
  type SalonPhotosDto,
  type SalonRequestDto,
  type AppPhonesDto,
  SearchVisitsDto,
} from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { TokenService } from '../src/auth/services/token.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { ObjectStorageService } from '../src/storage/object-storage.service';
import { SalonRequestsService } from '../src/salon-requests/salon-requests.service';

process.env.JWT_ACCESS_SECRET ??= 'salon-requests-e2e-only-jwt-secret';
process.env.TOTP_ENCRYPTION_KEY ??= 'salon-requests-e2e-only-secret';

// Runs only on a disposable local database, never a shared one.
const LOCAL = /@(127\.0\.0\.1|localhost)[:/]/.test(
  process.env.DATABASE_URL ?? '',
);
const maybe = LOCAL ? describe : describe.skip;
const run = randomUUID().slice(0, 6);
const city = `Askville ${run}`;

maybe('Salons that have not joined FastQue (e2e, disposable database)', () => {
  let app: INestApplication<App>;
  let db: PrismaService;
  let service: SalonRequestsService;
  const tok: Record<string, string> = {};
  const uid: Record<string, string> = {};
  const lead: Record<string, string> = {};

  const api = (
    method: 'get' | 'post',
    path: string,
    who?: string,
    body?: object,
  ) => {
    const r = request(app.getHttpServer())[method](`/api/v1/${path}`);
    if (who) r.set('Authorization', `Bearer ${tok[who]}`);
    return body ? r.send(body) : r;
  };
  const body = <T>(r: request.Response) => r.body as T;
  const code = (r: request.Response) =>
    (r.body as { error: { code: string } }).error.code;
  const check = (name: string, outcome: string, extra = {}) =>
    api('post', `admin/salon-desk/salons/${lead[name]}/check`, 'sales', {
      outcome,
      ...extra,
    });
  const listings = async (q = `city=${encodeURIComponent(city)}`) =>
    body<SalonListingDto[]>(
      await api('get', `salon-requests/salons?${q}`).expect(200),
    );
  const idOf = (name: string) => lead[name];
  /** A time that may be asked for, `h` hours after the earliest one. */
  const at = (h = 1) =>
    new Date(
      Math.ceil(earliestSalonRequest(new Date()).getTime() / 60_000) * 60_000 +
        h * 3_600_000,
    ).toISOString();
  const files = new Map<string, Buffer>();
  const ask = (who: string, name: string, wantedAt = at(), extra = {}) =>
    api('post', 'salon-requests', who, {
      listingId: idOf(name),
      service: 'Haircut',
      wantedAt,
      customerName: `${who[0].toUpperCase()}${who.slice(1)} Testperson`,
      customerPhone: '98765 43210',
      ...extra,
    });
  /** Customers see only salons with a real photo: these get one. */
  const withPhotos = async (where: Prisma.LiProspectWhereInput) => {
    const rows = await db.liProspect.findMany({ where, select: { id: true } });
    await db.srPhoto.createMany({
      data: rows.map((p) => ({
        prospectId: p.id,
        url: `https://photos.example.test/seed-${p.id}.jpg`,
        width: 800,
        height: 600,
        source: 'TEAM',
        addedById: uid.sales,
      })),
    });
  };
  const answer = (r: SalonRequestDto, outcome: string, extra = {}) =>
    api('post', `admin/salon-desk/requests/${r.id}/call`, 'sales', {
      outcome,
      askedAt: r.wantedAt,
      ...extra,
    });
  const notices = (who: string, type: string) =>
    db.notification.count({ where: { userId: uid[who], type } });

  beforeAll(async () => {
    process.env.SALON_REQUESTS_ENABLED = 'true';
    process.env.SALON_REQUESTS_PUBLIC_ENABLED = 'true';
    const ref = await Test.createTestingModule({
      imports: [AppModule],
    })
      // The request limits would count all customers of this file as one address.
      .overrideProvider(ObjectStorageService)
      .useValue({
        putPublicObject: (key: string, bytes: Buffer) => {
          files.set(`https://photos.example.test/${key}`, bytes);
          return Promise.resolve(`https://photos.example.test/${key}`);
        },
        deleteObject: (url: string) => {
          files.delete(url);
          return Promise.resolve();
        },
      })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: () =>
          Promise.resolve({
            totalHits: 1,
            timeToExpire: 60,
            isBlocked: false,
            timeToBlockExpire: 0,
          }),
      })
      .compile();
    app = ref.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    db = app.get(PrismaService);
    service = app.get(SalonRequestsService);
    const tokens = app.get(TokenService);
    const user = async (l: string, role: Role, audience: SessionAudience) => {
      const u = await db.user.create({
        data: {
          email: `sr-${run}-${l}@example.test`,
          status: UserStatus.ACTIVE,
          roles: { create: { role } },
        },
      });
      uid[l] = u.id;
      tok[l] = tokens.signAccessToken(u.id, [role], audience);
    };
    await user('sales', Role.SALES_ADMIN, SessionAudience.ADMIN);
    await user('viewer', Role.PLATFORM_VIEWER, SessionAudience.ADMIN);
    await user('boss', Role.CO_FOUNDER, SessionAudience.ADMIN);
    await user('owner', Role.SALON_OWNER, SessionAudience.STAFF);
    for (const c of ['ann', 'bob', 'cat'])
      await user(c, Role.CUSTOMER, SessionAudience.CUSTOMER);
    await db.userProfile.create({
      data: { userId: uid.ann, displayName: 'Ann Testperson' },
    });
    const digits = String(Date.now()).slice(-7);
    const add = async (name: string, n: number, o = {}) => {
      const p = await db.liProspect.create({
        data: {
          name: `${name} Salon ${run}`,
          nameKey: `${name} ${run}`.toLowerCase(),
          brandKey: `${name} ${run}`.toLowerCase(),
          category: 'UNISEX_SALON',
          phone: `+9197${digits}${n}`,
          city,
          locality: `Sector ${n}`,
          lat: 12 + n * 0.01,
          lng: 95,
          ...o,
        },
      });
      lead[name] = p.id;
    };
    await add('Alpha', 1);
    await add('Beta', 2);
    await add('Gamma', 3);
    await add('Spa', 4, { category: 'SPA' });
    await add('Member', 5, { status: 'EXISTING_SALON' });
    await add('Silent', 6, { phone: null });
    await add('Doctor', 7, { name: `Dr. Doctor Skin Clinic ${run}` });
    await add('Glow', 8, { name: `Glow Place ${run}` });
    await withPhotos({ city });
  });
  afterAll(async () => {
    await app?.close();
  });

  it('finds the closest salon among thousands, and offers its city', async () => {
    const big = `Bigtown ${run}`;
    await db.city.create({
      data: {
        name: big,
        slug: `bigtown-${run}`,
        countryCode: 'IN',
        state: 'Test',
        country: 'India',
      },
    });
    const row = (name: string, i: number, lat: number) => ({
      name,
      nameKey: name.toLowerCase(),
      brandKey: name.toLowerCase(),
      category: 'UNISEX_SALON',
      phone: `+9188${String(i).padStart(8, '0')}`,
      city: big,
      lat,
      lng: 60,
    });
    // 2,100 salons whose names come first, all about 11 km away; the nearest one comes last by name.
    await db.liProspect.createMany({
      data: [
        ...Array.from({ length: 2100 }, (_, i) =>
          row(`Aa${i} Salon ${run}`, i, -40.1 - i * 0.00001),
        ),
        row(`Zz Salon ${run}`, 9000, -40.001),
      ],
    });
    await withPhotos({ city: big });
    const near = await listings('lat=-40&lng=60&limit=200');
    expect(near).toHaveLength(200);
    expect(near[0].name).toBe(`Zz Salon ${run}`);
    expect(near[1].name).toBe(`Aa0 Salon ${run}`);
    expect(
      (await listings('lat=-40&lng=60&radiusKm=5&limit=200')).map(
        (s) => s.name,
      ),
    ).toEqual([`Zz Salon ${run}`]);
    const cities = body<CityDto[]>(
      await api('get', 'salon-requests/cities').expect(200),
    ).map((c) => c.name);
    expect(cities).toContain(big);
    // Askville is not in our list of cities.
    expect(cities).not.toContain(city);
  });

  it('answers only the right people, and nobody while it is switched off', async () => {
    await api('get', 'admin/salon-desk').expect(401);
    await api('get', 'admin/salon-desk', 'owner').expect(403);
    await api('get', 'admin/salon-desk', 'ann').expect(403);
    const seen = body<SalonDeskDto>(
      await api('get', 'admin/salon-desk', 'viewer').expect(200),
    );
    expect(seen.canCall).toBe(false);
    await api(
      'post',
      `admin/salon-desk/salons/${lead.Alpha}/check`,
      'viewer',
      { outcome: 'YES' },
    ).expect(403);
    await api('get', 'salon-requests').expect(401);
    process.env.SALON_REQUESTS_PUBLIC_ENABLED = 'false';
    await api('get', 'salon-requests/salons').expect(404);
    await api('get', 'admin/salon-desk', 'sales').expect(200);
    process.env.SALON_REQUESTS_ENABLED = 'false';
    process.env.SALON_REQUESTS_PUBLIC_ENABLED = 'true';
    await api('get', 'admin/salon-desk', 'sales').expect(404);
    await api('get', 'salon-requests/salons').expect(404);
    process.env.SALON_REQUESTS_ENABLED = 'true';
  });

  it('gives the team real salons only, and takes a renamed or new one in at once', async () => {
    const list = async () => {
      const r = body<{ items: Array<{ name: string }>; total: number }>(
        await api(
          'get',
          `admin/salon-desk/salons?city=${encodeURIComponent(city)}`,
          'sales',
        ).expect(200),
      );
      expect(r.total).toBe(r.items.length);
      return r.items.map((x) => x.name.split(' ')[0]).sort();
    };
    const waiting = async () =>
      body<SalonDeskDto>(
        await api('get', 'admin/salon-desk', 'sales').expect(200),
      ).counts.toCheck;
    // Not the clinic, "Glow Place" (its name does not say salon), the spa, the partner or the silent one.
    expect(await list()).toEqual(['Alpha', 'Beta', 'Gamma']);
    const before = await waiting();
    await db.liProspect.update({
      where: { id: lead.Glow },
      data: { name: `Glow Beauty Parlour ${run}` },
    });
    expect(await list()).toEqual(['Alpha', 'Beta', 'Gamma', 'Glow']);
    expect(await waiting()).toBe(before + 1);
    // Doubles: the same number and address, whatever the name or the point on the map. The entry the
    // team has worked on stays. Another branch with the same number is no double.
    const main = await db.liProspect.findUniqueOrThrow({
      where: { id: lead.Glow },
    });
    const entry = (name: string, addressLine: string | null) =>
      db.liProspect.create({
        data: {
          name: `${name} Salon ${run}`,
          nameKey: `${name} ${run}`.toLowerCase(),
          brandKey: `${name} ${run}`.toLowerCase(),
          category: 'UNISEX_SALON',
          phone: main.phone,
          city,
          lat: 12.5,
          lng: 95,
          addressLine,
        },
      });
    await db.liProspect.update({
      where: { id: main.id },
      data: { addressLine: 'Shop 5, Sector 1' },
    });
    const more = [
      await entry('Copy', 'SHOP 5 sector-1, near the temple'),
      await entry('Branch', 'Shop 5, Sector 104'),
      await entry('Nowhere', null),
    ];
    expect(await list()).toEqual(
      ['Alpha', 'Beta', 'Gamma', 'Branch', 'Copy', 'Nowhere'].sort(),
    );
    await db.srListing.create({ data: { prospectId: main.id } });
    await db.liProspect.update({
      where: { id: more[2].id },
      data: { addressLine: 'Shop 7' },
    });
    expect(await list()).toEqual(
      ['Alpha', 'Beta', 'Gamma', 'Branch', 'Glow', 'Nowhere'].sort(),
    );
    await db.srListing.delete({ where: { prospectId: main.id } });
    await db.liProspect.deleteMany({
      where: { id: { in: more.map((m) => m.id) } },
    });
    // A clinic that asks to be removed must still reach the team.
    await db.srListing.create({
      data: { prospectId: lead.Doctor, removalAskedAt: new Date() },
    });
    expect(await list()).toContain('Dr.');
    await db.srListing.delete({ where: { prospectId: lead.Doctor } });
    await db.liProspect.update({
      where: { id: lead.Glow },
      data: { name: `Glow Place ${run}` },
    });
    expect(await waiting()).toBe(before);
  });

  it('shows salons without a first call, never a spa, a partner, a clinic or a phone number', async () => {
    const names = async (q?: string) =>
      (await listings(q)).map((x) => x.name.split(' ')[0]);
    expect(await names()).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(JSON.stringify(await listings())).not.toContain('+91');
    // Without a place or a name nothing is listed.
    expect(await listings('limit=5')).toEqual([]);
    for (const n of ['Spa', 'Member', 'Silent']) {
      await check(n, 'YES').expect(404);
      await api('get', `salon-requests/salons/${lead[n]}`).expect(404);
    }
    await api('get', `salon-requests/salons/${lead.Doctor}`).expect(404);
    // The team can show a salon whose name does not say so, and add what it told.
    await check('Glow', 'YES', { priceNote: 'Haircut 150' }).expect(200);
    const glow = (await listings()).find((x) => x.name.startsWith('Glow'));
    expect(glow?.priceNote).toBe('Haircut 150');
    await check('Glow', 'REFUSED').expect(200);
    await check('Alpha', 'NO_ANSWER').expect(200);
    expect(await names()).toEqual(['Alpha', 'Beta', 'Gamma']);
    const near = await listings('lat=12.03&lng=95&limit=2');
    expect(near.map((x) => x.name.split(' ')[0])).toEqual(['Gamma', 'Beta']);
    expect(near[0].distanceKm).toBe(0);
    const names3 = async (q: string) =>
      (await listings(q)).map((x) => x.name.split(' ')[0]);
    expect(await names3('lat=12.03&lng=95&radiusKm=1.5')).toEqual([
      'Gamma',
      'Beta',
    ]);
    // In a chosen city nothing is left out for a customer who is far from it.
    const here = `city=${encodeURIComponent(city)}`;
    expect(await names3(`${here}&lat=28.6&lng=77.4`)).toEqual([
      'Gamma',
      'Beta',
      'Alpha',
    ]);
    // The same outlet listed twice is shown once.
    const beta = await db.liProspect.findUniqueOrThrow({
      where: { id: lead.Beta },
    });
    const twin = await db.liProspect.create({
      data: {
        name: beta.name,
        nameKey: beta.nameKey,
        brandKey: beta.brandKey,
        category: beta.category,
        phone: beta.phone,
        city,
        lat: beta.lat! + 0.0005,
        lng: beta.lng,
      },
    });
    await withPhotos({ id: twin.id });
    expect(await names()).toEqual(['Alpha', 'Beta', 'Gamma']);
    await db.liProspect.delete({ where: { id: twin.id } });
  });

  it('confirms a visit only on the salon’s yes, and tells everyone', async () => {
    const early = await ask('ann', 'Alpha', new Date().toISOString());
    expect([early.status, code(early)]).toEqual([
      400,
      'SALON_REQUEST_TOO_SOON',
    ]);
    const r = body<SalonRequestDto>(await ask('ann', 'Alpha').then((x) => x));
    expect(r.status).toBe('ASKING');
    expect(await notices('sales', 'salon_request.new')).toBe(1);
    const twice = await ask('ann', 'Alpha');
    expect([twice.status, code(twice)]).toEqual([
      409,
      'SALON_REQUEST_ALREADY_ASKED',
    ]);
    const desk = body<SalonDeskDto>(
      await api('get', 'admin/salon-desk', 'sales').expect(200),
    );
    const row = desk.requests.find((x) => x.id === r.id)!;
    expect([row.customerName, row.customerPhone]).toEqual([
      'Ann Testperson',
      '+919876543210',
    ]);
    expect(row.phone).toMatch(/^\+91/);
    // An answer about a different time does not count.
    const stale = await answer({ ...r, wantedAt: at(5) }, 'YES');
    expect([stale.status, code(stale)]).toEqual([409, 'SALON_REQUEST_CHANGED']);
    const done = body<SalonRequestDto>(
      await answer(r, 'YES', { priceNote: '150' }).expect(200),
    );
    expect([done.status, done.priceNote]).toEqual(['CONFIRMED', '150']);
    expect(await notices('ann', 'salon_request.update')).toBe(1);
    await answer(r, 'REFUSED').expect(409);
    // Cancelling it asks the team to tell the salon.
    await api('post', `salon-requests/${r.id}/cancel`, 'bob').expect(404);
    await api('post', `salon-requests/${r.id}/cancel`, 'ann').expect(200);
    const told = async () =>
      body<SalonDeskDto>(
        await api('get', 'admin/salon-desk', 'sales'),
      ).requests.some((x) => x.id === r.id && x.tellSalon);
    expect(await told()).toBe(true);
    await api('post', `admin/salon-desk/requests/${r.id}/told`, 'sales').expect(
      200,
    );
    expect(await told()).toBe(false);
  });

  it('takes services with prices, a span of time, a name and a number', async () => {
    const page = async () =>
      body<SalonListingDto>(
        await api('get', `salon-requests/salons/${lead.Gamma}`).expect(200),
      );
    expect([(await page()).menu, (await page()).minPrice]).toEqual([[], null]);
    await check('Gamma', 'YES', {
      menu: 'Haircut 150\nFacial from ₹1,799/-\nnothing here\nHaircut 200',
    }).expect(200);
    const menu = (await page()).menu!;
    expect(menu.map((m) => [m.name, m.price, m.from])).toEqual([
      ['Haircut', 150, false],
      ['Facial', 1799, true],
    ]);
    expect((await listings()).map((x) => x.minPrice)).toContain(150);
    const from = at(1);
    const plus = (h: number) =>
      new Date(Date.parse(from) + h * 3_600_000).toISOString();
    const send = (extra: object) => ask('cat', 'Gamma', from, extra);
    // A salon with a list needs a choice from that list, and a real mobile number.
    expect(code(await send({}))).toBe('SALON_REQUEST_SERVICE');
    expect(code(await send({ serviceIds: [randomUUID()] }))).toBe(
      'SALON_REQUEST_SERVICE',
    );
    await send({ serviceIds: [menu[0].id], customerPhone: '12345' }).expect(
      400,
    );
    expect(
      code(await send({ serviceIds: [menu[0].id], wantedUntil: plus(9) })),
    ).toBe('SALON_REQUEST_WINDOW');
    // The span may not run past midnight, so the end is taken only when it stays on the day.
    const day = (iso: string) =>
      new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 10);
    const wantedUntil = day(plus(2)) === day(from) ? plus(2) : null;
    const r = body<SalonRequestDto>(
      await send({
        serviceIds: menu.map((m) => m.id),
        service: 'Free',
        wantedUntil,
      }).expect(201),
    );
    expect([
      r.service,
      r.listPrice,
      r.listPriceFrom,
      r.wantedUntil,
    ]).toEqual([
      'Haircut, Facial',
      1949,
      true,
      wantedUntil,
    ]);
    const outside = await answer(r, 'YES', { visitAt: plus(5) });
    expect(code(outside)).toBe('SALON_REQUEST_WINDOW');
    const exact = wantedUntil ? plus(1) : from;
    const done = body<SalonRequestDto>(
      await answer(r, 'YES', { visitAt: exact }).expect(200),
    );
    expect([done.status, done.wantedAt, done.wantedUntil]).toEqual([
      'CONFIRMED',
      exact,
      null,
    ]);
    await db.srService.deleteMany({ where: { prospectId: lead.Gamma } });
    await db.notification.deleteMany({ where: { userId: uid.cat } });
  });

  it('never shows a salon of another country', async () => {
    await db.liProspect.update({
      where: { id: lead.Silent },
      data: { phone: '+447506782422' },
    });
    await api('get', `salon-requests/salons/${lead.Silent}`).expect(404);
    await db.liProspect.update({
      where: { id: lead.Silent },
      data: { phone: '+919700000001', addressLine: 'USA' },
    });
    await api('get', `salon-requests/salons/${lead.Silent}`).expect(404);
    await db.liProspect.update({
      where: { id: lead.Silent },
      data: { phone: null, addressLine: null },
    });
  });

  it('asks the salon again after the customer accepts another time', async () => {
    const r = body<SalonRequestDto>(await ask('bob', 'Alpha'));
    const otherTime = at(4);
    const offered = body<SalonRequestDto>(
      await answer(r, 'OTHER_TIME', { otherTime }).expect(200),
    );
    expect([offered.status, offered.otherTime]).toEqual([
      'OTHER_TIME',
      otherTime,
    ]);
    const again = body<SalonRequestDto>(
      await api('post', `salon-requests/${r.id}/accept`, 'bob').expect(200),
    );
    expect([again.status, again.wantedAt, again.otherTime]).toEqual([
      'ASKING',
      otherTime,
      null,
    ]);
    await api('post', `salon-requests/${r.id}/accept`, 'bob').expect(409);
    expect(
      body<SalonRequestDto>(await answer(again, 'YES').expect(200)).status,
    ).toBe('CONFIRMED');
    expect(await notices('bob', 'salon_request.update')).toBe(2);
  });

  it('stops after two unanswered calls, and closes requests whose time has come', async () => {
    const r = body<SalonRequestDto>(await ask('cat', 'Alpha'));
    expect(
      body<SalonRequestDto>(await answer(r, 'NO_ANSWER').expect(200)).status,
    ).toBe('ASKING');
    expect(await notices('cat', 'salon_request.update')).toBe(0);
    expect(
      body<SalonRequestDto>(await answer(r, 'NO_ANSWER').expect(200)).status,
    ).toBe('NO_REPLY');
    expect(await notices('cat', 'salon_request.update')).toBe(1);
    // Other salons nearby are offered, never the same one, and only to the customer who asked.
    const other = body<SalonAlternativesDto>(
      await api('get', `salon-requests/${r.id}/alternatives`, 'cat').expect(
        200,
      ),
    );
    expect(other.others.map((x) => x.name.split(' ')[0])).toEqual([
      'Beta',
      'Gamma',
    ]);
    await api('get', `salon-requests/${r.id}/alternatives`, 'bob').expect(404);
    const late = body<SalonRequestDto>(await ask('cat', 'Alpha'));
    expect(
      await service.closeOverdue(new Date(Date.parse(late.wantedAt) + 1)),
    ).toBeGreaterThan(0);
    const mine = body<SalonRequestDto[]>(
      await api('get', 'salon-requests', 'cat').expect(200),
    );
    expect(mine.find((x) => x.id === late.id)?.status).toBe('NO_REPLY');
  });

  it('keeps one open request per salon and three in all when they arrive together', async () => {
    const same = await Promise.all([
      ask('ann', 'Beta'),
      ask('ann', 'Beta'),
      ask('ann', 'Beta'),
    ]);
    expect(same.map((x) => x.status).sort()).toEqual([201, 409, 409]);
    await ask('ann', 'Alpha');
    const last = await ask('ann', 'Gamma');
    expect(last.status).toBe(201);
    await db.liProspect.update({
      where: { id: lead.Silent },
      data: { phone: '+919700000001' },
    });
    const over = await ask('ann', 'Silent');
    expect([over.status, code(over)]).toEqual([409, 'SALON_REQUEST_TOO_MANY']);
  });

  it('hides a salon that never wants calls, and tells the customers who wait for it', async () => {
    const r = body<SalonRequestDto>(await ask('bob', 'Beta'));
    await answer(r, 'DO_NOT_CALL').expect(200);
    const anns = body<SalonRequestDto[]>(
      await api('get', 'salon-requests', 'ann').expect(200),
    );
    expect(anns.find((x) => x.salonName.startsWith('Beta'))?.status).toBe(
      'DECLINED',
    );
    expect((await listings()).some((x) => x.name.startsWith('Beta'))).toBe(
      false,
    );
    const no = await check('Beta', 'YES');
    expect([no.status, code(no)]).toEqual([409, 'SALON_REQUEST_NO_CALLS']);
    const hidden = await api(
      'get',
      `admin/salon-desk/salons?status=HIDDEN&city=${encodeURIComponent(city)}`,
      'sales',
    ).expect(200);
    expect(
      body<{ items: Array<{ name: string; phone: string }> }>(
        hidden,
      ).items.find((x) => x.name.startsWith('Beta'))?.phone,
    ).toBe('');
  });

  it('takes a salon off at once when it asks on its page', async () => {
    const id = idOf('Gamma');
    await api('post', `salon-requests/salons/${id}/remove`, undefined, {
      reason: 'Not interested',
    }).expect(200);
    await api('get', `salon-requests/salons/${id}`).expect(404);
    const todo = body<{
      items: Array<{ name: string; removalAsked: string | null }>;
    }>(
      await api(
        'get',
        `admin/salon-desk/salons?city=${encodeURIComponent(city)}`,
        'sales',
      ).expect(200),
    );
    expect(todo.items[0].removalAsked).toBe('Not interested');
    await check('Gamma', 'REFUSED').expect(200);
  });

  it('sounds on every laptop until the first person takes the booking', async () => {
    const add = async (name: string) =>
      body<{ code: string }>(
        await api('post', 'admin/salon-desk/hooters', 'sales', {
          name,
        }).expect(201),
      ).code;
    await api('post', 'admin/salon-desk/hooters', 'viewer', {
      name: 'Viewer',
    }).expect(403);
    await api('post', 'admin/salon-desk/hooters', 'ann', {
      name: 'Ann',
    }).expect(403);
    const [one, two] = [await add(`Rita ${run}`), await add(`Sam ${run}`)];
    const laptop = (c: string, path = '', method: 'get' | 'post' = 'get') =>
      request(app.getHttpServer())
        [method](`/api/v1/salon-hooter${path}`)
        .set('x-hooter-code', c);
    await laptop('').expect(401);
    await laptop(`FQH-${'0'.repeat(40)}`).expect(401);
    const mine = async (c: string, id: string) =>
      body<HooterStateDto>(await laptop(c).expect(200)).bookings.some(
        (b) => b.id === id,
      );
    // Both have asked before the booking comes: it must still reach them at once.
    await laptop(one).expect(200);
    await laptop(two).expect(200);
    await db.srRequest.updateMany({
      where: { customerId: uid.bob, status: { in: ['ASKING', 'OTHER_TIME'] } },
      data: { status: 'CANCELLED' },
    });
    const r = body<SalonRequestDto>(await ask('bob', 'Alpha').expect(201));
    const shown = await laptop(one).expect(200);
    expect(shown.text).toContain(r.id);
    expect(shown.text).not.toContain('+91');
    expect(await mine(two, r.id)).toBe(true);
    // Two OKs at the same moment: one person gets the numbers, the other hears the name.
    const got = (
      await Promise.all(
        [one, two].map((c) => laptop(c, `/${r.id}/take`, 'post').expect(200)),
      )
    ).map((x) => body<HooterTakeDto>(x));
    expect(got.filter((x) => x.mine)).toHaveLength(1);
    const w = got.findIndex((x) => x.mine);
    const [win, lose] = w === 0 ? [one, two] : [two, one];
    const name = `${w === 0 ? 'Rita' : 'Sam'} ${run}`;
    expect(got[w].booking).toMatchObject({
      customerPhone: '+919876543210',
      customerName: 'Bob Testperson',
    });
    expect(got[w].booking!.salonPhone).toMatch(/^\+9197/);
    expect(got[1 - w]).toEqual({ mine: false, takenBy: name, booking: null });
    const after = body<HooterStateDto>(await laptop(lose).expect(200));
    expect(after.bookings.some((b) => b.id === r.id)).toBe(false);
    expect(after.taken[r.id]).toBe(name);
    // OK pressed again after a lost answer; the desk and the log know who took it.
    expect(
      body<HooterTakeDto>(await laptop(win, `/${r.id}/take`, 'post')).mine,
    ).toBe(true);
    const row = async () =>
      body<SalonDeskDto>(
        await api('get', 'admin/salon-desk', 'sales').expect(200),
      ).requests.find((x) => x.id === r.id)!;
    expect((await row()).takenBy).toBe(name);
    // Only the laptop that took it can give it back, though one account made both codes; then it sounds for all.
    await laptop(lose, `/${r.id}/give-back`, 'post').expect(200, { ok: false });
    await laptop(win, `/${r.id}/give-back`, 'post').expect(200, { ok: true });
    expect(await mine(lose, r.id)).toBe(true);
    expect(
      (
        await db.srTake.findMany({
          where: { requestId: r.id },
          orderBy: { createdAt: 'asc' },
        })
      ).map((x) => x.action),
    ).toEqual(['TAKEN', 'GIVEN_BACK']);
    // A call recorded on the page stops the hooters as well.
    await answer(r, 'NO_ANSWER').expect(200);
    expect(await mine(lose, r.id)).toBe(false);
    expect((await row()).takenBy).toBe('FastQue team');
    // A removed laptop, and one whose person may no longer call, get nothing.
    const list = body<HooterDto[]>(
      await api('get', 'admin/salon-desk/hooters', 'sales').expect(200),
    );
    expect(JSON.stringify(list)).not.toContain('FQH-');
    const gone = list.find((x) => x.name === `Rita ${run}`)!;
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/salon-desk/hooters/${gone.id}`)
      .set('Authorization', `Bearer ${tok.sales}`)
      .expect(200);
    await laptop(one).expect(401);
    await db.userRole.deleteMany({ where: { userId: uid.sales } });
    try {
      await laptop(two, `/${r.id}/take`, 'post').expect(401);
    } finally {
      await db.userRole.create({
        data: { userId: uid.sales, role: Role.SALES_ADMIN },
      });
    }
    await api('post', `salon-requests/${r.id}/cancel`, 'bob').expect(200);
  });

  it('shows a salon only with a real photo, and cleans the photo first', async () => {
    const p = await db.liProspect.create({
      data: {
        name: `Mirror Salon ${run}`,
        nameKey: `mirror ${run}`,
        brandKey: `mirror ${run}`,
        category: 'UNISEX_SALON',
        phone: `+9188${String(Date.now()).slice(-8)}`,
        city,
        lat: 12.5,
        lng: 95,
      },
    });
    const page = () => api('get', `salon-requests/salons/${p.id}`);
    const row = async () =>
      body<{ items: SalonDeskCheckDto[] }>(
        await api(
          'get',
          `admin/salon-desk/salons?name=${encodeURIComponent(`Mirror Salon ${run}`)}`,
          'sales',
        ).expect(200),
      ).items[0];
    const send = (who: string, file: Buffer, source = 'SALON') =>
      request(app.getHttpServer())
        .post(`/api/v1/admin/salon-desk/salons/${p.id}/photos`)
        .set('Authorization', `Bearer ${tok[who]}`)
        .field('source', source)
        .attach('photo', file, 'shop.jpg');
    // The team still finds it; customers do not.
    await page().expect(404);
    expect(await row()).toMatchObject({ live: false, photos: [] });
    const shop = await sharp({
      create: { width: 2400, height: 1200, channels: 3, background: '#a03050' },
    })
      .withExif({ IFD0: { Copyright: 'secret-place' } })
      .jpeg()
      .toBuffer();
    await send('viewer', shop).expect(403);
    await send('ann', shop).expect(403);
    await send('sales', shop, 'GOOGLE').expect(400);
    await send('sales', Buffer.from('<svg onload="x()"/>')).expect(415);
    expect(await db.srPhoto.count({ where: { prospectId: p.id } })).toBe(0);
    const first = body<{ id: string; url: string }>(
      await send('sales', shop).expect(201),
    );
    const kept = files.get(first.url)!;
    expect(kept.includes('secret-place')).toBe(false);
    expect((await sharp(kept).metadata()).width).toBe(1600);
    expect(await row()).toMatchObject({ live: true, photos: [first] });
    expect(body<SalonListingDto>(await page().expect(200)).coverPhotoUrl).toBe(
      first.url,
    );
    expect(
      body<SalonPhotosDto>(
        await api('get', `salon-requests/salons/${p.id}/photos`).expect(200),
      ),
    ).toMatchObject({ own: true, more: 0, photos: [{ url: first.url }] });
    // Ten at most, also when they come together.
    const all = await Promise.all(
      Array.from({ length: 11 }, () => send('sales', shop, 'TEAM')),
    );
    expect(all.filter((x) => x.status === 201)).toHaveLength(9);
    expect(all.filter((x) => x.status === 409)).toHaveLength(2);
    expect([...files.keys()].filter((k) => k.includes(p.id))).toHaveLength(10);
    // Without photos it is gone for customers; a salon that refuses loses them.
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/salon-desk/photos/${first.id}`)
      .set('Authorization', `Bearer ${tok.sales}`)
      .expect(200);
    expect(files.has(first.url)).toBe(false);
    await page().expect(200);
    await api('post', `admin/salon-desk/salons/${p.id}/check`, 'sales', {
      outcome: 'REFUSED',
    }).expect(200);
    await page().expect(404);
    expect(await db.srPhoto.count({ where: { prospectId: p.id } })).toBe(0);
    expect([...files.keys()].some((k) => k.includes(p.id))).toBe(false);
    await send('sales', shop).expect(409);
  });

  it('remembers who opened a WhatsApp message, without counting it as a call', async () => {
    const p = await db.liProspect.create({
      data: {
        name: `Chat Salon ${run}`,
        nameKey: `chat ${run}`,
        brandKey: `chat ${run}`,
        category: 'UNISEX_SALON',
        phone: `+9177${String(Date.now()).slice(-8)}`,
        city,
      },
    });
    const find = async (extra = '') =>
      body<{ items: SalonDeskCheckDto[] }>(
        await api(
          'get',
          `admin/salon-desk/salons?name=${encodeURIComponent(`Chat Salon ${run}`)}${extra}`,
          'sales',
        ).expect(200),
      ).items;
    const open = (who: string) =>
      api('post', `admin/salon-desk/salons/${p.id}/whatsapp`, who);
    const call = (outcome: string) =>
      api('post', `admin/salon-desk/salons/${p.id}/check`, 'sales', {
        outcome,
      }).expect(200);
    expect(await find('&whatsapp=0')).toHaveLength(1);
    await open('viewer').expect(403);
    await open('ann').expect(403);
    await call('NO_ANSWER');
    expect((await find('&whatsapp=0'))[0].whatsapp).toBeNull();
    await open('sales').expect(200);
    expect((await find())[0]).toMatchObject({
      calls: 1,
      lastOutcome: 'NO_ANSWER',
      whatsapp: { at: expect.any(String) as string },
    });
    expect(await find('&whatsapp=0')).toEqual([]);
    await call('REFUSED');
    await open('sales').expect(409);
  });

  it('gives Google an honest page for a salon with a price list, without the customers’ side', async () => {
    const add = (name: string, services: number, o = {}) =>
      db.liProspect.create({
        data: {
          name: `${name} ${run}`,
          nameKey: `${name} ${run}`.toLowerCase(),
          brandKey: `${name} ${run}`.toLowerCase(),
          category: 'UNISEX_SALON',
          phone: `+9177${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
          city: 'Infoville',
          locality: 'Sector 9',
          lat: 13.5,
          lng: 95,
          menu: {
            create: Array.from({ length: services }, (_, i) => ({
              name: `Haircut ${i}`,
              price: 150 + i,
              position: i,
              source: 'https://salon.example.test/prices',
            })),
          },
          ...o,
        },
      });
    const [rose, lily] = [await add('Rose Salon', 4), await add('Lily Salon', 3)];
    const few = await add('Few Salon', 2);
    const spa = await add('Calm Spa', 5, { category: 'SPA' });
    const member = await add('Joined Salon', 5, { status: 'EXISTING_SALON' });
    const ids = async () =>
      body<SalonInfoCardDto[]>(await api('get', 'salon-info').expect(200)).map(
        (x) => x.id,
      );
    delete process.env.SALON_INFO_PAGES_ENABLED;
    await api('get', 'salon-info').expect(404);
    process.env.SALON_INFO_PAGES_ENABLED = 'true';
    // The pages do not need the customers' side, or a photo.
    process.env.SALON_REQUESTS_PUBLIC_ENABLED = 'false';
    try {
      const shown = await ids();
      expect(shown).toEqual(expect.arrayContaining([rose.id, lily.id]));
      for (const p of [few, spa, member]) expect(shown).not.toContain(p.id);
      const card = body<SalonInfoCardDto[]>(
        await api('get', 'salon-info').expect(200),
      ).find((x) => x.id === rose.id)!;
      expect(card.slug).toMatch(/^rose-salon-[a-z0-9-]*infoville-[0-9a-f]{8}$/);
      const res = await api('get', `salon-info/${card.slug}`).expect(200);
      const page = body<SalonInfoDto>(res);
      expect(page).toMatchObject({ services: 4, minPrice: 150 });
      expect(page.menu.map((m) => m.price)).toEqual([150, 151, 152, 153]);
      expect(page.others.map((o) => o.id)).toEqual([lily.id]);
      expect(res.text).not.toContain(rose.phone!.slice(-10));
      expect(res.text).not.toContain('salon.example.test');
      // An older name in the address still finds the salon; a wrong end does not.
      await api('get', `salon-info/old-name-${rose.id.slice(0, 8)}`).expect(200);
      await api('get', 'salon-info/rose-salon-00000000').expect(404);
      await api('get', 'salon-info/rose').expect(404);
      // The salon does not want its page: it is gone at once, and the team is told.
      await api('post', `salon-info/${card.slug}/remove`, undefined, {
        reason: null,
      }).expect(200);
      expect(await ids()).not.toContain(rose.id);
      await api('get', `salon-info/${card.slug}`).expect(404);
      const asked = await db.srListing.findUnique({
        where: { prospectId: rose.id },
      });
      expect(asked?.removalAskedAt).toBeTruthy();
      await api('get', 'salon-requests/salons?city=Infoville').expect(404);
    } finally {
      process.env.SALON_REQUESTS_PUBLIC_ENABLED = 'true';
      delete process.env.SALON_INFO_PAGES_ENABLED;
    }
  });

  it('counts visits from Google for each page, without the visitor, and only for the team', async () => {
    const path = `/salon-info/visit-${run}`;
    const chrome = 'Mozilla/5.0 (Linux; Android 14) Chrome/142.0 Mobile Safari/537.36';
    const visit = (o: object, agent = chrome) =>
      api('post', 'site-metrics/search-visits', undefined, {
        engine: 'GOOGLE',
        path,
        ...o,
      }).set('User-Agent', agent);
    await Promise.all([1, 2, 3].map(() => visit({}).expect(204)));
    await visit({ path: `${path}?q=secret#x` }).expect(204);
    await visit({ engine: 'GOOGLE_ADS' }).expect(204);
    await visit({}, 'Googlebot/2.1').expect(204);
    await visit({ path: `/dashboard/${run}` }).expect(204);
    await visit({ engine: 'ELSE' }).expect(400);
    await visit({ visitorId: 'x' }).expect(400);
    const rows = await db.searchVisit.findMany({
      where: { path: { contains: run } },
      orderBy: { engine: 'asc' },
    });
    expect(rows.map((r) => [r.engine, r.path, r.visits])).toEqual([
      ['GOOGLE', path, 4],
      ['GOOGLE_ADS', path, 1],
    ]);
    await api('get', 'site-metrics/search-visits').expect(401);
    await api('get', 'site-metrics/search-visits', 'ann').expect(403);
    const report = body<SearchVisitsDto>(
      await api('get', 'site-metrics/search-visits?days=7', 'boss').expect(200),
    );
    expect(report.byDay).toHaveLength(7);
    expect(report.today).toBeGreaterThanOrEqual(5);
    expect(report.week).toBe(report.total);
    expect(report.pages).toContainEqual({ path, visits: 5 });
  });

  it('counts the phones with the app, nothing else', async () => {
    const opened = (b: object) =>
      api('post', 'site-metrics/app-phones', undefined, b);
    const total = async () =>
      body<AppPhonesDto>(
        await api('get', 'site-metrics/app-phones', 'boss').expect(200),
      );
    const before = await total();
    await opened({ platform: 'android' }).expect(204);
    await opened({ platform: 'ios' }).expect(204);
    await opened({ platform: 'web' }).expect(400);
    await opened({ platform: 'ios', phone: 'x' }).expect(400);
    const after = await total();
    expect(after.android).toBe(before.android + 1);
    expect(after.ios).toBe(before.ios + 1);
    expect(after.today).toBe(before.today + 2);
    expect(after.byDay).toHaveLength(28);
    await api('get', 'site-metrics/app-phones').expect(401);
    await api('get', 'site-metrics/app-phones', 'ann').expect(403);
  });

  it('keeps the all-India list for admins and co-founders, and off every page for customers', async () => {
    const town = `Indiatown ${run}`;
    const state = `State ${run}`;
    const tail = String(Date.now()).slice(-7);
    const id: Record<string, string> = {};
    const add = async (name: string, n: number, o = {}) => {
      const s = await db.srIndiaSalon.create({
        data: {
          id: randomUUID(),
          name: `${name} Salon ${run}`,
          category: 'UNISEX_SALON',
          phone: `+9166${tail}${n}`,
          addressLine: `Shop ${n}, Main Road`,
          city: town,
          state,
          postalCode: '560001',
          lat: 14 + n * 0.01,
          lng: 95,
          batch: 'overture-test',
          ...o,
        },
      });
      id[name] = s.id;
    };
    await add('Coral', 1);
    await add('Amber', 2, { batch: 'osm-test' });
    await add('Ivory', 3, { postalCode: '560002' });
    await add('Olive', 4);
    const india = async (q: string) =>
      body<{ items: SalonDeskCheckDto[]; total: number }>(
        await api(
          'get',
          `admin/salon-desk/india?state=${encodeURIComponent(state)}${q}`,
          'boss',
        ).expect(200),
      );
    const desk = async (who: string) =>
      body<{ items: SalonDeskCheckDto[] }>(
        await api(
          'get',
          `admin/salon-desk/salons?status=LISTED&city=${encodeURIComponent(town)}`,
          who,
        ).expect(200),
      ).items.map((x) => x.name.split(' ')[0]);
    const send = (who: string, salon: string, file: Buffer) =>
      request(app.getHttpServer())
        .post(`/api/v1/admin/salon-desk/salons/${id[salon]}/photos`)
        .set('Authorization', `Bearer ${tok[who]}`)
        .field('source', 'SALON')
        .attach('photo', file, 'shop.jpg');
    const recorded = (who: string, salon: string, outcome = 'YES') =>
      api('post', `admin/salon-desk/salons/${id[salon]}/check`, who, {
        outcome,
      });

    // Nobody but an admin or a co-founder reads the list, not even the rest of the team.
    for (const path of ['admin/salon-desk/india', 'admin/salon-desk/india/states']) {
      await api('get', path).expect(401);
      for (const who of ['sales', 'viewer', 'owner', 'ann'])
        await api('get', path, who).expect(403);
    }
    for (const [who, allowed] of [
      ['boss', true],
      ['sales', false],
      ['viewer', false],
    ] as const)
      expect(
        body<SalonDeskDto>(await api('get', 'admin/salon-desk', who).expect(200))
          .allIndia,
      ).toBe(allowed);
    expect(
      body<SalonIndiaStateDto[]>(
        await api('get', 'admin/salon-desk/india/states', 'boss').expect(200),
      ),
    ).toContainEqual({ state, salons: 4 });
    expect(await india('')).toMatchObject({ total: 4 });
    expect((await india('&name=coral')).items).toMatchObject([
      { prospectId: id.Coral, teamOnly: true, live: false, status: 'TO_CHECK' },
    ]);
    expect((await india('&area=560002')).items[0].prospectId).toBe(id.Ivory);
    expect((await india('&page=2')).items).toEqual([]);

    // The rest of the team cannot reach such a salon by its id either, and nothing is moved.
    const shop = await sharp({
      create: { width: 900, height: 600, channels: 3, background: '#a03050' },
    })
      .jpeg()
      .toBuffer();
    await recorded('sales', 'Coral').expect(404);
    await send('sales', 'Coral', shop).expect(404);
    await recorded('viewer', 'Coral').expect(403);
    expect(await india('')).toMatchObject({ total: 4 });

    // Two people at once: one lead. It has all a customer page could ask for: a yes, prices and a photo.
    const both = await Promise.all([
      recorded('boss', 'Coral'),
      recorded('boss', 'Coral'),
    ]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    await send('boss', 'Coral', shop).expect(201);
    await send('boss', 'Amber', shop).expect(201);
    await recorded('boss', 'Amber').expect(200);
    await db.srService.createMany({
      data: ['Coral', 'Amber'].flatMap((n) =>
        Array.from({ length: 4 }, (_, i) => ({
          prospectId: id[n],
          name: `Haircut ${i}`,
          price: 150 + i,
          position: i,
          source: 'https://salon.example.test/prices',
        })),
      ),
    });
    expect(await india('')).toMatchObject({ total: 2 });
    const leads = await db.liProspect.findMany({
      where: { city: town },
      select: { id: true, sources: true, requestListing: true },
      orderBy: { name: 'asc' },
    });
    expect(leads).toMatchObject([
      { id: id.Amber, sources: ['OSM'], requestListing: { teamOnly: true } },
      { id: id.Coral, sources: ['OVERTURE'], requestListing: { teamOnly: true } },
    ]);
    expect((await desk('boss')).sort()).toEqual(['Amber', 'Coral']);
    expect(await desk('sales')).toEqual([]);
    expect(await desk('viewer')).toEqual([]);
    await recorded('sales', 'Coral').expect(404);

    // Customers and guests find neither the moved salons nor the ones still in the list.
    process.env.SALON_INFO_PAGES_ENABLED = 'true';
    try {
      for (const q of [
        `city=${encodeURIComponent(town)}`,
        `q=${encodeURIComponent('Coral Salon')}`,
        'lat=14&lng=95&limit=200',
      ]) {
        const seen = JSON.stringify(await listings(q));
        for (const n of ['Coral', 'Amber', 'Ivory', 'Olive'])
          expect(seen).not.toContain(`${n} Salon ${run}`);
      }
      const open = await Promise.all(
        ['salon-requests/cities', 'salon-info', 'cities'].map((p) =>
          api('get', p).expect(200),
        ),
      );
      for (const r of open) {
        expect(r.text).not.toContain(town);
        for (const x of Object.values(id)) expect(r.text).not.toContain(x);
      }
      for (const x of Object.values(id)) {
        await api('get', `salon-requests/salons/${x}`).expect(404);
        await api('get', `salon-requests/salons/${x}/photos`).expect(404);
        await api('get', `salon-info/coral-salon-${x.slice(0, 8)}`).expect(404);
        await api('post', 'salon-requests', 'ann', {
          listingId: x,
          service: 'Haircut',
          wantedAt: at(),
          customerName: 'Ann Testperson',
          customerPhone: '98765 43210',
        }).expect(404);
      }
    } finally {
      delete process.env.SALON_INFO_PAGES_ENABLED;
    }

    // A salon that has joined FastQue is not offered as a non-partner.
    const partners = await service.partnerPhones();
    partners.add(`66${tail}4`);
    const spy = jest.spyOn(service, 'partnerPhones').mockResolvedValue(partners);
    expect((await india('')).items.map((x) => x.prospectId)).toEqual([id.Ivory]);
    spy.mockRestore();
    await db.srIndiaSalon.deleteMany({ where: { state } });
  });

  it('hides a salon as soon as it joins FastQue', async () => {
    await db.liProspect.update({
      where: { id: lead.Alpha },
      data: { status: 'EXISTING_SALON' },
    });
    expect((await listings()).some((x) => x.name.startsWith('Alpha'))).toBe(
      false,
    );
  });
});
