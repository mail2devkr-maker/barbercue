import { createHmac, randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import {
  LEAD_DEFAULT_SETTINGS,
  LEAD_DEFAULT_WEIGHTS,
  leadEnquirySchema,
  Role,
  SessionAudience,
  UserStatus,
} from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { TokenService } from '../src/auth/services/token.service';
import { LiInboundService } from '../src/lead-intel/li-inbound.service';
import { LiAgentService } from '../src/lead-intel/li-agent.service';
import { LiProspectsService } from '../src/lead-intel/li-prospects.service';
import type { BusinessRecord } from '../src/lead-intel/sources/source-types';
import { RateLimitedError } from '../src/lead-intel/sources/source-types';
import { WebsiteSource } from '../src/lead-intel/sources/website.source';
import { GooglePlacesCheck } from '../src/lead-intel/sources/social.sources';
import { LeadIntelController } from '../src/lead-intel/lead-intel.controller';

process.env.JWT_ACCESS_SECRET ??= 'lead-e2e-only-jwt-secret';
process.env.TOTP_ENCRYPTION_KEY ??= 'lead-e2e-only-encryption-secret';

// Runs only against the disposable database made for it, never a shared one.
let disposable = false;
try {
  const u = new URL(process.env.DATABASE_URL ?? '');
  disposable =
    ['127.0.0.1', 'localhost'].includes(u.hostname) && u.pathname === '/li_ci';
} catch {
  disposable = false;
}
const maybe = disposable ? describe : describe.skip;
const run = randomUUID().slice(0, 6);
const digits = String(Date.now()).slice(-7);
const phone = (n: number) => `+9198${digits}${n}`;

/** Made-up listings: every salon in this file is synthetic. */
const listing = (
  n: number,
  o: Partial<BusinessRecord> = {},
): BusinessRecord => ({
  source: 'OVERTURE',
  externalId: `t-${run}-${n}`,
  url: null,
  license: 'CDLA-Permissive-2.0',
  name: `Testcut${n} ${run} Salon`,
  category: 'UNISEX_SALON',
  phones: [phone(n)],
  email: null,
  website: null,
  socials: [],
  addressLine: `Shop ${n}, Sector ${n}`,
  locality: `Sector ${n}`,
  city: `Leadville ${run}`,
  state: 'Uttar Pradesh',
  postalCode: null,
  lat: 12 + n * 0.01,
  lng: 95,
  operatingStatus: 'OPEN',
  existence: 0.8,
  data: {},
  ...o,
});

maybe('Lead Intelligence (real AppModule, disposable PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let agent: LiAgentService;
  let prospects: LiProspectsService;
  const tok: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const api = (method: 'get' | 'post' | 'put', path: string, who?: string) => {
    const r = request(app.getHttpServer())[method](
      `/api/v1/admin/lead-intelligence/${path}`,
    );
    if (who) r.set('Authorization', `Bearer ${tok[who]}`);
    return r;
  };
  const open = (method: 'get' | 'post', path: string) =>
    request(app.getHttpServer())[method](`/api/v1/lead-intel/${path}`);
  const byName = (n: string) =>
    prisma.liProspect.findFirstOrThrow({
      where: { name: { startsWith: `${n} ${run}` } },
    });
  const feed = (blocks: BusinessRecord[][], fail?: () => void) => {
    agent.overture = {
      forget: () => undefined,
      latestRelease: () => Promise.resolve(`r-${run}`),
      read: async function* (
        _r: string,
        _a: unknown,
        m: { requests: number },
        from = 0,
      ) {
        for (let b = from; b < blocks.length; b++) {
          m.requests += 1;
          if (b === 1) fail?.();
          yield { block: b, blocks: blocks.length, records: blocks[b] };
        }
      },
    } as never;
  };

  beforeAll(async () => {
    Object.assign(process.env, {
      LEAD_INTEL_ENABLED: 'true',
      LEAD_INTEL_ENQUIRY_ENABLED: 'true',
      LEAD_INTEL_HASH_KEY: 'lead-e2e-only-hash-key',
      LEAD_INTEL_ADS_ENABLED: 'true',
      LEAD_INTEL_META_APP_SECRET: 'e2e-app-secret',
      LEAD_INTEL_META_VERIFY_TOKEN: 'e2e-verify',
      LEAD_INTEL_META_PAGE_TOKEN: 'e2e-page',
      LEAD_INTEL_GOOGLE_LEAD_KEY: 'e2e-google',
    });
    for (const k of [
      'LEAD_INTEL_SCHEDULER_ENABLED',
      'LEAD_INTEL_AI_ENABLED',
      'LEAD_INTEL_META_ADS_TOKEN',
    ])
      delete process.env[k];
    const ref = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = ref.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    prisma = app.get(PrismaService);
    agent = app.get(LiAgentService);
    prospects = app.get(LiProspectsService);
    // The test drives the agent itself; its timer stays out of the way.
    (agent as unknown as { busy: boolean }).busy = true;
    await app.init();
    await prisma.liRun.deleteMany({});
    await prisma.liConfig.deleteMany({});
    await prisma.liArea.updateMany({ data: { enabled: false } });
    const tokens = app.get(TokenService);
    const user = async (
      label: string,
      roles: Role[],
      audience: SessionAudience,
    ) => {
      const u = await prisma.user.create({
        data: {
          email: `li-${run}-${label}@example.test`,
          status: UserStatus.ACTIVE,
          roles: { create: roles.map((role) => ({ role })) },
        },
      });
      ids[label] = u.id;
      tok[label] = tokens.signAccessToken(u.id, roles, audience);
    };
    await user('admin', [Role.PLATFORM_ADMIN], SessionAudience.ADMIN);
    await user('sales', [Role.SALES_ADMIN], SessionAudience.ADMIN);
    await user('viewer', [Role.PLATFORM_VIEWER], SessionAudience.ADMIN);
    await user('field', [Role.CUSTOMER], SessionAudience.CUSTOMER);
    await user('owner', [Role.SALON_OWNER], SessionAudience.STAFF);
    await user('customer', [Role.CUSTOMER], SessionAudience.CUSTOMER);
  });
  afterAll(async () => {
    await app?.close();
  });

  it('is closed to everyone else, and to staff beyond their own permission', async () => {
    await api('get', 'leads').expect(401);
    await api('get', 'leads', 'owner').expect(403);
    await api('get', 'leads', 'customer').expect(403);
    await api('get', 'leads', 'viewer').expect(200);
    await api('post', 'runs', 'viewer').send({}).expect(403);
    await api('put', 'pause', 'sales').send({ paused: true }).expect(403);
    await api('put', 'settings', 'sales')
      .send(LEAD_DEFAULT_SETTINGS)
      .expect(403);
    await api('get', 'leads/export.csv', 'sales').expect(403);
    expect((await api('get', 'me', 'sales').expect(200)).body.can).toEqual({
      view: true,
      manage: true,
      configure: false,
      export: false,
    });
  });

  it('answers 404 while the feature is off', async () => {
    process.env.LEAD_INTEL_ENABLED = 'false';
    await api('get', 'leads', 'admin').expect(404);
    await open('post', 'enquiry')
      .send({
        ownerName: 'A',
        salonName: 'B',
        phone: '9812345678',
        city: 'X',
        consent: true,
      })
      .expect(404);
    process.env.LEAD_INTEL_ENABLED = 'true';
  });

  it('adds a city without code, runs, keeps FastQue salons aside and asks about doubtful twins', async () => {
    const city = await prisma.city.create({
      data: {
        name: `Leadville ${run}`,
        slug: `leadville-${run}`,
        countryCode: 'IN',
        state: 'Uttar Pradesh',
        country: 'India',
      },
    });
    ids.salon = (
      await prisma.salon.create({
        data: {
          ownerUserId: ids.owner,
          name: `Already Here ${run}`,
          slug: `already-${run}`,
          cityId: city.id,
          addressLine: 'x',
          status: 'ACTIVE',
          phone: phone(3),
        },
      })
    ).id;
    const area = {
      name: `Leadville ${run}`,
      city: `Leadville ${run}`,
      state: 'Uttar Pradesh',
      lat: 12.03,
      lng: 95,
      radiusKm: 10,
      enabled: true,
      frequency: 'DAILY',
      hourIst: 6,
    };
    ids.area = (
      await api('post', 'areas', 'admin').send(area).expect(201)
    ).body.id;
    await api('post', 'areas', 'admin').send(area).expect(409);
    feed([
      [
        listing(1, { website: 'https://testcut-one.example.com/' }),
        listing(2),
        listing(3),
      ],
      [
        listing(4),
        listing(1, {
          externalId: `t-${run}-1b`,
          name: `TESTCUT1 ${run} Unisex Saloon`,
        }),
        listing(2, { externalId: `t-${run}-2b`, name: `Otherbrand ${run}` }),
        listing(5, { operatingStatus: 'CLOSED' }),
      ],
    ]);
    agent.website = new WebsiteSource((u) =>
      Promise.resolve({
        status: u.endsWith('robots.txt') ? 404 : 200,
        url: u,
        bytes: 5,
        body: '<a href="mailto:hi@testcut-one.example.com">x</a><p>Asha Verma, Founder</p>',
      }),
    );
    const r = (await api('post', 'runs', 'sales').send({}).expect(201)).body;
    expect(r.tasks.map((t: { source: string }) => t.source)).toEqual([
      'OVERTURE',
      'WEBSITE',
      'UPKEEP',
    ]);
    await api('post', 'runs', 'sales').send({}).expect(409);
    await agent.work();
    const done = await prisma.liRun.findUniqueOrThrow({
      where: { id: r.id },
      include: { tasks: { orderBy: { position: 'asc' } } },
    });
    expect(done.status).toBe('COMPLETED');
    expect(done.tasks[0].counts).toMatchObject({
      found: 7,
      created: 4,
      existingSalons: 1,
      duplicates: 1,
      toReview: 1,
      closed: 1,
    });
    const one = await byName('Testcut1');
    expect(one).toMatchObject({
      ownerName: 'Asha Verma',
      ownerStatus: 'PROBABLE_OWNER',
      email: 'hi@testcut-one.example.com',
      onlineBooking: false,
      intentLevel: 'GENERAL',
      status: 'NEW',
    });
    expect(one.score).toBeLessThan(60);
    expect(await byName('Testcut3')).toMatchObject({
      status: 'EXISTING_SALON',
      matchedSalonId: ids.salon,
    });
  });

  it('skips a map release it has already read, and reads it again on request', async () => {
    const again = async (force: boolean) => {
      const r = (
        await api('post', 'runs', 'admin')
          .send({ sources: ['OVERTURE'], force })
          .expect(201)
      ).body;
      await agent.work();
      return prisma.liRunTask.findFirstOrThrow({
        where: { runId: r.id, source: 'OVERTURE' },
      });
    };
    expect(await again(false)).toMatchObject({ status: 'SKIPPED' });
    const before = await prisma.liProspect.count();
    expect((await again(true)).counts).toMatchObject({ created: 0 });
    expect(await prisma.liProspect.count()).toBe(before);
  });

  it('retries after a failure from where it stopped, waits when asked to slow down, and can be cancelled', async () => {
    let boom = true;
    feed([[listing(6)], [listing(7)]], () => {
      if (boom) throw new RateLimitedError(3_600_000);
    });
    const r = (
      await api('post', 'runs', 'admin')
        .send({ sources: ['OVERTURE'], force: true })
        .expect(201)
    ).body;
    await agent.work();
    const t = await prisma.liRunTask.findFirstOrThrow({
      where: { runId: r.id, source: 'OVERTURE' },
    });
    expect(t).toMatchObject({
      status: 'RETRY',
      attempts: 1,
      checkpoint: { block: 1 },
    });
    expect(t.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 3_500_000);
    boom = false;
    await prisma.liRunTask.update({
      where: { id: t.id },
      data: { nextAttemptAt: new Date() },
    });
    await agent.work();
    expect(
      await prisma.liRun.findUnique({ where: { id: r.id } }),
    ).toMatchObject({ status: 'COMPLETED' });
    await byName('Testcut7');

    const c = (
      await api('post', 'runs', 'admin')
        .send({ sources: ['OVERTURE'], force: true })
        .expect(201)
    ).body;
    await api('post', `runs/${c.id}/cancel`, 'sales').expect(200);
    await agent.work();
    expect(
      await prisma.liRun.findUnique({ where: { id: c.id } }),
    ).toMatchObject({ status: 'CANCELLED' });
  });

  it('starts by itself at the planned time once, and not while paused', async () => {
    process.env.LEAD_INTEL_SCHEDULER_ENABLED = 'true';
    const due = new Date(Date.now() - 1000);
    await prisma.liArea.update({
      where: { id: ids.area },
      data: { nextRunAt: due },
    });
    await api('put', 'pause', 'admin')
      .send({ paused: true, reason: 'test' })
      .expect(200);
    const n = await prisma.liRun.count();
    await agent.step();
    expect(await prisma.liRun.count()).toBe(n);
    await api('post', 'runs', 'admin').send({}).expect(423);
    await api('put', 'pause', 'admin').send({ paused: false }).expect(200);
    await Promise.all([agent.step(), agent.step()]);
    expect(await prisma.liRun.count({ where: { trigger: 'SCHEDULE' } })).toBe(
      1,
    );
    expect(
      (
        await prisma.liArea.findUniqueOrThrow({ where: { id: ids.area } })
      ).nextRunAt!.getTime(),
    ).toBeGreaterThan(Date.now());
    await agent.work();
    delete process.env.LEAD_INTEL_SCHEDULER_ENABLED;
  });

  it("keeps a person's correction and never verifies an owner without proof", async () => {
    const p = await byName('Testcut1');
    await api('put', `leads/${p.id}`, 'sales')
      .send({ ownerStatus: 'VERIFIED_OWNER' })
      .expect(400);
    await api('put', `leads/${p.id}`, 'viewer')
      .send({ ownerName: 'X' })
      .expect(403);
    const r = await api('put', `leads/${p.id}`, 'sales')
      .send({
        ownerStatus: 'VERIFIED_OWNER',
        ownerProof: 'Met at the shop',
        ownerName: 'Asha V',
      })
      .expect(200);
    expect(r.body.score).toBeGreaterThan(p.score);
    await prospects.ingest(
      [
        listing(1, {
          ownerName: 'Somebody Else',
          ownerStatus: 'PROBABLE_OWNER',
        }),
      ],
      null,
    );
    expect(await byName('Testcut1')).toMatchObject({
      ownerName: 'Asha V',
      ownerStatus: 'VERIFIED_OWNER',
    });
  });

  it('merges a doubtful pair and can take it back completely', async () => {
    const d = (await api('get', 'duplicates', 'sales').expect(200)).body.find(
      (x: { a: { name: string }; b: { name: string } }) =>
        `${x.a.name}${x.b.name}`.includes(`Otherbrand ${run}`),
    );
    const facts = () =>
      prisma.liProspect.findMany({
        where: { id: { in: [d.a.id, d.b.id] } },
        orderBy: { id: 'asc' },
        select: {
          id: true,
          status: true,
          phone: true,
          otherPhones: true,
          sources: true,
          socials: true,
          mergedIntoId: true,
          _count: { select: { evidence: true } },
        },
      });
    const before = await facts();
    await api('post', `duplicates/${d.id}`, 'sales')
      .send({ decision: 'MERGE' })
      .expect(200);
    const gone = (await facts()).find((x) => x.status === 'MERGED')!;
    expect(gone._count.evidence).toBe(0);
    await api('post', `leads/${gone.id}/undo-merge`, 'sales').expect(200);
    expect(await facts()).toEqual(before);
    expect(
      await prisma.liDuplicate.findUnique({ where: { id: d.id } }),
    ).toMatchObject({ status: 'KEPT' });
  });

  it('lists, filters, ranks and exports', async () => {
    const q = `q=${run}&limit=5&sort=fit`;
    const l = (await api('get', `leads?${q}`, 'viewer').expect(200)).body;
    expect(l.items.length).toBeGreaterThan(3);
    expect(
      l.items.every((x: { status: string }) =>
        ['NEW', 'REVIEWED', 'IN_CRM'].includes(x.status),
      ),
    ).toBe(true);
    expect(
      (
        await api(
          'get',
          `leads?q=${run}&ownerStatus=VERIFIED_OWNER`,
          'viewer',
        ).expect(200)
      ).body.total,
    ).toBe(1);
    expect(
      (await api('get', `leads/map?q=${run}`, 'viewer').expect(200)).body.points
        .length,
    ).toBe(l.total);
    expect(
      (await api('get', `leads/places?q=${run}`, 'viewer').expect(200)).body
        .cities[0],
    ).toMatchObject({ name: `Leadville ${run}` });
    await api('get', 'leads?sort=hack', 'viewer').expect(400);
    await prisma.liProspect.updateMany({
      where: { name: { startsWith: `Testcut2 ${run}` } },
      data: { ownerName: '=HYPERLINK("http://x")' },
    });
    const csv = (
      await api('get', `leads/export.csv?q=${run}`, 'admin').expect(200)
    ).text;
    expect(csv).toContain(`Testcut1 ${run}`);
    expect(csv).not.toMatch(/(^|,)"?=HYPERLINK/m);
    const x = await api('get', `leads/export.xlsx?q=${run}`, 'admin')
      .buffer(true)
      .parse((res, cb) => {
        const b: Buffer[] = [];
        res.on('data', (c: Buffer) => b.push(c));
        res.on('end', () => cb(null, Buffer.concat(b)));
      })
      .expect(200);
    expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK');
    expect(
      await prisma.liEvent.count({
        where: { type: 'EXPORT', actorUserId: ids.admin },
      }),
    ).toBe(2);
    await api('get', 'overview', 'viewer').expect(200);
    await api('get', 'monitoring', 'viewer').expect(200);
    await api('get', 'quality', 'viewer').expect(200);
    await api('get', 'keywords', 'viewer')
      .expect(200)
      .expect((r) => expect(r.body.length).toBeGreaterThanOrEqual(300));
    await api('get', 'settings', 'viewer')
      .expect(200)
      .expect((r) =>
        expect(
          r.body.sources.find(
            (s: { source: string }) => s.source === 'YOUTUBE',
          ),
        ).toMatchObject({ connected: false, enabled: false }),
      );
  });

  it('labels a pasted post, joins it to a lead and refuses job seekers', async () => {
    const p = await byName('Testcut4');
    const url = 'https://example.com/post/1';
    expect(
      (
        await api('post', 'signals', 'sales')
          .send({ text: 'I am a barber looking for a job in Noida', url })
          .expect(201)
      ).body,
    ).toMatchObject({ saved: false });
    await api('post', 'signals', 'sales')
      .send({ text: 'mera salon hai', url: 'javascript:alert(1)' })
      .expect(400);
    const s = (
      await api('post', 'signals', 'sales')
        .send({
          text: 'Mera salon hai lekin customers bahut kam aa rahe hain. Koi solution batao.',
          url,
          prospectId: p.id,
        })
        .expect(201)
    ).body;
    expect(s.signal).toMatchObject({
      role: 'OWNER',
      level: 'EXPLICIT',
      needs: ['CUSTOMERS'],
    });
    const d = (await api('get', `leads/${p.id}`, 'viewer').expect(200)).body;
    expect(d.score).toBeGreaterThan(p.score);
    expect(d).toMatchObject({
      intentLevel: 'EXPLICIT',
      ownerStatus: 'SELF_DECLARED_OWNER',
    });
    expect(d.pitch).not.toContain('asked FastQue');
    await api('post', `signals/${s.signal.id}/dismiss`, 'sales').expect(200);
    expect(
      (await api('get', `leads/${p.id}`, 'viewer').expect(200)).body
        .intentLevel,
    ).toBe('GENERAL');
  });

  it('takes an enquiry with consent once, and only that counts as confirmed interest', async () => {
    const form = {
      ownerName: 'Ravi',
      salonName: `Formcut ${run}`,
      phone: phone(8),
      city: `Leadville ${run}`,
      challenge: 'Too much waiting on Sunday',
      needs: ['WAITING'],
      consent: true,
    };
    await open('post', 'enquiry')
      .send({ ...form, consent: false })
      .expect(400);
    await open('post', 'enquiry')
      .send({ ...form, website: 'http://spam' })
      .expect(200);
    expect(
      await prisma.liInbound.count({
        where: { source: 'ENQUIRY', prospect: { phone: phone(8) } },
      }),
    ).toBe(0);
    const a = await open('post', 'enquiry').send(form).expect(200);
    await open('post', 'enquiry').send(form).expect(200);
    expect(a.body).toEqual({ ok: true });
    const p = await byName('Formcut');
    expect(p).toMatchObject({
      intentLevel: 'CONFIRMED',
      ownerStatus: 'SELF_DECLARED_OWNER',
    });
    expect(p.score).toBeGreaterThanOrEqual(80);
    expect(
      await prisma.liInbound.findMany({ where: { prospectId: p.id } }),
    ).toHaveLength(1);
    await expect(
      prisma.liSignal.create({
        data: {
          source: 'YOUTUBE',
          externalId: `x-${run}`,
          text: 'x',
          role: 'OWNER',
          roleConfidence: 0.5,
          strength: 0.5,
          level: 'CONFIRMED',
          classifier: 'x',
          expiresAt: new Date(),
        },
      }),
    ).rejects.toThrow();
  });

  it('accepts ad forms only with a valid signature or key', async () => {
    await open(
      'get',
      'meta-webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1',
    ).expect(403);
    await open(
      'get',
      'meta-webhook?hub.mode=subscribe&hub.verify_token=e2e-verify&hub.challenge=123',
    ).expect(200, '123');
    const body = JSON.stringify({
      entry: [{ changes: [{ field: 'leadgen', value: { leadgen_id: '1' } }] }],
    });
    await open('post', 'meta-webhook')
      .set('Content-Type', 'application/json')
      .set('x-hub-signature-256', 'sha256=bad')
      .send(body)
      .expect(401);
    await open('post', 'meta-webhook')
      .set('Content-Type', 'application/json')
      .set(
        'x-hub-signature-256',
        `sha256=${createHmac('sha256', 'e2e-app-secret').update(body).digest('hex')}`,
      )
      .send(body)
      .expect(200, { received: 0 });
    const g = {
      google_key: 'e2e-google',
      lead_id: `g-${run}`,
      campaign_id: Number(digits),
      user_column_data: [
        { column_id: 'FULL_NAME', string_value: 'Meena' },
        { column_id: 'PHONE_NUMBER', string_value: phone(9) },
        { column_id: 'CITY', string_value: `Leadville ${run}` },
      ],
    };
    await open('post', 'google-lead-form')
      .send({ ...g, google_key: 'no' })
      .expect(401);
    await open('post', 'google-lead-form')
      .send({ ...g, is_test: true })
      .expect(200);
    expect(
      await prisma.liInbound.count({ where: { externalId: `g-${run}` } }),
    ).toBe(0);
    await open('post', 'google-lead-form').send(g).expect(200);
    expect(
      (await api('get', 'campaigns', 'viewer').expect(200)).body.rows.find(
        (r: { campaign: string }) => r.campaign === String(Number(digits)),
      ),
    ).toMatchObject({
      source: 'GOOGLE_LEAD_FORM',
      leads: 1,
      spend: null,
      costPerLead: null,
    });
  });

  it('gives a lead to sales once, reads the result back and learns from feedback', async () => {
    const emp = await prisma.employeeProfile.create({
      data: {
        userId: ids.field,
        employeeCode: `LI-${run}`,
        fullName: 'Synthetic Seller',
      },
    });
    const lead = await byName('Testcut6');
    const give = () =>
      api('post', 'leads/bulk', 'sales')
        .send({ action: 'assign', ids: [lead.id], employeeId: emp.id })
        .expect(200);
    expect((await give()).body).toMatchObject({ done: 1, problems: [] });
    await give();
    expect(
      await prisma.employeeCrmLead.count({
        where: { employeeProfileId: emp.id },
      }),
    ).toBe(1);
    const { crmLeadId } = await byName('Testcut6');
    expect(
      (
        await api(
          'get',
          `leads?q=${run}&employeeId=${emp.id}`,
          'viewer',
        ).expect(200)
      ).body.items[0],
    ).toMatchObject({
      id: lead.id,
      assignedTo: 'Synthetic Seller',
      status: 'IN_CRM',
    });
    await prisma.employeeCrmLead.update({
      where: { id: crmLeadId! },
      data: { status: 'INTERESTED' },
    });
    expect(await prospects.syncCrm()).toMatchObject({ outcomes: 1 });
    expect(await prospects.syncCrm()).toMatchObject({ outcomes: 0 });
    const p = await byName('Testcut7');
    await api('post', `leads/${p.id}/feedback`, 'viewer')
      .send({ outcome: 'INTERESTED' })
      .expect(403);
    await api('post', `leads/${p.id}/feedback`, 'sales')
      .send({ outcome: 'NOT_SALON_OWNER' })
      .expect(200);
    expect(
      await prisma.liFeedback.findFirst({ where: { prospectId: p.id } }),
    ).toMatchObject({ score: p.score, scoreVersion: p.scoreVersion });
    await api('post', 'leads/bulk', 'sales')
      .send({ action: 'reject', ids: [p.id], reason: 'Not a salon' })
      .expect(200, { done: 1, skipped: 0, problems: [] });
    expect(
      await prisma.liProspect.findUnique({ where: { id: p.id } }),
    ).toMatchObject({ status: 'REJECTED', rejectReason: 'Not a salon' });
  });

  it('does not use a new scoring version that was never tested, unless an admin accepts that', async () => {
    const weights = { ...LEAD_DEFAULT_WEIGHTS, buying: 25, contact: 15 };
    await api('post', 'scoring', 'sales')
      .send({ weights, note: 'more contact' })
      .expect(403);
    await api('post', 'scoring', 'admin')
      .send({ weights: { ...weights, geo: 9 }, note: 'x' })
      .expect(400);
    const v = (
      await api('post', 'scoring', 'admin')
        .send({ weights, note: 'more contact' })
        .expect(201)
    ).body.version;
    await api('post', `scoring/${v}/activate`, 'admin').send({}).expect(409);
    await api('post', `scoring/${v}/activate`, 'admin')
      .send({ acceptUntested: true })
      .expect(200);
    expect(
      await prisma.liScoreModel.count({ where: { status: 'ACTIVE' } }),
    ).toBe(1);
    const old = await prisma.liScoreModel.findFirstOrThrow({
      where: { version: 1 },
    });
    await api('post', `scoring/${old.version}/activate`, 'admin')
      .send({ acceptUntested: true })
      .expect(200);
  });

  it('makes no paid call without a key, a switch and a budget', async () => {
    const p = await byName('Testcut4');
    await api('post', `leads/${p.id}/google-check`, 'sales').expect(503);
    let calls = 0;
    app.get(LeadIntelController).places = Object.assign(
      new GooglePlacesCheck((() => {
        calls += 1;
        return Promise.resolve(
          new Response(
            JSON.stringify({
              places: [{ id: 'g1', displayName: { text: 'G Name' } }],
            }),
          ),
        );
      }) as never),
      {},
    );
    Object.assign(process.env, {
      GOOGLE_PLACES_API_KEY: 'e2e',
      LEAD_INTEL_GOOGLE_PLACES_USD_PER_1000: '35',
    });
    const settings = {
      ...LEAD_DEFAULT_SETTINGS,
      sources: {
        ...LEAD_DEFAULT_SETTINGS.sources,
        GOOGLE_PLACES: {
          enabled: true,
          dailyRequests: 5,
          minHoursBetweenRuns: 0,
        },
      },
    };
    await api('put', 'settings', 'admin').send(settings).expect(200);
    await api('post', `leads/${p.id}/google-check`, 'sales').expect(402);
    expect(calls).toBe(0);
    await api('put', 'settings', 'admin')
      .send({ ...settings, dailyBudgetUsd: 1, monthlyBudgetUsd: 1 })
      .expect(200);
    await api('post', `leads/${p.id}/google-check`, 'sales')
      .expect(200)
      .expect((r) => expect(r.body.matches[0].name).toBe('G Name'));
    expect(calls).toBe(1);
    expect(
      JSON.stringify(
        await prisma.liProspect.findUnique({
          where: { id: p.id },
          include: { evidence: true },
        }),
      ),
    ).not.toContain('G Name');
    delete process.env.GOOGLE_PLACES_API_KEY;
    await api('put', 'settings', 'admin')
      .send(LEAD_DEFAULT_SETTINGS)
      .expect(200);
  });

  it('imports a permitted list, and only with the promise that it may be used', async () => {
    const file = Buffer.from(
      `Salon name,Phone,City,Owner name\nListcut ${run},${phone(0)},Leadville ${run},Neha\n,123,,\n`,
    );
    await api('post', 'import', 'admin')
      .field('sourceName', 'Test list')
      .attach('file', file, 'l.csv')
      .expect(400);
    const r = (
      await api('post', 'import', 'admin')
        .field('sourceName', 'Test list')
        .field('mayUse', 'true')
        .attach('file', file, 'l.csv')
        .expect(201)
    ).body;
    expect(r).toMatchObject({ created: 1, rejected: 1 });
    expect(await byName('Listcut')).toMatchObject({
      ownerName: 'Neha',
      ownerStatus: 'PROBABLE_OWNER',
    });
  });

  it('forgets a business for good', async () => {
    const p = await byName('Testcut4');
    await api('post', `leads/${p.id}/erase`, 'sales')
      .send({ reason: 'asked' })
      .expect(403);
    await api('post', `leads/${p.id}/erase`, 'admin')
      .send({ reason: 'Owner asked by phone' })
      .expect(200);
    expect(
      await prisma.liProspect.findUnique({ where: { id: p.id } }),
    ).toBeNull();
    const { counts } = await prospects.ingest(
      [listing(4), listing(4, { externalId: 'other', name: 'New name' })],
      null,
    );
    expect(counts).toMatchObject({ created: 0, rejected: 2 });
    expect(JSON.stringify(await prisma.liSuppression.findMany())).not.toContain(
      phone(4).slice(3),
    );
    // A form with that number is kept for a person to check; the agent itself still leaves it alone.
    const kept = await prisma.liSuppression.count();
    // Straight to the service: the public route allows only five forms a minute.
    await app.get(LiInboundService).enquiry(
      leadEnquirySchema.parse({
        ownerName: 'Synthetic Owner',
        salonName: `Backagain ${run}`,
        phone: phone(4),
        city: 'Noida',
        needs: [],
        consent: true,
      }),
    );
    const back = await byName('Backagain');
    expect(
      await prisma.liSignal.findFirst({ where: { prospectId: back.id } }),
    ).toMatchObject({ needsReview: true });
    expect(await prisma.liSuppression.count()).toBe(kept);
  });

  it('keeps its history unchangeable', async () => {
    await expect(
      prisma.liEvent.updateMany({ data: { summary: 'x' } }),
    ).rejects.toThrow();
    await expect(prisma.liEvent.deleteMany({})).rejects.toThrow();
  });
});
