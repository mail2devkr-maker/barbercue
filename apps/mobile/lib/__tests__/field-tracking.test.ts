/** Runs the real tracking code against a pretend phone: files, GPS, permissions and network. */
const mockFiles = new Map<string, string>();
const mockPhone = { granted: true, canAskAgain: true, fine: true, gps: true, running: false, fgs: true };

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///doc/',
  makeDirectoryAsync: jest.fn(async () => undefined),
  readAsStringAsync: jest.fn(async (p: string) => { if (!mockFiles.has(p)) throw new Error('missing'); return mockFiles.get(p); }),
  writeAsStringAsync: jest.fn(async (p: string, v: string) => void mockFiles.set(p, v)),
  moveAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => { mockFiles.set(to, mockFiles.get(from)!); mockFiles.delete(from); }),
  copyAsync: jest.fn(async ({ to }: { to: string }) => void mockFiles.set(to, 'photo')),
  deleteAsync: jest.fn(async (p: string) => void mockFiles.delete(p)),
  readDirectoryAsync: jest.fn(async (d: string) => [...mockFiles.keys()].filter((k) => k.startsWith(d)).map((k) => k.slice(d.length))),
}));
jest.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: mockPhone.granted, canAskAgain: mockPhone.canAskAgain, android: { accuracy: mockPhone.fine ? 'fine' : 'coarse' } })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: (mockPhone.granted = true) })),
  hasServicesEnabledAsync: jest.fn(async () => mockPhone.gps),
  hasStartedLocationUpdatesAsync: jest.fn(async () => mockPhone.running),
  startLocationUpdatesAsync: jest.fn(async () => { mockPhone.running = true; }),
  stopLocationUpdatesAsync: jest.fn(async () => { mockPhone.running = false; }),
}));
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  setNotificationChannelAsync: jest.fn(async () => undefined),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => '0b8f6c1e-3a55-4c0e-9d53-0d3c8f3f1a10' }));
jest.mock('../native-availability', () => ({ hasExpoNativeModule: jest.fn(() => true) }));
jest.mock('../api', () => {
  class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, body: { error: { code: string; message: string } }) { super(body.error.message); this.status = status; this.code = body.error.code; }
  }
  return { ApiError, NativeUploadError: class extends Error {}, apiFetch: jest.fn(), apiUploadImage: jest.fn(), getApiBaseUrl: () => 'https://api.test/api/v1' };
});

import { AppState, PermissionsAndroid, Platform } from 'react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { FIELD_SESSION_HEADER, FieldErrorCode, fieldIngestSchema, type FieldMeDto } from '@barbercue/shared';
import { ApiError, apiFetch, apiUploadImage } from '../api';
import { fieldTrackingAvailable, getFieldState, onLocations, sendVisits, stopField, submitVisit, syncField } from '../field/field-tracking';
import type { RawFix } from '../field/field-rules';

const api = apiFetch as jest.Mock;
const uploadImage = apiUploadImage as jest.Mock;
const net = jest.fn();
const NOW = Date.parse('2026-12-23T12:00:00+05:30');
const END = '2026-12-23T13:30:00.000Z';
const USER = 'employee-1';
let me: FieldMeDto;
const calls = (path: string) => api.mock.calls.filter(([p]) => p === path);
const sent = () => net.mock.calls.map(([, init]) => JSON.parse(init.body));
const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const fix = (min: number, m = 0): RawFix => ({ timestamp: NOW + min * 60_000, coords: { latitude: 12.97 + m / 111_195, longitude: 77.59, accuracy: 10, speed: 0 } });
const go = async (min: number, m = 0) => { jest.setSystemTime(NOW + min * 60_000); await onLocations([fix(min, m)]); };
const queued = () => [...mockFiles.keys()].filter((k) => k.includes('/queue/'));

beforeEach(async () => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.clearAllMocks();
  mockFiles.clear();
  Object.assign(mockPhone, { granted: true, canAskAgain: true, fine: true, gps: true, running: false, fgs: true });
  process.env.EXPO_PUBLIC_FIELD_TRACKING_ENABLED = 'true';
  Platform.OS = 'android';
  Object.defineProperty(Platform, 'Version', { configurable: true, get: () => 35 });
  jest.spyOn(PermissionsAndroid, 'check').mockImplementation(async () => mockPhone.fgs);
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
  global.fetch = net as unknown as typeof fetch;
  net.mockReset().mockResolvedValue(reply(200, { accepted: 1, ignored: 0, active: true }));
  me = {
    enrolled: true, notice: { version: 'v', points: ['p'], accepted: true, locationRetentionDays: 90 },
    hours: { start: '10:00', end: '19:00', days: [1, 2, 3, 4, 5, 6] }, withinHours: true, endsAt: END, nextStartAt: '2026-12-24T04:30:00.000Z',
    intervals: { movingSec: 45, stationarySec: 180, uploadSec: 60 },
  };
  let n = 0;
  api.mockReset().mockImplementation(async (path: string) => {
    if (path === 'field-tracking/me') return me;
    if (path === 'field-tracking/sessions') return { sessionId: `s${++n}`, token: `token-${n}`, endsAt: END, intervals: me.intervals };
    return {};
  });
  uploadImage.mockReset();
  await stopField();
  api.mockClear();
});
afterEach(() => { jest.useRealTimers(); delete process.env.EXPO_PUBLIC_FIELD_TRACKING_ENABLED; });

describe('who is tracked and when', () => {
  it('does nothing at all while the flag is off', async () => {
    delete process.env.EXPO_PUBLIC_FIELD_TRACKING_ENABLED;
    expect(fieldTrackingAvailable()).toBe(false);
    await syncField(USER, true);
    expect(api).not.toHaveBeenCalled();
    expect(Location.startLocationUpdatesAsync).not.toHaveBeenCalled();
    expect(getFieldState().phase).toBe('hidden');
  });
  it('starts by itself after sign-in, with a visible notice and no "always" permission', async () => {
    await syncField(USER, true);
    expect(getFieldState()).toMatchObject({ phase: 'on', endsAt: END });
    const options = (Location.startLocationUpdatesAsync as jest.Mock).mock.calls[0][1];
    expect(options.foregroundService.notificationTitle).toBe('FastQue location is on');
    expect(options.showsBackgroundLocationIndicator).toBe(true);
    expect((Location as unknown as Record<string, unknown>).requestBackgroundPermissionsAsync).toBeUndefined();
    await syncField(USER);
    expect(calls('field-tracking/sessions')).toHaveLength(1);
  });
  it.each([
    ['not switched on for this employee', () => { me.enrolled = false; }, 'hidden'],
    ['notice not accepted', () => { me.notice.accepted = false; }, 'notice'],
    ['outside working hours', () => { me.withinHours = false; }, 'off_hours'],
  ])('stays off: %s', async (_name, change, phase) => {
    change();
    await syncField(USER, true);
    expect(getFieldState().phase).toBe(phase);
    expect(mockPhone.running).toBe(false);
    expect(calls('field-tracking/sessions')).toHaveLength(0);
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });
  it('never starts the service in an app build without the permission for it, which would crash', async () => {
    mockPhone.fgs = false;
    await syncField(USER, true);
    expect(getFieldState().phase).toBe('unsupported');
    expect(Location.startLocationUpdatesAsync).not.toHaveBeenCalled();
  });
  it('reminds the employee when the next working day starts', async () => {
    await syncField(USER, true);
    expect((Notifications.scheduleNotificationAsync as jest.Mock).mock.calls[0][0].trigger.date).toEqual(new Date(me.nextStartAt!));
  });
  it('tells the server when permission is missing, and starts once it is given', async () => {
    Object.assign(mockPhone, { granted: false, canAskAgain: false });
    await syncField(USER, true);
    expect(JSON.parse(calls('field-tracking/sessions')[0][1].body)).toMatchObject({ permission: 'DENIED' });
    expect(getFieldState().phase).toBe('blocked');
    mockPhone.granted = true;
    await syncField(USER);
    expect(sent().flatMap((b) => b.events.map((e: { type: string }) => e.type))).toEqual(['PERMISSION_GRANTED']);
    expect(getFieldState().phase).toBe('on');
  });
  it('stops when another person signs in on the same phone', async () => {
    await syncField(USER, true);
    await syncField('employee-2', false);
    expect(calls('field-tracking/sessions/s1/end')).toHaveLength(1);
    expect(calls('field-tracking/sessions')).toHaveLength(2);
  });
});

describe('recording', () => {
  it('sends points with the upload-only token and never the sign-in token', async () => {
    await syncField(USER, true);
    await go(1);
    const [url, init] = net.mock.calls[0];
    expect(url).toBe('https://api.test/api/v1/field-tracking/ingest');
    expect(init.headers[FIELD_SESSION_HEADER]).toBe('token-1');
    expect(init.headers.Authorization).toBeUndefined();
    expect(() => fieldIngestSchema.parse(JSON.parse(init.body))).not.toThrow();
    expect(queued()).toHaveLength(0);
  });
  it('keeps recording without internet and sends everything later, in order', async () => {
    await syncField(USER, true);
    net.mockRejectedValue(new TypeError('Network request failed'));
    for (let i = 1; i <= 10; i++) await go(i, i * 400);
    expect(getFieldState().waiting).toBe(10);
    net.mockReset().mockResolvedValue(reply(200, { active: true }));
    await go(11, 4400);
    const at = sent().flatMap((b) => b.points.map((p: { at: string }) => p.at));
    expect(at).toHaveLength(11);
    expect(at).toEqual([...at].sort());
    expect(queued()).toHaveLength(0);
  });
  it('splits a long offline day into requests the server accepts', async () => {
    await syncField(USER, true);
    net.mockRejectedValue(new TypeError('Network request failed'));
    for (let i = 1; i <= 85; i++) { jest.setSystemTime(NOW + i * 60_000); await onLocations([fix(i - 0.9, i * 900 - 600), fix(i - 0.1, i * 900 - 300), fix(i - 0.05, i * 900)]); }
    const waiting = queued().length;
    expect(waiting).toBe(85);
    net.mockReset().mockResolvedValue(reply(200, { active: true }));
    await syncField(USER);
    for (const b of sent()) expect(() => fieldIngestSchema.parse(b)).not.toThrow();
    expect(queued()).toHaveLength(0);
  });
  it('stops by itself when working hours end, and records nothing after', async () => {
    await syncField(USER, true);
    await go(1);
    net.mockClear();
    const late = (Date.parse(END) - NOW) / 60_000 + 1;
    await go(late);
    expect(mockPhone.running).toBe(false);
    expect(sent().flatMap((b) => b.points)).toHaveLength(0);
    expect(getFieldState().phase).toBe('off_hours');
    await go(late + 5);
    expect(net).not.toHaveBeenCalled();
  });
  it.each([
    ['the session is over', reply(401, { error: { code: FieldErrorCode.SESSION_ENDED, message: '' } })],
    ['tracking was switched off for the employee', reply(403, { error: { code: FieldErrorCode.NOT_ENROLLED, message: '' } })],
    ['the feature was switched off', reply(404, { error: { code: FieldErrorCode.DISABLED, message: '' } })],
    ['the server closed the session', reply(200, { active: false })],
  ])('stops when the server says %s', async (_n, res) => {
    await syncField(USER, true);
    net.mockReset().mockResolvedValue(res);
    await go(1);
    expect(mockPhone.running).toBe(false);
    expect(queued()).toHaveLength(0);
  });
  it('carries on through an ordinary server problem', async () => {
    await syncField(USER, true);
    net.mockReset().mockResolvedValue(reply(503, { error: { code: 'MAINTENANCE', message: '' } }));
    await go(1);
    expect(mockPhone.running).toBe(true);
    expect(queued()).toHaveLength(1);
  });
  it('reports GPS being switched off and on', async () => {
    await syncField(USER, true);
    mockPhone.gps = false;
    await onLocations([]);
    mockPhone.gps = true;
    await onLocations([]);
    expect(sent().flatMap((b) => b.events.map((e: { type: string }) => e.type))).toEqual(['GPS_DISABLED', 'GPS_ENABLED']);
  });
  it('stops a leftover location service when nobody is on duty', async () => {
    mockPhone.running = true;
    await onLocations([fix(1)]);
    expect(mockPhone.running).toBe(false);
    expect(queued()).toHaveLength(0);
  });
  it('signing out stops recording, sends the last points and ends the session', async () => {
    await syncField(USER, true);
    net.mockRejectedValueOnce(new TypeError('offline'));
    await go(1);
    await stopField();
    expect(mockPhone.running).toBe(false);
    expect(sent().flatMap((b) => b.points)).toHaveLength(2);
    expect(calls('field-tracking/sessions/s1/end')[0][1].body).toBe('{"reason":"LOGOUT"}');
    expect([...mockFiles.keys()].filter((k) => k.endsWith('active.json') || k.includes('/sessions/'))).toEqual([]);
  });
});

describe('visits', () => {
  const visit = { captureId: 'c1', userId: USER, lat: 12.97, lng: 77.59, accuracy: 8, capturedAt: new Date(NOW).toISOString(), mocked: false };
  const photos = () => [...mockFiles.keys()].filter((k) => k.includes('/visits/'));
  it('sends the photo with its place and time and leaves nothing on the phone', async () => {
    uploadImage.mockResolvedValue({ visitId: 'v1' });
    expect(await submitVisit(visit, 'file:///cache/a.jpg')).toEqual({ status: 'sent', result: { visitId: 'v1' } });
    const [path, , fields, name] = uploadImage.mock.calls[0];
    expect([path, name, fields.captureId, fields.lat]).toEqual(['field-tracking/visits', 'photo', 'c1', '12.97']);
    expect(photos()).toEqual([]);
  });
  it('keeps a visit made without internet and sends the same one later', async () => {
    uploadImage.mockRejectedValueOnce(new ApiError(0, { error: { code: 'NETWORK_OFFLINE', message: 'offline' } }));
    expect(await submitVisit(visit, 'file:///cache/a.jpg')).toEqual({ status: 'saved' });
    expect(getFieldState().waitingVisits).toBe(1);
    await sendVisits('employee-2');
    expect(uploadImage).toHaveBeenCalledTimes(1);
    uploadImage.mockResolvedValue({ visitId: 'v1' });
    await sendVisits(USER);
    expect(uploadImage.mock.calls[1][2].captureId).toBe('c1');
    expect(photos()).toEqual([]);
    expect(getFieldState().waitingVisits).toBe(0);
  });
  it('shows the reason when the server refuses a photo', async () => {
    uploadImage.mockRejectedValue(new ApiError(400, { error: { code: 'BAD', message: 'Too old.' } }));
    await expect(submitVisit(visit, 'file:///cache/a.jpg')).rejects.toThrow('Too old.');
    expect(photos()).toEqual([]);
  });
});
