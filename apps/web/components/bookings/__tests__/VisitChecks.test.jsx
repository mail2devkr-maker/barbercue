import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { VisitChecks } from '../VisitChecks';
import { ComingAnswer, canSayComing } from '../../booking/ComingAnswer';
import { apiFetch } from '../../../lib/api';

jest.mock('../../../lib/api', () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));
jest.mock('../../../lib/idempotency', () => ({ newIdempotencyKey: jest.fn(() => 'idem') }));
const heard = {};
jest.mock('../../../lib/realtime', () => ({
  getRealtimeSocket: () => ({ on: (name, fn) => { heard[name] = fn; }, off: jest.fn() }),
  onReconnect: jest.fn(() => () => undefined),
}));

const row = (id, extra = {}) => ({
  bookingId: id,
  salonId: 's1',
  slotStart: `2026-12-2${id.slice(1)}T06:00:00.000Z`,
  slotEnd: `2026-12-2${id.slice(1)}T06:30:00.000Z`,
  salonTimezone: 'Asia/Kolkata',
  serviceName: `Haircut ${id}`,
  guestName: null,
  phoneEnding: '3210',
  staffName: null,
  noShowEnabled: false,
  charge: null,
  currency: 'INR',
  ...extra,
});

let tree;
const textOf = (n) => (typeof n === 'string' ? n : n.children.map(textOf).join(''));
const buttons = (label) => tree.root.findAllByType('button').filter((b) => textOf(b) === label);
const has = (text) => textOf(tree.root).includes(text);

async function show(rows) {
  apiFetch.mockImplementation((path, init) => Promise.resolve(init?.method === 'POST' ? {} : rows));
  await act(async () => {
    tree = TestRenderer.create(<VisitChecks salonId="s1" />);
  });
}
const posted = () => apiFetch.mock.calls.filter(([, init]) => init?.method === 'POST').map(([path, init]) => [path, init.body && JSON.parse(init.body)]);

beforeEach(() => jest.clearAllMocks());

it('shows nothing when there is nothing to answer', async () => {
  await show([]);
  expect(tree.toJSON()).toBeNull();
});

it('yes is saved with one tap, stays visible and can be put right', async () => {
  await show([row('b1')]);
  await act(async () => buttons('Yes, came')[0].props.onClick());
  expect(posted()).toEqual([['dashboard/bookings/b1/visit', { came: true }]]);
  expect(has('Saved: came')).toBe(true);
  // The server's own message about this booking must not take the row away again.
  await act(async () => heard['booking.corrected']({ salonId: 's1', bookingId: 'b1' }));
  expect(has('Saved: came')).toBe(true);
  await act(async () => buttons('Change')[0].props.onClick());
  expect(posted()[1]).toEqual(['dashboard/bookings/b1/visit', { came: false }]);
  expect(has('Saved: did not come')).toBe(true);
});

it('asks a second time only when "did not come" costs the customer something', async () => {
  await show([row('b1'), row('b2', { noShowEnabled: true, charge: 50 })]);
  // Newest first: b2 is on top.
  await act(async () => buttons('Did not come')[0].props.onClick());
  expect(posted()).toEqual([]);
  expect(has('₹50')).toBe(true);
  await act(async () => buttons('Confirm: did not come')[0].props.onClick());
  expect(posted()).toEqual([['dashboard/bookings/b2/visit', { came: false }]]);
});

it('a row somebody else answered leaves the list; a long list starts short', async () => {
  await show([row('b1'), row('b2'), row('b3'), row('b4')]);
  expect(buttons('Yes, came')).toHaveLength(3);
  await act(async () => buttons('Show all (4)')[0].props.onClick());
  expect(buttons('Yes, came')).toHaveLength(4);
  await act(async () => heard['booking.corrected']({ salonId: 's1', bookingId: 'b4' }));
  expect(has('Haircut b4')).toBe(false);
});

it('an answer the server refuses is said, not shown as saved', async () => {
  await show([row('b1')]);
  const { ApiError } = jest.requireMock('../../../lib/api');
  apiFetch.mockRejectedValue(new ApiError('This customer is in your Live Queue. Finish the visit there.'));
  await act(async () => buttons('Yes, came')[0].props.onClick());
  expect(has('This customer is in your Live Queue.')).toBe(true);
  expect(has('Saved')).toBe(false);
  expect(buttons('Yes, came')).toHaveLength(1);
});

describe('the customer’s answer', () => {
  const soon = { id: 'b1', status: 'CONFIRMED', slotStart: new Date(Date.now() + 5 * 3_600_000).toISOString(), customerComingAt: null };

  it('is asked only for a confirmed appointment within the next day and a half', () => {
    expect(canSayComing(soon)).toBe(true);
    expect(canSayComing({ ...soon, status: 'PENDING_PAYMENT' })).toBe(false);
    expect(canSayComing({ ...soon, slotStart: new Date(Date.now() - 60_000).toISOString() })).toBe(false);
    expect(canSayComing({ ...soon, slotStart: new Date(Date.now() + 60 * 3_600_000).toISOString() })).toBe(false);
  });

  it('tells the salon, or opens the change of time', async () => {
    const onSaid = jest.fn();
    const onChangeTime = jest.fn();
    apiFetch.mockResolvedValue({ ...soon, customerComingAt: 'now' });
    await act(async () => {
      tree = TestRenderer.create(<ComingAnswer booking={soon} onSaid={onSaid} onChangeTime={onChangeTime} />);
    });
    await act(async () => buttons('I’m coming')[0].props.onClick());
    expect(apiFetch).toHaveBeenCalledWith('bookings/b1/coming', { method: 'POST' });
    expect(onSaid).toHaveBeenCalledWith(expect.objectContaining({ customerComingAt: 'now' }));
    await act(async () => buttons('Change the time')[0].props.onClick());
    expect(onChangeTime).toHaveBeenCalledWith(soon);
    await act(async () => {
      tree = TestRenderer.create(<ComingAnswer booking={{ ...soon, customerComingAt: 'now' }} onSaid={onSaid} onChangeTime={onChangeTime} />);
    });
    expect(has('The salon knows you are coming')).toBe(true);
    expect(buttons('I’m coming')).toHaveLength(0);
  });
});
