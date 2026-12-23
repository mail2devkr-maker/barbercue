import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { ChartBuilder } from '../../charts/ChartBuilder';
import { AdminFiltersProvider } from '../../shell/admin-filters';
import { ALL_SALONS, salonIsIn, scopeLabel, scopeParams, scopeSlug, withPlace } from '../scope';
import { filtersFromParams } from '../../all-bookings-query';
import { apiFetch } from '../../../../lib/api';

jest.mock('../../../../lib/api', () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('preset=bookings') }));

const glow = { id: 's1', publicId: 'BC-SHOP-000012', name: 'Glow Salon', status: 'ACTIVE', cityId: 'c1', city: 'Noida', area: 'Sector 18' };
const noida = { cityId: 'c1', city: 'Noida', state: 'UP', area: null, salons: 3 };
const sector = { ...noida, area: 'sector 18 ', salons: 1 };
const delhi = { cityId: 'c2', city: 'Delhi', state: 'Delhi', area: null, salons: 2 };
const textOf = (node) => (typeof node === 'string' ? node : (node.children ?? []).map(textOf).join(''));

describe('analytics scope', () => {
  it('drops a salon that is not in the newly chosen place, and keeps one that is', () => {
    const scope = { salon: glow, place: null };
    expect(salonIsIn(glow, sector)).toBe(true);
    expect(withPlace(scope, noida)).toEqual({ salon: glow, place: noida });
    expect(withPlace(scope, delhi)).toEqual({ salon: null, place: delhi });
    expect(withPlace({ salon: glow, place: noida }, null)).toEqual({ salon: glow, place: null });
  });

  it('names the scope for requests, titles and files', () => {
    expect(scopeParams(ALL_SALONS)).toEqual({});
    expect(scopeParams({ salon: glow, place: sector })).toEqual({ salonId: 's1', cityId: 'c1', area: 'sector 18 ' });
    expect(scopeLabel(ALL_SALONS)).toBe('All salons');
    expect(scopeLabel({ salon: glow, place: null })).toBe('Glow Salon · BC-SHOP-000012, Sector 18, Noida');
    expect(scopeSlug({ salon: null, place: { ...noida, area: 'Sector 18' } })).toBe('sector-18-noida');
  });

  it('reads only known filters from an All Bookings link', () => {
    expect(filtersFromParams(new URLSearchParams('status=CANCELLED&from=2026-10-01&to=x'))).toEqual({ shop: '', status: 'CANCELLED', from: '2026-10-01', to: '' });
    expect(filtersFromParams(new URLSearchParams('status=EVERYTHING')).status).toBe('');
  });
});

describe('Booking Trends filters', () => {
  let tree;
  let slowSalon = null;
  const wait = (ms) => act(async () => { jest.advanceTimersByTime(ms); });
  const box = (label) => {
    const field = tree.root.findAll((n) => n.type === 'label' && textOf(n) === label)[0];
    return tree.root.find((n) => n.type === 'input' && n.props.id === field.props.htmlFor);
  };
  const type = async (label, value) => {
    act(() => box(label).props.onChange({ target: { value } }));
    await wait(250);
  };
  const options = () => tree.root.findAll((n) => n.type === 'li' && n.props.role === 'option');
  const key = (label, name) => act(async () => { box(label).props.onKeyDown({ key: name, preventDefault() {} }); });
  const series = () => apiFetch.mock.calls.map(([p]) => new URL(`http://x/${p}`)).filter((u) => u.pathname.endsWith('/timeseries'));
  const last = () => Object.fromEntries(series().at(-1).searchParams);

  beforeEach(async () => {
    jest.useFakeTimers({ now: new Date('2026-10-26T20:00:00Z') });
    globalThis.window = { setTimeout, clearTimeout, localStorage: { getItem: () => null } };
    slowSalon = null;
    apiFetch.mockReset();
    apiFetch.mockImplementation((path) => {
      const url = new URL(`http://x/${path}`);
      if (url.pathname.endsWith('salon-options')) return Promise.resolve([glow, { ...glow, id: 's2', name: 'Glow Two', publicId: 'BC-SHOP-000013' }]);
      if (url.pathname.endsWith('location-options')) return Promise.resolve([noida, delhi]);
      const data = {
        from: '2026-09-28', to: '2026-10-27', granularity: 'day', timeZone: 'Asia/Kolkata', generatedAt: 'g', buckets: ['2026-10-26', '2026-10-27'],
        series: url.searchParams.get('metrics').split(',').map((metric) => ({ metric, label: metric, unit: 'count', values: url.searchParams.get('salonId') ? [2, 5] : [20, 50] })),
      };
      if (slowSalon && url.searchParams.get('salonId') === 's1') return slowSalon.then(() => data);
      return Promise.resolve(data);
    });
    await act(async () => { tree = TestRenderer.create(<AdminFiltersProvider><ChartBuilder /></AdminFiltersProvider>); });
    await wait(1);
  });
  afterEach(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
    delete globalThis.window;
  });

  it('suggests salons after a letter and reloads every KPI for the one picked', async () => {
    expect(last()).not.toHaveProperty('salonId');
    await type('Salon', 'g');
    expect(options().map(textOf)).toEqual(['Glow SalonBC-SHOP-000012 · Sector 18 · Noida', 'Glow TwoBC-SHOP-000013 · Sector 18 · Noida']);
    await key('Salon', 'Enter');
    await wait(1);
    expect(last()).toMatchObject({ salonId: 's1', metrics: 'appointmentsBooked,appointmentsCompleted,cancelled,noShow' });
    expect(box('Salon').props.value).toBe('Glow Salon · BC-SHOP-000012');
    const totals = tree.root.findByProps({ 'aria-label': 'Totals for Glow Salon · BC-SHOP-000012, Sector 18, Noida' });
    expect(totals.findAllByType('dd').map(textOf)).toEqual(['7', '7', '7', '7']);
  });

  it('sends one search after typing stops, and typed text alone filters nothing', async () => {
    const before = series().length;
    act(() => box('Salon').props.onChange({ target: { value: 'g' } }));
    await wait(100);
    await type('Salon', 'glow');
    const searches = apiFetch.mock.calls.filter(([p]) => p.includes('salon-options'));
    expect(searches.map(([p]) => new URL(`http://x/${p}`).searchParams.get('q'))).toEqual(['glow']);
    act(() => box('Salon').props.onBlur());
    expect(box('Salon').props.value).toBe('');
    expect(series()).toHaveLength(before);
  });

  it('a location filters the KPIs and the salon suggestions, and can be cleared', async () => {
    await type('Location', 'n');
    await key('Location', 'ArrowDown');
    await key('Location', 'Enter');
    await wait(1);
    expect(last()).toMatchObject({ cityId: 'c2' });
    await type('Salon', 'gl');
    expect(apiFetch.mock.calls.at(-1)[0]).toContain('cityId=c2');
    act(() => box('Salon').props.onBlur());
    act(() => tree.root.find((n) => n.type === 'button' && textOf(n) === 'Show all salons').props.onClick());
    await wait(1);
    expect(last()).not.toHaveProperty('cityId');
  });

  it('a slow answer for the previous salon never replaces the current one', async () => {
    let release;
    slowSalon = new Promise((resolve) => { release = resolve; });
    await type('Salon', 'g');
    await key('Salon', 'Enter');
    await wait(1);
    act(() => tree.root.findByProps({ 'aria-label': 'Clear salon filter' }).props.onClick());
    await wait(1);
    await act(async () => release());
    expect(textOf(tree.root.findByProps({ 'aria-label': 'Totals for All salons' }).findAllByType('dd')[0])).toBe('70');
  });
});
