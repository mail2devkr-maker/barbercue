import { AppState, PermissionsAndroid, Platform, type Permission } from 'react-native';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import {
  FIELD_MAX_BATCH,
  FIELD_PATHS,
  FIELD_SESSION_HEADER,
  FieldErrorCode,
  type FieldDeviceEvent,
  type FieldIngestResult,
  type FieldMeDto,
  type FieldPermission,
  type FieldSessionStartDto,
  type FieldVisitResultDto,
} from '@barbercue/shared';
import { ApiError, NativeUploadError, apiFetch, apiUploadImage, getApiBaseUrl } from '../api';
import { isFieldTrackingEnabled } from '../feature-flags';
import { hasExpoNativeModule } from '../native-availability';
import { fieldText } from './field-hindi';
import { EMPTY_TRAIL, considerFix, type RawFix } from './field-rules';
import * as store from './field-store';

/**
 * Field sales tracking on the phone. Runs only for a signed-in field employee who was switched on by an
 * admin, accepted the notice, and is inside working hours. The server checks all of that again.
 * docs/field-tracking/ explains the phone-side limits.
 */
export const FIELD_TASK = 'fastque-field-location';
const REMINDER_ID = 'field-work-start';
const CHANNEL_ID = 'field-work';
const KEEP_UNSENT_MS = 72 * 3_600_000;
const UPLOAD_TIMEOUT_MS = 20_000;
const LOGOUT_WAIT_MS = 5_000;
/** An iPhone with "Precise Location" off reports circles of several kilometres. */
const APPROXIMATE_METERS = 1_000;

export type FieldPhase = 'loading' | 'hidden' | 'notice' | 'off_hours' | 'on' | 'blocked' | 'unsupported';
export interface FieldState {
  phase: FieldPhase;
  me: FieldMeDto | null;
  permission: FieldPermission | null;
  gpsEnabled: boolean;
  endsAt: string | null;
  lastRecordedAt: number | null;
  lastUploadAt: number | null;
  /** Points not sent yet. */
  waiting: number;
  waitingVisits: number;
  /** A photo the server refused, or a start that failed. One steady line, cleared by the next success. */
  error: string | null;
}
const INITIAL: FieldState = { phase: 'loading', me: null, permission: null, gpsEnabled: true, endsAt: null, lastRecordedAt: null, lastUploadAt: null, waiting: 0, waitingVisits: 0, error: null };

let state = INITIAL;
const listeners = new Set<() => void>();
export const getFieldState = () => state;
export function subscribeFieldState(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
function publish(patch: Partial<FieldState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

/** The background task and the open app share the same files: one at a time. */
let chain: Promise<unknown> = Promise.resolve();
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const run = chain.then(work, work);
  chain = run.catch(() => undefined);
  return run;
}

export function fieldTrackingAvailable(): boolean {
  return isFieldTrackingEnabled() && Platform.OS !== 'web' && hasExpoNativeModule('ExpoTaskManager') && hasExpoNativeModule('ExpoLocation');
}

/**
 * A normal customer build has the code but not the permission to run a location service, and Android closes
 * an app that starts one anyway. iPhones refuse with an ordinary error instead, handled where it starts.
 */
async function buildAllowsBackground(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const version = Number(Platform.Version);
  const needed = version >= 34 ? 'android.permission.FOREGROUND_SERVICE_LOCATION' : version >= 28 ? 'android.permission.FOREGROUND_SERVICE' : null;
  return needed === null || PermissionsAndroid.check(needed as Permission);
}

/** Must run while the app's code loads: the phone may start the app only to deliver a location. */
export function defineFieldTask(): void {
  if (!fieldTrackingAvailable()) return;
  // Loaded only after the check above: older installs do not contain this native module.
  const TaskManager = require('expo-task-manager') as typeof import('expo-task-manager');
  TaskManager.defineTask<{ locations?: RawFix[] }>(FIELD_TASK, async ({ data, error }) => {
    await onLocations(error ? [] : (data?.locations ?? [])).catch(() => undefined);
  });
}

// ---------- Recording ----------

async function deviceStatus(): Promise<{ permission: FieldPermission; gpsEnabled: boolean; canAsk: boolean }> {
  const [p, gpsEnabled] = await Promise.all([Location.getForegroundPermissionsAsync(), Location.hasServicesEnabledAsync().catch(() => true)]);
  const permission: FieldPermission = !p.granted ? 'DENIED' : p.android && p.android.accuracy !== 'fine' ? 'APPROXIMATE' : 'GRANTED';
  return { permission, gpsEnabled, canAsk: p.canAskAgain };
}

const PERMISSION_EVENT: Record<FieldPermission, FieldDeviceEvent> = { DENIED: 'PERMISSION_REVOKED', APPROXIMATE: 'PERMISSION_REDUCED', GRANTED: 'PERMISSION_GRANTED' };

/** Notes a changed permission or GPS switch, so the manager's screen explains a gap instead of guessing. */
async function noteDevice(s: store.StoredSession, now: number, seen: { permission: FieldPermission; gpsEnabled: boolean }): Promise<boolean> {
  const events: store.QueueItem['events'] = [];
  const at = new Date(now).toISOString();
  if (seen.permission !== s.permission) events.push({ type: PERMISSION_EVENT[seen.permission], at });
  if (seen.gpsEnabled !== s.gpsEnabled) events.push({ type: seen.gpsEnabled ? 'GPS_ENABLED' : 'GPS_DISABLED', at });
  if (!events.length) return false;
  s.permission = seen.permission;
  s.gpsEnabled = seen.gpsEnabled;
  await store.enqueue({ sessionId: s.sessionId, points: [], events });
  await store.saveActive(s);
  publish({ permission: s.permission, gpsEnabled: s.gpsEnabled });
  return true;
}

/** Called for every delivery from the phone, also when the screen is locked or the app was started for it. */
export function onLocations(fixes: readonly RawFix[], now = Date.now()): Promise<void> {
  return exclusive(async () => {
    const s = await store.loadActive();
    if (!s) return stopUpdates();
    const end = Date.parse(s.endsAt);
    const points = [];
    for (const fix of [...fixes].sort((a, b) => a.timestamp - b.timestamp)) {
      if (fix.timestamp >= end) continue;
      const kept = considerFix(s.trail, fix, s.intervals);
      s.trail = kept.trail;
      if (kept.point) points.push(kept.point);
    }
    if (points.length) {
      await store.enqueue({ sessionId: s.sessionId, points, events: [] });
      publish({ lastRecordedAt: s.trail.lastKeptAt });
    }
    await store.saveActive(s);
    if (now >= end) return finish('ended');
    const status = await deviceStatus().catch(() => null);
    let changed = false;
    if (status) {
      const last = fixes[fixes.length - 1];
      const vague = Platform.OS === 'ios' && status.permission === 'GRANTED' && (last ? (last.coords.accuracy ?? 0) >= APPROXIMATE_METERS : s.permission === 'APPROXIMATE');
      changed = await noteDevice(s, now, { permission: vague ? 'APPROXIMATE' : status.permission, gpsEnabled: status.gpsEnabled });
    }
    if (changed || now - s.lastUploadAt >= s.intervals.uploadSec * 1000 - 1_000) await upload(now);
  });
}

// ---------- Sending ----------

type SendOutcome = 'sent' | 'over' | 'bad' | 'later';

async function sendBatch(token: string, body: { points: unknown[]; events: unknown[] }): Promise<SendOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
  try {
    const res = await fetch(`${getApiBaseUrl()}/${FIELD_PATHS.root}/${FIELD_PATHS.ingest}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [FIELD_SESSION_HEADER]: token },
      body: JSON.stringify({ sentAt: new Date().toISOString(), ...body }),
      signal: controller.signal,
    });
    if (res.ok) return ((await res.json()) as FieldIngestResult).active ? 'sent' : 'over';
    if (res.status === 400 || res.status === 413) return 'bad';
    if (res.status === 401 || res.status === 403) return 'over';
    // "Switched off by FastQue" stops tracking; any other trouble (a deploy, a busy server) does not.
    return (await res.text()).includes(FieldErrorCode.DISABLED) ? 'over' : 'later';
  } catch {
    return 'later';
  } finally {
    clearTimeout(timer);
  }
}

/** Sends everything waiting, oldest first. Must be called inside `exclusive`. */
async function upload(now = Date.now()): Promise<void> {
  const active = await store.loadActive();
  let names = await store.queueNames();
  const stale = names.filter((n) => now - store.queuedAt(n) > KEEP_UNSENT_MS);
  await store.dropQueue(stale);
  names = names.filter((n) => !stale.includes(n));
  let activeOver = false;
  let online = true;
  while (names.length && online) {
    const batch: string[] = [];
    const body: { points: store.QueueItem['points']; events: store.QueueItem['events'] } = { points: [], events: [] };
    let sessionId: string | null = null;
    for (const name of names) {
      const item = await store.readQueue(name);
      if (item && sessionId && item.sessionId !== sessionId) break;
      if (item && (body.points.length + item.points.length > FIELD_MAX_BATCH || body.events.length + item.events.length > 50)) {
        if (batch.length) break;
        // One delivery larger than a whole request: only after hours without the app running.
        item.points = item.points.slice(-FIELD_MAX_BATCH);
      }
      batch.push(name);
      if (!item) continue;
      sessionId = item.sessionId;
      body.points.push(...item.points);
      body.events.push(...item.events);
    }
    const token = sessionId ? await store.loadToken(sessionId) : null;
    const outcome = token ? await sendBatch(token, body) : 'bad';
    if (outcome === 'later') {
      online = false;
      break;
    }
    if (outcome === 'over' && sessionId === active?.sessionId) activeOver = true;
    await store.dropQueue(batch);
    names = names.slice(batch.length);
    if (outcome === 'sent' && sessionId === active?.sessionId && active) {
      active.lastUploadAt = now;
      await store.saveActive(active);
      publish({ lastUploadAt: now });
    }
  }
  publish({ waiting: names.length });
  if (!names.length) for (const id of await store.tokenSessions()) if (id !== active?.sessionId) await store.dropToken(id);
  if (activeOver) await finish('refused');
}

async function stopUpdates(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(FIELD_TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(FIELD_TASK).catch(() => undefined);
}

/** Ends recording on this phone. Must be called inside `exclusive`. */
async function finish(why: 'ended' | 'refused' | 'logout'): Promise<void> {
  await stopUpdates();
  await store.clearActive();
  if (why === 'ended') await upload();
  publish({ phase: why === 'logout' ? 'loading' : 'off_hours', endsAt: null });
}

// ---------- Starting and stopping ----------

async function remindNextDay(nextStartAt: string | null): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(REMINDER_ID).catch(() => undefined);
  if (!nextStartAt || Date.parse(nextStartAt) <= Date.now()) return;
  if (Platform.OS === 'android')
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, { name: fieldText('Working day reminders'), importance: Notifications.AndroidImportance.DEFAULT });
  await Notifications.scheduleNotificationAsync({
    identifier: REMINDER_ID,
    content: { title: fieldText('Your FastQue working day starts now'), body: fieldText('Open the app so your visits can be recorded.') },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(nextStartAt), channelId: CHANNEL_ID },
  }).catch(() => undefined);
}

async function startUpdates(s: store.StoredSession): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(FIELD_TASK).catch(() => false)) return;
  await Location.startLocationUpdatesAsync(FIELD_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: s.intervals.movingSec * 1000,
    distanceInterval: 0,
    deferredUpdatesInterval: s.intervals.movingSec * 1000,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: fieldText('FastQue location is on'),
      notificationBody: fieldText('Recording your work location until {0}. Sign out to stop.', clock(s.endsAt)),
      notificationColor: '#f20a83',
      killServiceOnDestroy: false,
    },
  });
}

export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}

let syncing: Promise<void> | null = null;
/** Brings the phone in line with what the server says. Called at sign-in and whenever the app is opened. */
export function syncField(userId: string, ask = false): Promise<void> {
  syncing ??= runSync(userId, ask).finally(() => {
    syncing = null;
  });
  return syncing;
}

async function runSync(userId: string, ask: boolean): Promise<void> {
  if (!fieldTrackingAvailable()) {
    publish({ phase: isFieldTrackingEnabled() && Platform.OS !== 'web' ? 'unsupported' : 'hidden' });
    return;
  }
  const previous = await store.loadActive();
  if (previous && previous.userId !== userId) await stopField();
  let me: FieldMeDto;
  try {
    me = await apiFetch<FieldMeDto>(`${FIELD_PATHS.root}/${FIELD_PATHS.me}`);
  } catch (err) {
    // No internet: a session that is already running simply carries on and saves its points.
    const refused = err instanceof ApiError && (err.code === FieldErrorCode.DISABLED || err.status === 403);
    if (refused) {
      await exclusive(() => finish('refused'));
      publish({ phase: 'hidden', error: null });
    } else {
      const active = await store.loadActive();
      if (active) await resumeLocal(active);
      publish({ error: active ? null : 'Your work location could not be started. Check your internet; the app tries again by itself.' });
    }
    return;
  }
  publish({ me });
  if (!me.enrolled) {
    await exclusive(() => finish('refused'));
    publish({ phase: 'hidden', error: null });
    return;
  }
  await remindNextDay(me.nextStartAt);
  void sendVisits(userId);
  if (!me.notice.accepted) {
    await exclusive(() => finish('refused'));
    publish({ phase: 'notice', error: null });
    return;
  }
  if (!me.withinHours) {
    await exclusive(async () => (await store.loadActive()) ? finish('ended') : upload());
    publish({ phase: 'off_hours', error: null });
    return;
  }
  if (!(await buildAllowsBackground())) {
    publish({ phase: 'unsupported' });
    return;
  }
  let status = await deviceStatus();
  if (status.permission === 'DENIED' && status.canAsk && ask) {
    await Location.requestForegroundPermissionsAsync();
    status = await deviceStatus();
  }
  // Android shows the "location is on" notice only when notifications are allowed.
  if (ask && status.permission !== 'DENIED') await Notifications.requestPermissionsAsync().catch(() => undefined);

  let active = await store.loadActive();
  if (!active || Date.parse(active.endsAt) <= Date.now()) {
    try {
      const started = await apiFetch<FieldSessionStartDto>(`${FIELD_PATHS.root}/${FIELD_PATHS.sessions}`, {
        method: 'POST',
        body: JSON.stringify({
          deviceId: await store.deviceId(randomUUID),
          platform: Platform.OS,
          appVersion: Constants.expoConfig?.version,
          permission: status.permission,
          gpsEnabled: status.gpsEnabled,
        }),
      });
      const fresh: store.StoredSession = {
        sessionId: started.sessionId,
        token: started.token,
        endsAt: started.endsAt,
        intervals: started.intervals,
        userId,
        trail: EMPTY_TRAIL,
        permission: status.permission,
        gpsEnabled: status.gpsEnabled,
        lastUploadAt: 0,
      };
      await exclusive(async () => {
        await store.saveToken(fresh);
        await store.saveActive(fresh);
      });
      active = fresh;
    } catch (err) {
      publish({ error: err instanceof ApiError ? err.message : 'Your work location could not be started. The app tries again by itself.' });
      return;
    }
  } else {
    const current = active;
    await exclusive(async () => {
      await noteDevice(current, Date.now(), status);
      await upload();
    });
    // The server may have just said this session is over (switched off, or started on another phone).
    active = await store.loadActive();
    if (!active) return;
  }
  await resumeLocal(active, status);
}

async function resumeLocal(active: store.StoredSession, known?: { permission: FieldPermission; gpsEnabled: boolean }): Promise<void> {
  const status = known ?? (await deviceStatus());
  const common = { permission: status.permission, gpsEnabled: status.gpsEnabled, endsAt: active.endsAt, lastRecordedAt: active.trail.lastKeptAt, lastUploadAt: active.lastUploadAt || null };
  if (status.permission === 'DENIED' || !status.gpsEnabled) {
    publish({ ...common, phase: 'blocked', error: null });
    return;
  }
  // Android only allows a location service to start while the app is on screen.
  if (AppState.currentState !== 'active' && !(await Location.hasStartedLocationUpdatesAsync(FIELD_TASK).catch(() => false))) return;
  try {
    await startUpdates(active);
    publish({ ...common, phase: status.permission === 'APPROXIMATE' ? 'blocked' : 'on', error: null });
  } catch {
    publish({ ...common, phase: 'unsupported' });
  }
}

export async function acceptFieldNotice(userId: string): Promise<void> {
  await apiFetch<FieldMeDto>(`${FIELD_PATHS.root}/${FIELD_PATHS.notice}`, { method: 'POST' });
  await syncing;
  await syncField(userId, true);
}

/** Signing out: recording stops first, then the last points and the sign-out are sent if there is internet. */
export async function stopField(): Promise<void> {
  if (!fieldTrackingAvailable()) return;
  await stopUpdates();
  const active = await store.loadActive();
  await Notifications.cancelScheduledNotificationAsync(REMINDER_ID).catch(() => undefined);
  if (active) {
    const goodbye = (async () => {
      await exclusive(() => upload());
      await apiFetch(`${FIELD_PATHS.root}/${FIELD_PATHS.sessions}/${active.sessionId}/${FIELD_PATHS.end}`, { method: 'POST', body: JSON.stringify({ reason: 'LOGOUT' }) });
    })().catch(() => undefined);
    await Promise.race([goodbye, new Promise((r) => setTimeout(r, LOGOUT_WAIT_MS))]);
    await store.clearActive();
    // The token stays only while something recorded before the sign-out still has to be sent.
    if (!(await store.queueNames()).length) await store.dropToken(active.sessionId);
  }
  state = INITIAL;
  publish({});
}

/** Points left over from an earlier day or a sign-out without internet. */
export function flushField(): Promise<void> {
  return exclusive(() => upload());
}

// ---------- Visits ----------

export type VisitOutcome = { status: 'sent'; result: FieldVisitResultDto } | { status: 'saved' };

async function sendVisit(v: store.StoredVisit): Promise<FieldVisitResultDto> {
  return apiUploadImage<FieldVisitResultDto>(
    `${FIELD_PATHS.root}/${FIELD_PATHS.visits}`,
    { uri: store.visitPhoto(v.captureId), name: 'storefront.jpg', type: 'image/jpeg' },
    {
      captureId: v.captureId,
      lat: String(v.lat),
      lng: String(v.lng),
      accuracy: String(v.accuracy),
      capturedAt: v.capturedAt,
      sentAt: new Date().toISOString(),
      mocked: String(v.mocked),
    },
    'photo',
  );
}
/** Trying again can help: no internet, server trouble, too many requests, or signed out meanwhile. */
const worthRetrying = (err: unknown) => err instanceof NativeUploadError || !(err instanceof ApiError) || err.status === 0 || err.status === 401 || err.status === 429 || err.status >= 500;

/** Saves the visit on the phone first, so a lost connection or a closed app never loses it. */
export async function submitVisit(v: store.StoredVisit, photoUri: string): Promise<VisitOutcome> {
  await store.saveVisit(v, photoUri);
  sending.add(v.captureId);
  try {
    const result = await sendVisit(v);
    await store.dropVisit(v.captureId);
    return { status: 'sent', result };
  } catch (err) {
    if (worthRetrying(err)) {
      publish({ waitingVisits: (await store.loadVisits()).length });
      return { status: 'saved' };
    }
    await store.dropVisit(v.captureId);
    throw err;
  } finally {
    sending.delete(v.captureId);
  }
}

const sending = new Set<string>();
let sendingAll: Promise<void> | null = null;
export function sendVisits(userId: string): Promise<void> {
  sendingAll ??= (async () => {
    for (const v of await store.loadVisits()) {
      if (sending.has(v.captureId)) continue;
      if (Date.now() - Date.parse(v.capturedAt) > KEEP_UNSENT_MS) {
        await store.dropVisit(v.captureId);
        publish({ error: 'A saved visit was more than 3 days old and could not be sent.' });
        continue;
      }
      if (v.userId !== userId) continue;
      try {
        await sendVisit(v);
        await store.dropVisit(v.captureId);
      } catch (err) {
        if (worthRetrying(err)) break;
        await store.dropVisit(v.captureId);
        publish({ error: `A saved visit was not accepted: ${(err as ApiError).message}` });
      }
    }
    publish({ waitingVisits: (await store.loadVisits()).filter((v) => v.userId === userId).length });
  })()
    .catch(() => undefined)
    .finally(() => {
      sendingAll = null;
    });
  return sendingAll;
}
