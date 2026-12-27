import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { Role, SessionAudience, UserStatus } from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { TokenService } from '../src/auth/services/token.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { PAY_GATEWAY } from '../src/pay/gateway/pay-gateway';
import { SimulatorPayGateway } from '../src/pay/gateway/simulator.gateway';
import { ServiceCompletedHook } from '../src/queue/service-completed.hook';
import { TipReconcileService } from '../src/tips/tip-reconcile.service';

/**
 * FastQue Digital Tips end to end on a DISPOSABLE database (localhost, name ending in _e2e), with
 * the local payment simulator: no provider is contacted and no money moves.
 */
process.env.JWT_ACCESS_SECRET ??= 'tips-e2e-only-jwt-secret-not-production';
process.env.OTP_HASH_SECRET ??= 'tips-e2e-only-otp-secret-not-production';
process.env.TOTP_ENCRYPTION_KEY ??= 'tips-e2e-only-enc-secret-not-production';
process.env.PAY_PROVIDER = 'simulator';
process.env.PAY_SIMULATOR_SECRET ??= 'tips-e2e-simulator-checkout-secret';
process.env.PAY_SIMULATOR_WEBHOOK_SECRET ??= 'tips-e2e-simulator-webhook-secret';
process.env.PAY_RECONCILE_INTERVAL_SECONDS = '0';
process.env.TIPS_RECONCILE = 'false';
process.env.TIPS_ENABLED = 'false';

let disposable = false;
try {
  const u = new URL(process.env.DATABASE_URL ?? '');
  disposable = ['127.0.0.1', 'localhost'].includes(u.hostname) && u.pathname.endsWith('_e2e');
} catch {
  disposable = false;
}
const maybe = disposable ? describe : describe.skip;

maybe('FastQue Digital Tips (real AppModule, simulator provider, disposable PostgreSQL)', () => {
  let app: INestApplication<App>;
  let db: PrismaService;
  let sim: SimulatorPayGateway;
  const run = randomUUID().slice(0, 6);
  const t: Record<string, string> = {};
  const uid: Record<string, string> = {};
  const staff: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let token = 0;

  const api = (m: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, who?: string | null, body?: object, headers: Record<string, string> = {}) => {
    let r = request(app.getHttpServer())[m](`/api/v1/${path}`);
    if (who) r = r.set('Authorization', `Bearer ${t[who]}`);
    for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
    return body === undefined ? r : r.send(body);
  };
  const flags = (on: boolean, route = true) => {
    process.env.TIPS_ENABLED = on ? 'true' : 'false';
    process.env.PAY_ENABLED = on ? 'true' : 'false';
    process.env.PAY_PURPOSES = on ? 'ALL' : '';
    process.env.PAY_ROUTE_ENABLED = on && route ? 'true' : 'false';
  };
  const config = (patch: object = {}) =>
    api('put', 'admin/tips/config', 'admin', { enabled: true, providerEnabled: true, directUpiEnabled: true, combinedCheckoutEnabled: true, minPaise: 1000, maxPaise: 500000, suggestedPaise: [2000, 5000, 10000, 20000], tipWindowDays: 60, ...patch }).expect(200);

  async function user(label: string, roles: Role[], audience: SessionAudience) {
    const u = await db.user.create({ data: { email: `tips-${run}-${label}@example.test`, status: UserStatus.ACTIVE, emailVerifiedAt: new Date() } });
    uid[label] = u.id;
    t[label] = app.get(TokenService).signAccessToken(u.id, roles, audience);
  }

  /** A completed visit. `by` null = closed without anybody recorded. */
  async function visit(o: { by: string | null; who?: string | null; services?: string[]; booking?: boolean; bill?: number; salon?: string; daysAgo?: number }) {
    const salonId = o.salon ?? ids.salon;
    const services = o.services ?? ['haircut'];
    const at = new Date(Date.now() - (o.daysAgo ?? 0) * 86_400_000);
    const customerId = o.who === undefined ? uid.cust : o.who ? uid[o.who] : null;
    let bookingId: string | null = null;
    if (o.booking) {
      bookingId = (await db.booking.create({ data: { salonId, customerId, ...(customerId ? {} : { guestName: 'Walk-in' }), serviceId: ids[services[0]], source: 'WEB', slotStart: new Date(at.getTime() - 3_600_000), slotEnd: at, status: 'COMPLETED', idempotencyKey: randomUUID() } as never })).id;
    }
    const q = await db.queueEntry.create({
      data: { salonId, source: o.booking ? 'APPOINTMENT' : 'WALK_IN', tokenNumber: ++token, customerId, ...(customerId ? {} : { contactName: 'Walk-in' }), bookingId, serviceId: ids[services[0]], status: 'COMPLETED', serviceCompletedAt: at } as never,
    });
    for (const s of services.slice(1)) await db.queueEntryAddOn.create({ data: { queueEntryId: q.id, serviceId: ids[s], name: s, price: '700.00', durationMinutes: 30 } as never });
    let sessionId = '';
    if (o.by) sessionId = (await db.serviceSession.create({ data: { queueEntryId: q.id, staffId: staff[o.by], chairId: ids.chair, serviceId: ids[services[0]], status: 'COMPLETED', startedAt: at, endedAt: at } as never })).id;
    let invoiceId = '';
    if (o.bill) {
      invoiceId = (
        await db.invoice.create({
          data: { salonId, sequence: token, number: `T-${run}-${token}`, sourceType: 'QUEUE_ENTRY', queueEntryId: q.id, bookingId, customerId, currency: 'INR', subtotal: (o.bill / 100).toFixed(2), total: (o.bill / 100).toFixed(2), sellerLegalName: 'Tip Salon', serviceDate: at, issuedByUserId: uid.owner } as never,
        })
      ).id;
    }
    return { queueEntryId: q.id, bookingId, invoiceId, sessionId };
  }

  const tipFor = (name: string, amountPaise: number, more: object = {}) => ({ allocations: [{ staffId: staff[name], amountPaise }], ...more });
  const create = (who: string, source: object, tip: object, key: string = randomUUID(), channel = 'DASHBOARD') => api('post', 'tips/me/orders', who, { source, channel, tip }, { 'Idempotency-Key': key });
  const pay = (who: string, intentId: string, outcome = 'SUCCESS', webhooks = true) => api('post', `pay/simulator/intents/${intentId}/checkout${webhooks ? '' : '?webhooks=none'}`, who, { outcome, method: 'upi' });
  const deliver = (w: { rawBody: Buffer; headers: Record<string, string> }) => {
    let r = request(app.getHttpServer()).post('/api/v1/pay/webhooks/simulator').set('Content-Type', 'application/json');
    for (const [k, v] of Object.entries(w.headers)) r = r.set(k, v);
    return r.send(w.rawBody.toString('utf8'));
  };
  /** Creates and pays a tip; returns the order. */
  async function tipped(name: string, amountPaise: number, o: { who?: string; more?: object; services?: string[] } = {}) {
    const v = await visit({ by: name, who: o.who, services: o.services });
    const c = await create(o.who ?? 'cust', { queueEntryId: v.queueEntryId }, tipFor(name, amountPaise, o.more)).expect(201);
    await pay(o.who ?? 'cust', c.body.checkout.intentId).expect(200);
    const order = await db.tipOrder.findUniqueOrThrow({ where: { id: c.body.order.id }, include: { allocations: { include: { settlement: true, ledger: true } } } });
    return { v, order, a: order.allocations[0], intentId: c.body.checkout.intentId as string };
  }
  const allocation = (id: string) => db.tipAllocation.findUniqueOrThrow({ where: { id }, include: { settlement: true, ledger: { orderBy: { createdAt: 'asc' } } } });
  const dashboard = async (who: string) => (await api('get', `tips/staff/${ids.salon}/dashboard`, who).expect(200)).body;
  async function account(name: string, vpa: string, provider: string | null) {
    const r = await api('post', `tips/staff/${ids.salon}/account/destinations`, name, { holderName: `${name} Kumar`, vpa }).expect(201);
    const id = r.body.waiting.id as string;
    await api('post', `admin/tips/destinations/${id}/decision`, 'admin', { action: 'VERIFY', ...(provider ? { providerAccountId: provider } : {}) }).expect(200);
    return id;
  }

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    db = app.get(PrismaService);
    sim = app.get(PAY_GATEWAY);
    const { ThrottlerGuard } = await import('@nestjs/throttler');
    jest.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
    await db.tipPlatformConfig.deleteMany();

    const city = await db.city.create({ data: { name: `Tipville ${run}`, slug: `tips-${run}`, countryCode: 'IN', state: 'Delhi', country: 'India' } });
    await user('owner', [Role.SALON_OWNER], SessionAudience.STAFF);
    await user('owner2', [Role.SALON_OWNER], SessionAudience.STAFF);
    for (const [key, who] of [['salon', 'owner'], ['salon2', 'owner2']] as const) {
      const s = await db.salon.create({ data: { ownerUserId: uid[who], name: `Tip ${key} ${run}`, slug: `tip-${key}-${run}`, cityId: city.id, addressLine: '1 Test Road', status: 'ACTIVE', timezone: 'Asia/Kolkata', currency: 'INR' } });
      ids[key] = s.id;
      await db.userRole.create({ data: { userId: uid[who], role: Role.SALON_OWNER, salonId: s.id } });
    }
    ids.haircut = (await db.service.create({ data: { salonId: ids.salon, name: 'Haircut', price: '300.00', durationMinutes: 30 } })).id;
    ids.facial = (await db.service.create({ data: { salonId: ids.salon, name: 'Facial', price: '700.00', durationMinutes: 30 } })).id;
    ids.chair = (await db.chair.create({ data: { salonId: ids.salon, label: 'C1' } })).id;
    for (const name of ['rahul', 'priya', 'amit', 'other']) {
      const salonId = name === 'other' ? ids.salon2 : ids.salon;
      await user(name, [Role.SALON_STAFF], SessionAudience.STAFF);
      await db.userRole.create({ data: { userId: uid[name], role: Role.SALON_STAFF, salonId } });
      staff[name] = (await db.salonStaff.create({ data: { salonId, userId: uid[name], displayName: name, roleInSalon: 'BARBER', status: 'ACTIVE' } })).id;
    }
    await user('cust', [Role.CUSTOMER], SessionAudience.CUSTOMER);
    await user('cust2', [Role.CUSTOMER], SessionAudience.CUSTOMER);
    await db.userProfile.create({ data: { userId: uid.cust, displayName: 'Meera' } });
    for (const [label, role] of [['admin', Role.PLATFORM_ADMIN], ['cofounder', Role.CO_FOUNDER], ['viewer', Role.PLATFORM_VIEWER]] as const) {
      await user(label, [role], SessionAudience.ADMIN);
      await db.userRole.create({ data: { userId: uid[label], role } });
    }
  }, 120_000);

  afterAll(async () => {
    flags(false);
    await app?.close();
  });

  it('does not exist while TIPS_ENABLED is off, and writes nothing', async () => {
    flags(false);
    expect((await api('get', 'tips/config').expect(200)).body).toEqual({ enabled: false });
    const v = await visit({ by: 'rahul' });
    for (const [m, path, who] of [['get', `tips/me/visit?queueEntryId=${v.queueEntryId}`, 'cust'], ['get', `tips/staff/${ids.salon}/dashboard`, 'rahul'], ['get', `tips/salons/${ids.salon}/dashboard`, 'owner'], ['get', 'admin/tips/overview', 'admin']] as const)
      expect((await api(m, path, who).expect(404)).body.error.code).toBe('TIPS_DISABLED');
    app.get(ServiceCompletedHook).notify({ salonId: ids.salon, queueEntryId: v.queueEntryId, sessionId: v.sessionId, actorUserId: uid.rahul });
    await new Promise((r) => setTimeout(r, 200));
    expect(await db.tipVisit.count({ where: { salonId: ids.salon } })).toBe(0);
  });

  it('needs every switch: platform, salon opened by FastQue, owner, staff member, verified account', async () => {
    flags(true);
    const v = await visit({ by: 'rahul' });
    const look = async () => (await api('get', `tips/me/visit?queueEntryId=${v.queueEntryId}`, 'cust').expect(200)).body;
    expect((await look()).unavailableReason).toMatch(/does not take/);
    await api('put', 'admin/tips/config', 'cofounder', {}).expect(403);
    await config();
    await api('patch', `tips/salons/${ids.salon}/settings`, 'owner', { enabled: true }).expect(409); // FastQue opens it first
    await api('put', `admin/tips/salons/${ids.salon}`, 'viewer', { allowed: true }).expect(403);
    await api('put', `admin/tips/salons/${ids.salon}`, 'admin', { allowed: true }).expect(200);
    await api('patch', `tips/salons/${ids.salon}/settings`, 'owner2', { enabled: true }).expect(403);
    await api('patch', `tips/salons/${ids.salon}/settings`, 'rahul', { enabled: true }).expect(403);
    await api('patch', `tips/salons/${ids.salon}/settings`, 'owner', { enabled: true }).expect(200);
    expect(await look()).toMatchObject({ unavailableReason: null, people: [{ name: 'rahul', canReceive: false }] });

    await api('put', `tips/staff/${ids.salon}/account`, 'rahul', { enabled: true }).expect(200);
    expect((await look()).people[0].canReceive).toBe(false); // no verified account yet
    ids.rahulDest = await account('rahul', 'rahul@okaxis', 'acc_RAHUL00001');
    expect(await look()).toMatchObject({ people: [{ staffId: staff.rahul, name: 'rahul', services: ['Haircut'], canReceive: true, methods: ['PROVIDER', 'DIRECT_UPI'] }], suggestedPaise: [2000, 5000, 10000, 20000] });
    for (const n of ['priya', 'amit']) await api('put', `tips/staff/${ids.salon}/account`, n, { enabled: true }).expect(200);
    await account('priya', 'priya@okhdfc', 'acc_PRIYA00001');
    await account('amit', 'amit@ybl', null);
    // Without split payments FastQue would be holding staff money, so tracked tips disappear.
    flags(true, false);
    expect((await look()).people[0].methods).toEqual(['DIRECT_UPI']);
    flags(true);
  });

  it('dashboard channel: the right person is paid once, however often the events arrive', async () => {
    const before = await dashboard('rahul');
    const v = await visit({ by: 'rahul', booking: true, services: ['haircut'] });
    const list = await api('post', 'tips/me/eligible', 'cust', { bookingIds: [v.bookingId] }).expect(200);
    expect(list.body).toEqual([{ bookingId: v.bookingId, queueEntryId: v.queueEntryId, canTip: true, tippedPaise: 0, names: ['rahul'] }]);
    const key = randomUUID();
    const c = await create('cust', { bookingId: v.bookingId }, tipFor('rahul', 5000, { message: 'Excellent service!' }), key).expect(201);
    expect(c.body.checkout).toMatchObject({ amountPaise: 5000, currency: 'INR' });
    // The same request again is the same order and the same payment.
    const again = await create('cust', { bookingId: v.bookingId }, tipFor('rahul', 5000), key).expect(201);
    expect(again.body.order.id).toBe(c.body.order.id);
    expect(again.body.checkout.intentId).toBe(c.body.checkout.intentId);
    await create('cust', { bookingId: v.bookingId }, tipFor('rahul', 9000), key).expect(409);
    expect((await dashboard('rahul')).lifetime).toEqual(before.lifetime); // not paid yet
    // Bypassing the tips screen: nobody else may pay or read this order.
    await api('get', `tips/me/orders/${c.body.order.id}`, 'cust2').expect(404);
    await api('post', 'pay/intents', 'cust2', { purpose: 'STAFF_TIP', referenceId: c.body.order.id, kind: 'FULL' }, { 'Idempotency-Key': randomUUID() }).expect(404);

    const intent = await db.payIntent.findUniqueOrThrow({ where: { id: c.body.checkout.intentId } });
    expect(intent).toMatchObject({ payeeType: 'SALON_STAFF', payeeId: null, salonId: null, commissionPaise: 0, discountPaise: 0 });
    const s = sim.simulateCheckout(intent.providerOrderId, 'SUCCESS', 'upi');
    // Out of order and twice, then the browser's answer on top.
    for (const w of [...s.webhooks].reverse()) await deliver(w);
    for (const w of s.webhooks) await deliver(w);
    await Promise.all([api('post', `tips/me/orders/${c.body.order.id}/verify`, 'cust', s.handler!).expect(200), api('post', `tips/me/orders/${c.body.order.id}/verify`, 'cust', s.handler!).expect(200)]);

    const o = await db.tipOrder.findUniqueOrThrow({ where: { id: c.body.order.id }, include: { allocations: { include: { ledger: true, settlement: { include: { destination: true } } } } } });
    expect(o).toMatchObject({ status: 'CONFIRMED', channel: 'DASHBOARD', totalPaise: 5000 });
    expect(o.allocations).toHaveLength(1);
    expect(o.allocations[0]).toMatchObject({ staffId: staff.rahul, amountPaise: 5000, paymentStatus: 'CONFIRMED', settlementStatus: 'PROCESSING' });
    expect(o.allocations[0].ledger).toHaveLength(1);
    expect(sim.transfersOf(o.providerPaymentId!)).toEqual([expect.objectContaining({ recipient: 'acc_RAHUL00001', amountPaise: 5000 })]);
    expect((await dashboard('rahul')).lifetime).toEqual({ paise: before.lifetime.paise + 5000, count: before.lifetime.count + 1 });
    // One notice each, and it says what for.
    const n = await db.notification.findMany({ where: { userId: uid.rahul, type: 'tip.received' } });
    expect(n).toHaveLength(1);
    expect(JSON.stringify(n[0].payload)).toContain('You received a ₹50 tip for your haircut service. Great work!');
    expect(await db.notification.count({ where: { userId: uid.cust, type: 'tip.paid' } })).toBe(1);

    // Confirmed is not settled until the provider says so.
    expect((await dashboard('rahul')).settled.paise).toBe(0);
    await deliver(sim.settleTransfer(o.allocations[0].settlement!.providerTransferId!));
    expect(await allocation(o.allocations[0].id)).toMatchObject({ settlementStatus: 'SETTLED', settlement: { status: 'SETTLED', utr: expect.stringMatching(/^SIMUTR/) } });
    expect((await dashboard('rahul')).settled).toEqual({ paise: 5000, count: 1 });
    const mine = await api('get', 'tips/me/orders', 'cust').expect(200);
    expect(mine.body.items[0]).toMatchObject({ id: o.id, status: 'CONFIRMED', message: 'Excellent service!', allocations: [{ staffName: 'rahul', amountPaise: 5000 }] });
    expect((await api('post', 'tips/me/eligible', 'cust2', { bookingIds: [v.bookingId] })).body).toEqual([]);
    expect((await api('get', `tips/me/orders/${o.id}/receipt.pdf`, 'cust').expect(200)).headers['content-type']).toContain('pdf');
    await api('get', `tips/me/orders/${o.id}/receipt.pdf`, 'cust2').expect(404);
  });

  it('several people: exact split, only those who served, one transfer each', async () => {
    const v = await visit({ by: 'rahul', services: ['haircut', 'facial'] });
    // The salon says that Priya did the facial.
    const shop = await api('get', `tips/salons/${ids.salon}/visit?queueEntryId=${v.queueEntryId}`, 'owner').expect(200);
    const facial = shop.body.lines.find((l: { serviceName: string }) => /facial/i.test(l.serviceName));
    await api('put', `tips/salons/${ids.salon}/visit/services/${facial.id}/staff`, 'owner', { staffId: staff.priya }).expect(400); // needs a reason
    await api('put', `tips/salons/${ids.salon}/visit/services/${facial.id}/staff`, 'owner', { staffId: staff.priya, reason: 'Priya did the facial' }).expect(204);
    const view = await api('get', `tips/me/visit?queueEntryId=${v.queueEntryId}`, 'cust').expect(200);
    expect(view.body.people.map((p: { name: string; servicePaise: number }) => [p.name, p.servicePaise])).toEqual([['rahul', 30000], ['priya', 70000]]);

    // Amit did not serve this customer, nor did someone from another salon.
    for (const n of ['amit', 'other']) expect((await create('cust', { queueEntryId: v.queueEntryId }, tipFor(n, 5000)).expect(409)).body.error.code).toBe('TIP_NOT_ELIGIBLE');

    const c = await create('cust', { queueEntryId: v.queueEntryId }, { splitMode: 'BY_SERVICE_VALUE', totalPaise: 10001, staffIds: [staff.rahul, staff.priya] }).expect(201);
    expect(c.body.order.allocations.map((a: { amountPaise: number }) => a.amountPaise)).toEqual([7001, 3000]); // Priya, Rahul
    await pay('cust', c.body.checkout.intentId).expect(200);
    const o = await db.tipOrder.findUniqueOrThrow({ where: { id: c.body.order.id } });
    expect(sim.transfersOf(o.providerPaymentId!).map((x) => [x.recipient, x.amountPaise]).sort()).toEqual([['acc_PRIYA00001', 7001], ['acc_RAHUL00001', 3000]]);
    // Once tipped, the record of who did the work is closed.
    const now = await api('get', `tips/salons/${ids.salon}/visit?queueEntryId=${v.queueEntryId}`, 'owner').expect(200);
    await api('put', `tips/salons/${ids.salon}/visit/services/${now.body.lines[0].id}/staff`, 'owner', { staffId: staff.amit, reason: 'x reason' }).expect(409);
  });

  it('invoice QR: a guest pays through the link; the link shows nothing private and cannot be guessed', async () => {
    const v = await visit({ by: 'priya', who: null, bill: 70000 });
    await api('get', `tips/salons/${ids.salon}/link?invoiceId=${v.invoiceId}`, 'owner2').expect(403);
    const l = await api('get', `tips/salons/${ids.salon}/link?invoiceId=${v.invoiceId}`, 'priya').expect(200);
    const link = (l.body.link.url as string).split('#')[1];
    expect(l.body.link).toMatchObject({ names: ['priya'] });
    expect(l.body.link.url).toMatch(/\/tip#[A-Za-z0-9_-]{22}$/);
    // The same QR every time the bill is printed.
    expect((await api('get', `tips/salons/${ids.salon}/link?queueEntryId=${v.queueEntryId}`, 'owner').expect(200)).body.link.url).toBe(l.body.link.url);
    for (const bad of [`${link.slice(0, -1)}${link.endsWith('A') ? 'B' : 'A'}`, 'x', v.queueEntryId]) expect((await api('post', 'tips/guest/visit', null, { link: bad }).expect(404)).body.error.code).toBe('TIP_LINK_INVALID');
    const view = await api('post', 'tips/guest/visit', null, { link }).expect(200);
    expect(view.body).toMatchObject({ people: [{ name: 'priya', canReceive: true }], signedIn: false, history: [] });
    expect(JSON.stringify(view.body)).not.toMatch(/okhdfc|acc_PRIYA|vpa|phone/i);

    const c = await api('post', 'tips/guest/orders', null, { link, tip: tipFor('priya', 2000, { displayName: 'Asha' }) }, { 'Idempotency-Key': randomUUID() }).expect(201);
    const key = { 'x-tip-key': c.body.accessKey as string };
    await api('get', `tips/guest/orders/${c.body.order.id}`).expect(404);
    await api('get', `tips/guest/orders/${c.body.order.id}`, null, undefined, { 'x-tip-key': 'wrong' }).expect(404);
    await api('get', `tips/me/orders/${c.body.order.id}`, 'cust').expect(404);
    // A signed-in customer cannot take over a guest's payment.
    await api('get', `pay/intents/${c.body.checkout.intentId}`, 'cust').expect(404);
    await api('post', `tips/simulator/guest-orders/${c.body.order.id}/checkout`, null, { outcome: 'SUCCESS', method: 'upi' }, key).expect(200);
    expect((await api('get', `tips/guest/orders/${c.body.order.id}`, null, undefined, key).expect(200)).body).toMatchObject({ status: 'CONFIRMED', channel: 'INVOICE_QR' });
    const rows = await api('get', `tips/staff/${ids.salon}/transactions`, 'priya').expect(200);
    expect(rows.body.items[0]).toMatchObject({ customerName: 'Asha', channel: 'INVOICE_QR', amountPaise: 2000 });

    // Expired and switched-off links stop working.
    await db.tipLink.updateMany({ where: { token: link }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await api('post', 'tips/guest/visit', null, { link }).expect(410)).body.error.code).toBe('TIP_LINK_EXPIRED');
    const next = await api('post', `tips/salons/${ids.salon}/link/revoke?queueEntryId=${v.queueEntryId}`, 'owner', { replace: true }).expect(200);
    await api('post', 'tips/guest/visit', null, { link }).expect(404);
    await api('post', 'tips/guest/visit', null, { link: next.body.url.split('#')[1] }).expect(200);
    expect((await api('get', `dashboard/salons/${ids.salon}/invoices/${v.invoiceId}/pdf`, 'owner').expect(200)).headers['content-type']).toContain('pdf');
  });

  it('bill payment: bill and tip in one payment stay two separate things', async () => {
    await api('put', 'admin/pay/linked-accounts', 'admin', { payeeType: 'SALON', payeeId: ids.salon, providerAccountId: 'acc_SIMSALON0001' }).expect(200);
    const linked = await db.payLinkedAccount.findFirstOrThrow({ where: { payeeId: ids.salon } });
    if (linked.status !== 'ACTIVE') await db.payLinkedAccount.update({ where: { id: linked.id }, data: { status: 'ACTIVE' } });
    await db.salonPaymentPolicy.create({ data: { salonId: ids.salon, prepaymentRequirement: 'NONE', gatewayEnabled: true } as never });
    const v = await visit({ by: 'rahul', bill: 30000 });
    const view = await api('get', `tips/me/visit?invoiceId=${v.invoiceId}`, 'cust').expect(200);
    expect(view.body.bill).toEqual({ duePaise: 30000 });
    const c = await create('cust', { invoiceId: v.invoiceId }, tipFor('rahul', 5000, { includeBill: true }), randomUUID(), 'CHECKOUT').expect(201);
    expect(c.body.checkout.amountPaise).toBe(35000);
    await pay('cust', c.body.checkout.intentId).expect(200);
    const o = await db.tipOrder.findUniqueOrThrow({ where: { id: c.body.order.id }, include: { allocations: true } });
    expect(o).toMatchObject({ totalPaise: 5000, billPaise: 30000, billAppliedPaise: 30000, channel: 'CHECKOUT' });
    // The invoice shows the bill and nothing of the tip.
    const paid = await db.invoicePayment.findMany({ where: { invoiceId: v.invoiceId } });
    expect(paid.map((p) => p.amount.toString())).toEqual(['300']);
    expect(await db.invoice.findUniqueOrThrow({ where: { id: v.invoiceId } }).then((i) => i.total.toString())).toBe('300');
    expect(sim.transfersOf(o.providerPaymentId!).map((x) => [x.recipient, x.amountPaise]).sort()).toEqual([['acc_RAHUL00001', 5000], ['acc_SIMSALON0001', 30000]]);
    // Salon payment totals know the bill only through the invoice; the tip is nowhere in them.
    const summary = await api('get', `owner/pay/salons/${ids.salon}/summary`, 'owner').expect(200);
    expect(JSON.stringify(summary.body)).not.toContain('35000');

    // Settled at the counter meanwhile: only the bill part goes back.
    const v2 = await visit({ by: 'rahul', bill: 40000 });
    const c2 = await create('cust', { invoiceId: v2.invoiceId }, tipFor('rahul', 6000, { includeBill: true }), randomUUID(), 'CHECKOUT').expect(201);
    await db.invoicePayment.create({ data: { invoiceId: v2.invoiceId, salonId: ids.salon, kind: 'PAYMENT', method: 'CASH', amount: '400.00', recordedByUserId: uid.owner } });
    await pay('cust', c2.body.checkout.intentId).expect(200);
    const o2 = await db.tipOrder.findUniqueOrThrow({ where: { id: c2.body.order.id }, include: { allocations: true } });
    expect(o2).toMatchObject({ status: 'CONFIRMED', billAppliedPaise: 0 });
    expect(o2.allocations[0]).toMatchObject({ refundedPaise: 0, paymentStatus: 'CONFIRMED' });
    expect(await db.payRefund.findMany({ where: { intentId: o2.payIntentId! }, select: { amountPaise: true } })).toEqual([{ amountPaise: 40000 }]);
    expect(await db.invoicePayment.count({ where: { invoiceId: v2.invoiceId } })).toBe(1);
  });

  it('a failed tip changes neither the bill nor the earnings, and can be tried again', async () => {
    const v = await visit({ by: 'rahul', bill: 30000 });
    await db.invoicePayment.create({ data: { invoiceId: v.invoiceId, salonId: ids.salon, kind: 'PAYMENT', method: 'UPI', amount: '300.00', recordedByUserId: uid.owner } });
    const before = await dashboard('rahul');
    const c = await create('cust', { invoiceId: v.invoiceId }, tipFor('rahul', 5000), randomUUID(), 'CHECKOUT').expect(201);
    await pay('cust', c.body.checkout.intentId, 'FAILURE').expect(200);
    expect((await api('get', `tips/me/orders/${c.body.order.id}`, 'cust').expect(200)).body.status).toBe('FAILED');
    expect((await dashboard('rahul')).lifetime).toEqual(before.lifetime);
    expect((await dashboard('rahul')).failed.count).toBe(before.failed.count + 1);
    expect(await db.invoicePayment.count({ where: { invoiceId: v.invoiceId } })).toBe(1);
    const r = await api('post', `tips/me/orders/${c.body.order.id}/retry`, 'cust').expect(200);
    await pay('cust', r.body.checkout.intentId).expect(200);
    expect((await dashboard('rahul')).lifetime.paise).toBe(before.lifetime.paise + 5000);
  });

  it('phone app: one order is handed to the web page with a short-lived key that opens nothing else', async () => {
    const v = await visit({ by: 'rahul' });
    const c = await create('cust', { queueEntryId: v.queueEntryId }, tipFor('rahul', 3000)).expect(201);
    const id = c.body.order.id as string;
    expect(c.body.accessKey).toBeNull();
    await api('post', `tips/me/orders/${id}/web-pay`, 'cust2', {}).expect(404);
    const { url } = (await api('post', `tips/me/orders/${id}/web-pay`, 'cust', {}).expect(200)).body as { url: string };
    const [, kind, orderId, key] = /#(pay):([^:]+):(.+)$/.exec(url)!;
    expect([kind, orderId]).toEqual(['pay', id]);
    const h = { 'x-tip-key': key };
    // Not for another order, not after its half hour, not without it.
    const other = await create('cust2', { queueEntryId: (await visit({ by: 'rahul', who: 'cust2' })).queueEntryId }, tipFor('rahul', 3000)).expect(201);
    await api('get', `tips/guest/orders/${other.body.order.id}`, null, undefined, h).expect(404);
    await api('get', `tips/guest/orders/${id}`).expect(404);
    await api('get', `tips/guest/orders/${id}`, null, undefined, { 'x-tip-key': `${Date.now() + 9e6}.${key.split('.')[1]}` }).expect(404);
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 31 * 60_000);
    await api('get', `tips/guest/orders/${id}`, null, undefined, h).expect(404);
    now.mockRestore();
    // The web page pays it as the same customer, who finds it in their own list.
    await api('post', `tips/guest/orders/${id}/retry`, null, {}, h).expect(200);
    await api('post', `tips/simulator/guest-orders/${id}/checkout`, null, { outcome: 'SUCCESS', method: 'upi' }, h).expect(200);
    expect((await api('get', `tips/me/orders/${id}`, 'cust').expect(200)).body.status).toBe('CONFIRMED');
    await api('post', `tips/me/orders/${id}/web-pay`, 'cust', {}).expect(409);
  });

  it('a second tip needs a clear yes, and a cancelled one is not an earning', async () => {
    const { v } = await tipped('rahul', 2000);
    const src = { queueEntryId: v.queueEntryId };
    expect((await create('cust', src, tipFor('rahul', 2000)).expect(409)).body.error.code).toBe('TIP_DUPLICATE');
    const c = await create('cust', src, tipFor('rahul', 2000, { additional: true })).expect(201);
    const x = await api('post', `tips/me/orders/${c.body.order.id}/cancel`, 'cust').expect(200);
    expect(x.body.status).toBe('CANCELLED');
    expect((await api('get', `tips/me/visit?queueEntryId=${v.queueEntryId}`, 'cust')).body.people[0].alreadyTippedPaise).toBe(2000);
  });

  it('two payments for one tip: the second one is given back in full', async () => {
    const v = await visit({ by: 'rahul' });
    const c = await create('cust', { queueEntryId: v.queueEntryId }, tipFor('rahul', 3000)).expect(201);
    const first = await db.payIntent.findUniqueOrThrow({ where: { id: c.body.checkout.intentId } });
    await db.payIntent.update({ where: { id: first.id }, data: { expiresAt: new Date(Date.now() - 1000), status: 'EXPIRED' } });
    const r = await api('post', `tips/me/orders/${c.body.order.id}/retry`, 'cust').expect(200);
    expect(r.body.checkout.intentId).not.toBe(first.id);
    await pay('cust', r.body.checkout.intentId).expect(200);
    for (const w of sim.simulateCheckout(first.providerOrderId, 'SUCCESS', 'upi').webhooks) await deliver(w);
    const o = await db.tipOrder.findUniqueOrThrow({ where: { id: c.body.order.id }, include: { allocations: { include: { ledger: true } } } });
    expect(o).toMatchObject({ status: 'CONFIRMED', payIntentId: r.body.checkout.intentId });
    expect(o.allocations[0].ledger).toHaveLength(1);
    expect(o.allocations[0].refundedPaise).toBe(0);
    expect(await db.payRefund.findMany({ where: { intentId: first.id }, select: { amountPaise: true, reason: true } })).toEqual([{ amountPaise: 3000, reason: 'DUPLICATE' }]);
  });

  it('direct UPI is never called confirmed, whoever says so', async () => {
    const v = await visit({ by: 'amit' });
    const src = { queueEntryId: v.queueEntryId };
    expect((await create('cust', src, tipFor('amit', 5000)).expect(409)).body.error.code).toBe('TIP_STAFF_NOT_READY'); // no provider account
    const c = await create('cust', src, tipFor('amit', 5000, { method: 'DIRECT_UPI' })).expect(201);
    expect(c.body.checkout).toBeNull();
    expect(c.body.order.upiUri).toContain('pa=amit%40ybl');
    expect(c.body.order.upiUri).toContain('am=50.00');
    const r = await api('post', `tips/me/orders/${c.body.order.id}/report`, 'cust', { utr: '412345678901' }).expect(200);
    expect(r.body.status).toBe('UNVERIFIED');
    const a = await db.tipAllocation.findFirstOrThrow({ where: { orderId: c.body.order.id } });
    await api('post', `tips/staff/${ids.salon}/transactions/${a.id}/acknowledge`, 'rahul', { received: true }).expect(404);
    await api('post', `tips/staff/${ids.salon}/transactions/${a.id}/acknowledge`, 'amit', { received: true }).expect(204);
    expect(await dashboard('amit')).toMatchObject({ lifetime: { paise: 0 }, settled: { paise: 0 }, unverified: { paise: 5000, count: 1 } });
    await expect(db.tipOrder.update({ where: { id: c.body.order.id }, data: { confirmedAt: new Date() } })).rejects.toThrow();
  });

  it('staff see only their own tips; an anonymous customer stays anonymous', async () => {
    const { a, order } = await tipped('priya', 4000, { more: { anonymous: true, message: 'Thank you' } });
    const mine = await api('get', `tips/staff/${ids.salon}/transactions?q=${order.reference}`, 'priya').expect(200);
    expect(mine.body.items).toHaveLength(1);
    expect(mine.body.items[0]).toMatchObject({ id: a.id, customerName: null, bookingId: null, invoiceNumber: null, message: 'Thank you' });
    expect(JSON.stringify(mine.body)).not.toMatch(/Meera/);
    expect(mine.body.items[0]).not.toHaveProperty('customerId');
    expect((await api('get', `tips/staff/${ids.salon}/transactions?q=${order.reference}`, 'rahul').expect(200)).body.items).toHaveLength(0);
    await api('get', `tips/staff/${ids.salon}/dashboard`, 'other').expect(404);
    await api('get', `tips/staff/${ids.salon2}/dashboard`, 'priya').expect(404);
    await api('get', `tips/staff/${ids.salon}/dashboard`, 'cust').expect(404);
    await api('get', `tips/staff/${ids.salon}/dashboard`, 'owner').expect(404);
    await api('get', 'admin/tips/overview', 'priya').expect(403);
    await api('get', 'admin/tips/transactions', 'owner').expect(403);
    const csv = await api('get', `tips/staff/${ids.salon}/statement.csv`, 'priya').buffer(true).parse((res, cb) => { let s = ''; res.on('data', (d) => (s += d)); res.on('end', () => cb(null, s)); }).expect(200);
    expect(csv.body).toContain(order.reference);
    expect(csv.body.split('\r\n').find((l: string) => l.includes(order.reference))).toContain('Not shown');
    const pdf = await api('get', `tips/staff/${ids.salon}/statement.pdf`, 'priya').buffer(true).parse((res, cb) => { const b: Buffer[] = []; res.on('data', (d) => b.push(d)); res.on('end', () => cb(null, Buffer.concat(b))); }).expect(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('owners cannot point tips at themselves, and see no account details', async () => {
    const p = await api('post', `tips/salons/${ids.salon}/staff/${staff.rahul}/destination`, 'owner', { holderName: 'Owner Person', vpa: 'owner@okaxis' }).expect(201);
    expect(p.body).toMatchObject({ awaitingStaffConfirmation: true, status: 'PENDING' });
    // Not used, and FastQue cannot verify it before Rahul agrees.
    await api('post', `admin/tips/destinations/${p.body.id}/decision`, 'admin', { action: 'VERIFY' }).expect(409);
    await api('post', `tips/staff/${ids.salon}/account/destinations/${p.body.id}/confirm`, 'priya', { accept: true }).expect(404);
    const { a } = await tipped('rahul', 2000);
    expect(a.destinationId).toBe(ids.rahulDest);
    await api('post', `tips/staff/${ids.salon}/account/destinations/${p.body.id}/confirm`, 'rahul', { accept: false }).expect(200);
    await api('post', `tips/salons/${ids.salon2}/staff/${staff.rahul}/destination`, 'owner2', { holderName: 'X Y', vpa: 'x@okaxis' }).expect(404);
    const d = await api('get', `tips/salons/${ids.salon}/dashboard`, 'owner').expect(200);
    expect(d.body.confirmed.paise).toBeGreaterThan(0);
    expect(d.body.staff.map((s: { name: string }) => s.name)).toEqual(['amit', 'priya', 'rahul']);
    expect(JSON.stringify(d.body)).not.toMatch(/okaxis|okhdfc|ybl|acc_|•/);
    await api('get', `tips/salons/${ids.salon}/dashboard`, 'owner2').expect(403);
    await api('get', `tips/salons/${ids.salon}/dashboard`, 'rahul').expect(403);
    // Account details are versions: neither edit nor delete is possible, even in the database.
    await expect(db.tipDestination.update({ where: { id: ids.rahulDest }, data: { holderName: 'Someone Else' } })).rejects.toThrow();
    await expect(db.tipDestination.delete({ where: { id: ids.rahulDest } })).rejects.toThrow();
    const stored = await db.tipDestination.findUniqueOrThrow({ where: { id: ids.rahulDest } });
    expect(JSON.stringify(stored)).not.toContain('rahul@okaxis');
  });

  it('nobody recorded: no guess, no tip, until the shop says who it was', async () => {
    const v = await visit({ by: null });
    const view = await api('get', `tips/me/visit?queueEntryId=${v.queueEntryId}`, 'cust').expect(200);
    expect(view.body).toMatchObject({ people: [], unassignedServices: ['Haircut'] });
    const shop = await api('get', `tips/salons/${ids.salon}/visit?queueEntryId=${v.queueEntryId}`, 'owner').expect(200);
    await api('put', `tips/salons/${ids.salon}/visit/services/${shop.body.lines[0].id}/staff`, 'priya', { staffId: staff.priya }).expect(403);
    await api('put', `tips/salons/${ids.salon}/visit/services/${shop.body.lines[0].id}/staff`, 'owner', { staffId: staff.other }).expect(404);
    await api('put', `tips/salons/${ids.salon}/visit/services/${shop.body.lines[0].id}/staff`, 'owner', { staffId: staff.rahul }).expect(204);
    expect((await api('get', `tips/me/visit?queueEntryId=${v.queueEntryId}`, 'cust')).body.people[0].name).toBe('rahul');
    // Too old to tip, and someone else's visit.
    const old = await visit({ by: 'rahul', daysAgo: 61 });
    expect((await api('get', `tips/me/visit?queueEntryId=${old.queueEntryId}`, 'cust').expect(200)).body.unavailableReason).toMatch(/too long ago/);
    await create('cust', { queueEntryId: old.queueEntryId }, tipFor('rahul', 2000)).expect(409);
    await api('get', `tips/me/visit?queueEntryId=${v.queueEntryId}`, 'cust2').expect(404);
  });

  it('amounts are checked on the server', async () => {
    const v = await visit({ by: 'rahul' });
    for (const amount of [500, 500001]) await create('cust', { queueEntryId: v.queueEntryId }, tipFor('rahul', amount)).expect(400);
    await api('post', 'tips/me/orders', 'cust', { source: { queueEntryId: v.queueEntryId }, tip: tipFor('rahul', 5000) }).expect(400); // no Idempotency-Key
    await create('cust', { queueEntryId: v.queueEntryId }, { ...tipFor('rahul', 5000), destinationId: 'x', vpa: 'evil@bank' }).expect(201).then(async (r) => {
      const a = await db.tipAllocation.findFirstOrThrow({ where: { orderId: r.body.order.id } });
      expect(a.destinationId).toBe(ids.rahulDest);
    });
  });

  it('refund before and after settlement: another admin decides, the books follow, the salon is not involved', async () => {
    const { a, order } = await tipped('priya', 10000);
    const before = await dashboard('priya');
    await api('post', `admin/tips/allocations/${a.id}/refund`, 'owner', {}).expect(403);
    await api('post', `pay/intents/${order.payIntentId}/refunds`, 'cust', { reason: 'CUSTOMER_REQUEST' }).expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
    await api('post', `admin/tips/allocations/${a.id}/refund`, 'admin', { amountPaise: 10001 }).expect(409);
    const r = await api('post', `admin/tips/allocations/${a.id}/refund`, 'admin', { amountPaise: 4000 }).expect(201);
    await api('post', `admin/tips/allocations/${a.id}/refund`, 'admin', { amountPaise: 6001 }).expect(409); // 4000 already asked for
    await api('post', `admin/pay/refunds/${r.body.refundId}/decision`, 'admin', { action: 'APPROVE' }).expect((x) => expect(x.status).toBeGreaterThanOrEqual(400));
    await api('post', `admin/pay/refunds/${r.body.refundId}/decision`, 'cofounder', { action: 'APPROVE' }).expect((x) => expect(x.status).toBeLessThan(300));
    const pr = await db.payRefund.findUniqueOrThrow({ where: { id: r.body.refundId } });
    if (pr.status !== 'PROCESSED') await deliver(sim.settleRefund(pr.providerRefundId!, 'processed'));
    const after = await allocation(a.id);
    expect(after).toMatchObject({ refundedPaise: 4000, paymentStatus: 'PARTIALLY_REFUNDED', settlement: { reversedPaise: 4000 } });
    expect(after.ledger.map((l) => [l.kind, l.amountPaise])).toEqual([['TIP', 10000], ['REFUND', -4000]]);
    expect((await dashboard('priya')).lifetime.paise).toBe(before.lifetime.paise - 4000);
    expect(sim.transfersOf(order.providerPaymentId!)[0].reversedPaise).toBe(4000);
    await expect(db.tipLedgerEntry.update({ where: { id: after.ledger[0].id }, data: { amountPaise: 1 } })).rejects.toThrow();
    await expect(db.tipLedgerEntry.delete({ where: { id: after.ledger[0].id } })).rejects.toThrow();
    await expect(db.tipAllocation.update({ where: { id: a.id }, data: { staffId: staff.amit } })).rejects.toThrow();
  });

  it('a chargeback is a new entry that two administrators agree on', async () => {
    const { a } = await tipped('rahul', 8000);
    const r = await api('post', `admin/tips/allocations/${a.id}/adjustments`, 'admin', { kind: 'CHARGEBACK', amountPaise: -8000, reason: 'Bank chargeback' }).expect(201);
    expect((await api('post', `admin/tips/adjustments/${r.body.id}/decision`, 'admin', { approve: true }).expect(403)).body.error.code).toBe('TIP_SELF_APPROVAL');
    expect((await allocation(a.id)).adjustedPaise).toBe(0);
    await api('post', `admin/tips/adjustments/${r.body.id}/decision`, 'cofounder', { approve: true }).expect(200);
    await api('post', `admin/tips/adjustments/${r.body.id}/decision`, 'cofounder', { approve: true }).expect(409);
    const after = await allocation(a.id);
    expect(after).toMatchObject({ amountPaise: 8000, adjustedPaise: -8000, paymentStatus: 'REVERSED' });
    expect(after.ledger).toHaveLength(2);
  });

  it('settlement trouble: never sent twice, never to someone else, kept for the person', async () => {
    // The provider made the transfer but the answer was lost.
    sim.loseNextTransferAnswer = true;
    const lost = await tipped('rahul', 5000);
    expect(lost.a.settlement).toMatchObject({ status: 'PENDING', providerTransferId: null, attempts: 1 });
    await db.tipSettlement.update({ where: { id: lost.a.settlement!.id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
    const rec = app.get(TipReconcileService);
    await rec.run(null);
    expect(sim.transfersOf(lost.order.providerPaymentId!)).toHaveLength(1);
    expect((await allocation(lost.a.id)).settlementStatus).toBe('PROCESSING');

    // The bank refuses: the tip stays Rahul's and FastQue is alerted.
    await deliver(sim.settleTransfer((await allocation(lost.a.id)).settlement!.providerTransferId!, 'failed'));
    expect(await allocation(lost.a.id)).toMatchObject({ paymentStatus: 'CONFIRMED', settlementStatus: 'FAILED' });
    expect((await dashboard('rahul')).settlementFailed.count).toBe(1);
    expect(await db.tipAlert.count({ where: { allocationId: lost.a.id, kind: 'SETTLEMENT_FAILED' } })).toBe(1);
    const ex = await api('get', `tips/salons/${ids.salon}/exceptions`, 'owner').expect(200);
    expect(ex.body).toHaveLength(1);
    // He enters a new account; it is used only after the check, and the retry goes there.
    await api('post', `admin/tips/allocations/${lost.a.id}/retry-settlement`, 'viewer', { note: 'try' }).expect(403);
    ids.rahulDest = await account('rahul', 'rahul2@okaxis', 'acc_RAHUL00002');
    await api('post', `admin/tips/allocations/${lost.a.id}/retry-settlement`, 'admin', { note: 'New account verified' }).expect(204);
    const done = await allocation(lost.a.id);
    expect(done).toMatchObject({ settlementStatus: 'PROCESSING', destinationId: lost.a.destinationId, settlement: { destinationId: ids.rahulDest } });
    expect(sim.transfersOf(lost.order.providerPaymentId!).map((x) => x.recipient)).toEqual(['acc_RAHUL00001', 'acc_RAHUL00002']);
  });

  it('reconciliation repairs what was missed, and reports what does not add up', async () => {
    // Paid, but the server stopped before the follow-up and the settlement webhook never came.
    const x = await tipped('priya', 5000);
    await db.tipOrder.update({ where: { id: x.order.id }, data: { followedUpAt: null, confirmedAt: new Date(Date.now() - 120_000) } }).catch(() => undefined);
    const s = (await allocation(x.a.id)).settlement!;
    sim.settleTransfer(s.providerTransferId!); // webhook thrown away
    await db.tipSettlement.update({ where: { id: s.id }, data: { updatedAt: new Date(Date.now() - 120_000) } });
    const r = await api('post', 'admin/tips/reconcile', 'admin').expect(200);
    expect(r.body.checked).toBeGreaterThan(0);
    expect((await allocation(x.a.id)).settlementStatus).toBe('SETTLED');
    expect(await db.tipLedgerEntry.count({ where: { allocationId: x.a.id } })).toBe(1);
    expect(sim.transfersOf(x.order.providerPaymentId!)).toHaveLength(1);
    // A paid amount that is not backed by the ledger is found, not silently repaired.
    await db.tipLedgerEntry.create({ data: { key: `bogus:${run}`, allocationId: x.a.id, salonId: ids.salon, staffId: staff.priya, kind: 'CORRECTION', amountPaise: 1 } });
    expect((await api('post', 'admin/tips/reconcile', 'admin').expect(200)).body.problems).toBeGreaterThan(0);
    expect(await db.tipAlert.count({ where: { key: `ledger:${x.a.id}` } })).toBe(1);
    await db.tipLedgerEntry.create({ data: { key: `bogus-undo:${run}`, allocationId: x.a.id, salonId: ids.salon, staffId: staff.priya, kind: 'CORRECTION', amountPaise: -1 } });
  });

  it('20 customers at once: every tip counted once', async () => {
    const before = await dashboard('priya');
    const visits = await Promise.all(Array.from({ length: 20 }, () => visit({ by: 'priya' })));
    const orders = await Promise.all(visits.map((v) => create('cust', { queueEntryId: v.queueEntryId }, tipFor('priya', 1100)).expect(201)));
    await Promise.all(orders.flatMap((o) => [pay('cust', o.body.checkout.intentId)]));
    const after = await dashboard('priya');
    expect(after.lifetime).toEqual({ paise: before.lifetime.paise + 22000, count: before.lifetime.count + 20 });
    // The same person tapping twice at the same moment.
    const v = await visit({ by: 'priya' });
    const key = randomUUID();
    const both = await Promise.all([create('cust', { queueEntryId: v.queueEntryId }, tipFor('priya', 1100), key), create('cust', { queueEntryId: v.queueEntryId }, tipFor('priya', 1100), key)]);
    expect(new Set(both.map((b) => b.body.order?.id)).size).toBe(1);
    expect(await db.tipOrder.count({ where: { visitId: (await db.tipVisit.findUniqueOrThrow({ where: { queueEntryId: v.queueEntryId } })).id } })).toBe(1);
  }, 60_000);

  it('completion hook records the person; later staff changes do not move the tip', async () => {
    const v = await visit({ by: 'amit' });
    app.get(ServiceCompletedHook).notify({ salonId: ids.salon, queueEntryId: v.queueEntryId, sessionId: v.sessionId, actorUserId: uid.amit });
    for (let i = 0; i < 40 && !(await db.tipVisit.findUnique({ where: { queueEntryId: v.queueEntryId } })); i++) await new Promise((r) => setTimeout(r, 50));
    await db.serviceSession.update({ where: { id: v.sessionId }, data: { staffId: staff.rahul } });
    await db.salonStaff.update({ where: { id: staff.amit }, data: { displayName: 'Amit Renamed' } });
    expect((await api('get', `tips/me/visit?queueEntryId=${v.queueEntryId}`, 'cust')).body.people).toMatchObject([{ staffId: staff.amit, name: 'amit' }]);
    // Reminders are off unless the owner turned them on.
    expect(await db.notification.count({ where: { userId: uid.cust, type: 'tip.reminder' } })).toBe(0);
  });

  it('cash notes and questions stay the person\'s own and apart from digital tips', async () => {
    const before = await dashboard('priya');
    const c = await api('post', `tips/staff/${ids.salon}/cash`, 'priya', { amountPaise: 3000, receivedOn: '2026-01-02', note: 'Regular' }).expect(201);
    const after = await dashboard('priya');
    expect(after.cash).toEqual({ paise: 3000, count: 1 });
    expect(after.lifetime).toEqual(before.lifetime);
    await api('delete', `tips/staff/${ids.salon}/cash/${c.body.id}`, 'rahul').expect(404);
    await api('delete', `tips/staff/${ids.salon}/cash/${c.body.id}`, 'priya').expect(204);

    const { a } = await tipped('priya', 2000);
    await api('post', `tips/staff/${ids.salon}/transactions/${a.id}/disputes`, 'rahul', { reason: 'NOT_RECEIVED' }).expect(404);
    const d = await api('post', `tips/staff/${ids.salon}/transactions/${a.id}/disputes`, 'priya', { reason: 'NOT_RECEIVED' }).expect(201);
    await api('post', `tips/staff/${ids.salon}/transactions/${a.id}/disputes`, 'priya', { reason: 'NOT_RECEIVED' }).expect(409);
    await api('post', `tips/me/allocations/${a.id}/disputes`, 'cust2', { reason: 'WRONG_PERSON' }).expect(404);
    await api('post', `admin/tips/disputes/${d.body.id}/decision`, 'cofounder', { status: 'RESOLVED', note: 'Paid out today.' }).expect(204);
    expect((await api('get', 'tips/me/disputes', 'priya').expect(200)).body[0]).toMatchObject({ status: 'RESOLVED', answer: 'Paid out today.' });
  });

  it('admin overview adds up with the ledger', async () => {
    const o = await api('get', 'admin/tips/overview', 'viewer').expect(200);
    const sum = await db.tipLedgerEntry.aggregate({ _sum: { amountPaise: true } });
    expect(o.body.confirmed.paise).toBe(sum._sum.amountPaise);
    expect(o.body.byChannel.reduce((t: number, c: { paise: number }) => t + c.paise, 0)).toBe(o.body.confirmed.paise);
    expect(o.body.testMode).toBe(true);
    for (const path of ['transactions', 'salons', 'disputes', 'alerts', 'audit', 'adjustments']) await api('get', `admin/tips/${path}`, 'viewer').expect(200);
    await api('get', 'admin/tips/destinations', 'viewer').expect(403);
    const list = await api('get', 'admin/tips/destinations', 'admin').expect(200);
    expect(JSON.stringify(list.body)).not.toMatch(/rahul2@okaxis|priya@okhdfc/);
  });

  it('switching the salon off stops new tips and keeps the history', async () => {
    const v = await visit({ by: 'rahul' });
    await api('patch', `tips/salons/${ids.salon}/settings`, 'owner', { enabled: false }).expect(200);
    await create('cust', { queueEntryId: v.queueEntryId }, tipFor('rahul', 2000)).expect(409);
    expect((await dashboard('rahul')).lifetime.count).toBeGreaterThan(0);
    expect((await api('get', 'tips/me/orders', 'cust').expect(200)).body.items.length).toBeGreaterThan(0);
  });
});
