import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { JSDOM } from 'jsdom';
import { Role } from '@barbercue/shared';
import { TipFlow } from '../TipFlow';
import { Receipt } from '../ShopTips';
import { StaffTips } from '../StaffTips';
import { AdminTips } from '../AdminTips';
import { ApiError, apiFetch } from '../../../lib/api';
import { tipsLinksEnabled } from '../../../lib/dashboard-flags';
import { canOpenAdminPath } from '../../../lib/admin-route-access';
import { tipWhatsAppText } from '../../../lib/whatsapp';

let mockTab = 'transactions';
let mockRoles = ['PLATFORM_ADMIN'];
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => '/dashboard/admin/tips',
  useSearchParams: () => new URLSearchParams(`tab=${mockTab}`),
}));
jest.mock('next/link', () => ({ __esModule: true, default: ({ children, href }) => <a href={href}>{children}</a> }));
jest.mock('../../../lib/auth-context', () => ({ useAuth: () => ({ user: { id: 'u-1', roles: mockRoles } }) }));
jest.mock('../../../lib/api', () => {
  class ApiError extends Error {
    constructor(status, body) {
      super(body?.error?.message ?? 'Request failed');
      this.status = status;
      this.code = body?.error?.code;
    }
  }
  return { apiFetch: jest.fn(), apiFetchBlob: jest.fn(), ApiError };
});

const textOf = (n) => (typeof n === 'string' ? n : (n?.children ?? []).map(textOf).join(''));
const screen = (r) => [r.toJSON()].flat().map(textOf).join('');
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const buttons = (r, t) => r.root.findAll((n) => n.type === 'button' && textOf(n).includes(t));
const press = async (r, t, i = 0) => { await act(async () => buttons(r, t)[i].props.onClick()); await flush(); };
const mount = async (el) => { let r; await act(async () => { r = TestRenderer.create(el); }); await flush(); return r; };

const person = (over) => ({ staffId: 's-1', name: 'Ravi', photoUrl: null, services: ['Haircut'], serviceValuePaise: 30000, canReceive: true, methods: ['PROVIDER'], alreadyTippedPaise: 0, ...over });
const visit = (over) => ({ visitId: 'v-1', salonName: 'Test Salon', completedAt: '2026-12-01T10:00:00Z', invoiceNumber: 'INV-1', people: [person()], unassignedServices: [], suggestedPaise: [2000, 5000, 10000], minPaise: 100, maxPaise: 500000, combinedCheckout: true, bill: null, history: [], unavailableReason: null, testMode: true, ...over });
const order = (over) => ({ id: 'o-1', reference: 'TIP-1', status: 'PENDING', method: 'PROVIDER', totalPaise: 5000, billPaise: 0, upiUri: null, allocations: [{ id: 'a-1', staffId: 's-1', staffName: 'Ravi', amountPaise: 5000, status: 'PENDING' }], ...over });
const checkout = { intentId: 'i-1', simulator: true, amountPaise: 5000, currency: 'INR' };
const mine = { kind: 'mine', source: { bookingId: 'b-1' }, channel: 'DASHBOARD' };

// The dialogs move the keyboard focus and the guest flow keeps its order key in the tab: both need a page.
beforeAll(() => {
  const { window } = new JSDOM('<!doctype html><body></body>', { url: 'https://example.test/' });
  Object.assign(global, { window, document: window.document, HTMLElement: window.HTMLElement });
});
afterAll(() => ['window', 'document', 'HTMLElement'].forEach((k) => delete global[k]));
afterEach(() => window.sessionStorage.clear());

/** Answers by "METHOD path"; every call is kept so a test can read what was sent. */
const calls = [];
const serve = (routes) => apiFetch.mockImplementation((path, o) => {
  const key = `${o?.method ?? 'GET'} ${path.split('?')[0]}`;
  calls.push({ key, path, body: typeof o?.body === 'string' ? JSON.parse(o.body) : undefined, headers: o?.headers });
  const a = routes[key];
  if (a === undefined) return Promise.reject(new Error(`unexpected ${key}`));
  return typeof a === 'function' ? a() : Promise.resolve(a);
});
const sent = (key) => calls.filter((c) => c.key === key);
beforeEach(() => { apiFetch.mockReset(); calls.length = 0; mockTab = 'transactions'; mockRoles = ['PLATFORM_ADMIN']; });

describe('entry points', () => {
  it('stay hidden unless the flag is exactly "true"', () => {
    expect(tipsLinksEnabled(undefined)).toBe(false);
    expect(tipsLinksEnabled('1')).toBe(false);
    expect(tipsLinksEnabled('true')).toBe(true);
  });
  it('admin tips open only for the roles the server accepts', () => {
    expect(canOpenAdminPath([Role.PLATFORM_ADMIN], '/dashboard/admin/tips')).toBe(true);
    expect(canOpenAdminPath([Role.PLATFORM_VIEWER], '/dashboard/admin/tips')).toBe(true);
    expect(canOpenAdminPath([Role.HR_ADMIN], '/dashboard/admin/tips')).toBe(false);
  });
});

describe('TipFlow', () => {
  it('chooses nothing for the customer and offers no pay button until an amount is picked', async () => {
    serve({ 'GET tips/me/visit': visit() });
    const r = await mount(<TipFlow entry={mine} />);
    expect(r.root.findAll((n) => n.type === 'button' && n.props['aria-pressed'] === true)).toHaveLength(0);
    expect(buttons(r, 'Send tip')).toHaveLength(0);
    await press(r, 'No tip');
    await press(r, 'No tip', buttons(r, 'No tip').length - 1);
    expect(calls.every((c) => c.key.startsWith('GET'))).toBe(true);
  });

  it('says paid only after the server confirms, not after the payment window', async () => {
    let confirm;
    serve({
      'GET tips/me/visit': visit(),
      'POST tips/me/orders': { order: order(), checkout, accessKey: null },
      'POST pay/simulator/intents/i-1/checkout': { handler: { razorpay_payment_id: 'p' } },
      'POST tips/me/orders/o-1/verify': () => new Promise((res) => { confirm = () => res(order({ status: 'CONFIRMED' })); }),
    });
    const r = await mount(<TipFlow entry={mine} />);
    await press(r, '₹50');
    await press(r, 'Send tip');
    const c = sent('POST tips/me/orders')[0];
    expect(c.body.tip).toMatchObject({ method: 'PROVIDER', splitMode: 'INDIVIDUAL', allocations: [{ staffId: 's-1', amountPaise: 5000 }], includeBill: false });
    expect(JSON.stringify(c.body)).not.toMatch(/vpa|upi|account/i);
    expect(c.headers['Idempotency-Key']).toEqual(expect.any(String));
    await press(r, 'pay successfully');
    expect(screen(r)).not.toContain('Your tip is paid.');
    await act(async () => confirm());
    await flush();
    expect(screen(r)).toContain('Your tip is paid.');
  });

  it('a failed payment never reads as paid, and can be tried again', async () => {
    serve({
      'GET tips/me/visit': visit(),
      'POST tips/me/orders': { order: order({ status: 'FAILED' }), checkout: null, accessKey: null },
    });
    const r = await mount(<TipFlow entry={mine} />);
    await press(r, '₹50');
    await press(r, 'Send tip');
    expect(screen(r)).not.toContain('Your tip is paid.');
    expect(r.root.findAll((n) => n.props.role === 'alert' && typeof n.type === 'string').length).toBeGreaterThan(0);
  });

  it('uses the same key again after a lost connection, so one tip stays one tip', async () => {
    let n = 0;
    serve({ 'GET tips/me/visit': visit(), 'POST tips/me/orders': () => (n++ ? Promise.resolve({ order: order({ status: 'CONFIRMED' }), checkout: null, accessKey: null }) : Promise.reject(new TypeError('network'))) });
    const r = await mount(<TipFlow entry={mine} />);
    await press(r, '₹50');
    await press(r, 'Send tip');
    await press(r, 'Send tip');
    const [a, b] = sent('POST tips/me/orders');
    expect(a.headers['Idempotency-Key']).toBe(b.headers['Idempotency-Key']);
  });

  it('asks before a second tip and repeats it with the way of paying that was chosen', async () => {
    let n = 0;
    serve({
      'GET tips/me/visit': visit({ people: [person({ methods: ['PROVIDER', 'DIRECT_UPI'] })] }),
      'POST tips/me/orders': () => (n++ ? Promise.resolve({ order: order({ method: 'DIRECT_UPI', upiUri: 'upi://pay?pa=x' }), checkout: null, accessKey: null }) : Promise.reject(new ApiError(409, { error: { code: 'TIP_DUPLICATE', message: 'again?' } }))),
    });
    const r = await mount(<TipFlow entry={mine} />);
    await press(r, '₹50');
    const upi = r.root.findAll((x) => x.type === 'button' && /UPI/.test(textOf(x)))[0];
    await act(async () => upi.props.onClick());
    await flush();
    const dialog = r.root.findByProps({ role: 'alertdialog' });
    await act(async () => dialog.findAllByType('button')[0].props.onClick());
    await flush();
    expect(sent('POST tips/me/orders')[1].body.tip).toMatchObject({ method: 'DIRECT_UPI', additional: true });
  });

  it('direct UPI ends as "not verified", never as paid', async () => {
    serve({
      'GET tips/me/visit': visit({ people: [person({ methods: ['DIRECT_UPI'] })] }),
      'POST tips/me/orders': { order: order({ method: 'DIRECT_UPI', upiUri: 'upi://pay?pa=x' }), checkout: null, accessKey: null },
      'POST tips/me/orders/o-1/report': order({ method: 'DIRECT_UPI', status: 'UNVERIFIED' }),
    });
    const r = await mount(<TipFlow entry={mine} />);
    await press(r, '₹50');
    await act(async () => r.root.findAll((x) => x.type === 'button' && /UPI/.test(textOf(x)))[0].props.onClick());
    await flush();
    await press(r, 'paid');
    expect(screen(r)).toContain('TIP-1');
    expect(screen(r)).not.toContain('Your tip is paid.');
  });

  it('a guest from an invoice QR uses the guest routes and proves the order with its key', async () => {
    serve({
      'POST tips/guest/visit': visit(),
      'POST tips/guest/orders': { order: order(), checkout, accessKey: 'k-1' },
      'POST tips/simulator/guest-orders/o-1/checkout': { handler: { razorpay_payment_id: 'p' } },
      'POST tips/guest/orders/o-1/verify': order({ status: 'CONFIRMED' }),
    });
    const r = await mount(<TipFlow entry={{ kind: 'link', link: 'tok', signedIn: false, channel: 'INVOICE_QR' }} />);
    await press(r, '₹50');
    await press(r, 'Send tip');
    await press(r, 'pay successfully');
    expect(sent('POST tips/guest/orders/o-1/verify')[0].headers['x-tip-key']).toBe('k-1');
    expect(screen(r)).toContain('Your tip is paid.');
  });

  it('an order from the phone app can only be paid here, with its own key', async () => {
    serve({
      'GET tips/guest/orders/o-1': order({ status: 'INITIATED' }),
      'POST tips/guest/orders/o-1/retry': { order: order(), checkout, accessKey: null },
      'POST tips/simulator/guest-orders/o-1/checkout': { handler: { razorpay_payment_id: 'p' } },
      'POST tips/guest/orders/o-1/verify': order({ status: 'CONFIRMED' }),
    });
    const r = await mount(<TipFlow entry={{ kind: 'order', orderId: 'o-1', key: '1.k' }} />);
    expect(buttons(r, 'No tip')).toHaveLength(0);
    await press(r, '₹50');
    await press(r, 'pay successfully');
    expect(calls.every((c) => c.headers['x-tip-key'] === '1.k')).toBe(true);
    expect(screen(r)).toContain('go back to the FastQue app');
  });

  it('splits one amount between the chosen people without losing a paisa', async () => {
    serve({ 'GET tips/me/visit': visit({ people: [person(), person({ staffId: 's-2', name: 'Asha' }), person({ staffId: 's-3', name: 'Dev' })] }), 'POST tips/me/orders': { order: order({ status: 'CONFIRMED' }), checkout: null, accessKey: null } });
    const r = await mount(<TipFlow entry={mine} />);
    const modes = r.root.findAll((n) => n.type === 'button' && n.props['aria-pressed'] !== undefined);
    await act(async () => modes[1].props.onClick());
    await press(r, '₹100');
    for (const i of [0, 1, 2]) await act(async () => r.root.findAll((n) => n.type === 'input' && n.props.type === 'checkbox')[i].props.onChange({ target: { checked: true } }));
    expect(screen(r)).toContain('₹33.34');
    await press(r, 'Send tip');
    expect(sent('POST tips/me/orders')[0].body.tip).toMatchObject({ splitMode: 'EQUAL', totalPaise: 10000, staffIds: ['s-1', 's-2', 's-3'] });
  });
});

const invoice = { id: 'inv-1', number: 'INV-1', salonName: 'Test Salon', customerName: 'Test', customerPhone: null, staffName: 'Ravi', currency: 'INR', issuedAt: '2026-12-01T10:00:00Z', seller: { legalName: 'Test Salon', address: 'Noida', gstin: null }, lines: [{ id: 'l', description: 'Haircut', quantity: 1, lineTotal: 300 }], discountTotal: 0, taxLabel: null, taxTotal: 0, total: 300, amountPaid: 300, balanceDue: 0 };
describe('receipt', () => {
  it.each(['58', '80'])('%s mm paper prints the QR with the staff name, and none without a link', async (width) => {
    const link = { url: 'https://example.test/tip#abc', names: ['Ravi'] };
    const r = await mount(<Receipt invoice={invoice} link={link} width={width} timeZone="Asia/Kolkata" />);
    expect(r.root.findAllByType('svg')).toHaveLength(1);
    expect(textOf(r.root.findByType('style').children[0])).toContain(`size:${width}mm auto`);
    const without = await mount(<Receipt invoice={invoice} link={null} width={width} timeZone="Asia/Kolkata" />);
    expect(without.root.findAllByType('svg')).toHaveLength(0);
    expect(screen(without)).not.toMatch(/tip/i);
  });
  it('the WhatsApp text names the staff, carries the link and no payment details', () => {
    const text = tipWhatsAppText({ customerName: 'Test', names: ['Ravi', 'Asha'], link: 'https://example.test/tip#abc', invoiceNumber: 'INV-1' });
    expect(text).toContain('Ravi');
    expect(text).toContain('https://example.test/tip#abc');
    expect(text).not.toMatch(/upi:\/\//);
  });
});

describe('My Tips', () => {
  const m = (paise, count) => ({ paise, count });
  it('keeps failed, waiting and unverified tips apart from earnings', async () => {
    const z = m(0, 0);
    serve({
      'GET tips/staff/s/dashboard': { today: m(5000, 1), yesterday: z, week: z, month: z, lifetime: m(12000, 2), customers: 2, averagePaise: 6000, highestPaise: 7000, settled: z, pendingSettlement: m(12000, 2), settlementFailed: z, pendingPayments: z, failed: m(9900, 1), reversed: z, unverified: m(7700, 1), cash: m(4400, 1), daily: [], weekly: [], monthly: [] },
      'GET tips/staff/s/account': { active: null, waiting: null, history: [], enabled: false, showPhoto: false, salonEnabled: true },
    });
    const r = await mount(<StaffTips salonId="s" />);
    const text = screen(r);
    expect(text).toContain('All time₹120');
    expect(text.indexOf('₹99')).toBeGreaterThan(text.indexOf('Not counted as earnings'));
    expect(text.indexOf('₹77')).toBeGreaterThan(text.indexOf('Not counted as earnings'));
  });
});

describe('Admin tips', () => {
  const row = { id: 'a-1', orderId: 'o-1', reference: 'TIP-1', createdAt: '2026-12-01T10:00:00Z', confirmedAt: '2026-12-01T10:00:00Z', salonName: 'Test Salon', staffName: 'Ravi', services: ['Haircut'], channel: 'DASHBOARD', method: 'PROVIDER', amountPaise: 5000, netPaise: 5000, billPaise: 0, paymentStatus: 'CONFIRMED', settlementStatus: 'FAILED', paymentReference: 'pay_1', transferId: null, utr: null, settlementError: 'x', failureReason: null, account: 'r***@upi (version 1)', adjustments: [], refunds: [] };
  it('a chargeback is sent as a minus and needs a reason', async () => {
    serve({ 'GET admin/tips/transactions': { items: [row], nextCursor: null }, 'POST admin/tips/allocations/a-1/adjustments': {} });
    const r = await mount(<AdminTips />);
    await press(r, 'Open');
    expect(buttons(r, 'Send again')).toHaveLength(1);
    await press(r, 'Bank chargeback');
    expect(buttons(r, 'Send').at(-1).props.disabled).toBe(true);
    await act(async () => r.root.findByProps({ id: 'td-amount' }).props.onChange({ target: { value: '50' } }));
    await act(async () => r.root.findByProps({ id: 'td-note' }).props.onChange({ target: { value: 'Bank took it back' } }));
    await act(async () => buttons(r, 'Send').at(-1).props.onClick());
    await flush();
    expect(sent('POST admin/tips/allocations/a-1/adjustments')[0].body).toEqual({ kind: 'CHARGEBACK', amountPaise: -5000, reason: 'Bank took it back' });
  });
  it('a viewer sees tips but no action and no accounts tab', async () => {
    mockRoles = ['PLATFORM_VIEWER'];
    serve({ 'GET admin/tips/transactions': { items: [row], nextCursor: null } });
    const r = await mount(<AdminTips />);
    expect(screen(r)).not.toContain('Staff accounts');
    await press(r, 'Open');
    expect(buttons(r, 'Return the tip')).toHaveLength(0);
  });
});
