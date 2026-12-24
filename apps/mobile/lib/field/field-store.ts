import * as FileSystem from 'expo-file-system/legacy';
import type { FieldDeviceEvent, FieldMeDto, FieldPermission, FieldPointInput } from '@barbercue/shared';
import type { FieldTrail } from './field-rules';

/**
 * Tracking state on the phone. Small files rather than the secure store, because the secure store cannot
 * be read while an iPhone is locked, which is exactly when background tracking runs. The only secret here
 * is the upload-only token of today's session. Every recorded point is its own file: a crash or a full
 * battery can never damage points that were already saved.
 */
export interface StoredSession {
  sessionId: string;
  userId: string;
  token: string;
  endsAt: string;
  intervals: FieldMeDto['intervals'];
  trail: FieldTrail;
  permission: FieldPermission;
  gpsEnabled: boolean;
  lastUploadAt: number;
}
export interface QueueItem { sessionId: string; points: FieldPointInput[]; events: { type: FieldDeviceEvent; at: string }[] }
export interface StoredVisit { captureId: string; userId: string; lat: number; lng: number; accuracy: number; capturedAt: string; mocked: boolean }

const root = () => `${FileSystem.documentDirectory ?? ''}field-tracking/`;
const dir = (name: 'sessions' | 'queue' | 'visits') => `${root()}${name}/`;
const ACTIVE = 'active.json';

async function ensure(path: string): Promise<void> {
  await FileSystem.makeDirectoryAsync(path, { intermediates: true }).catch(() => undefined);
}
async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await FileSystem.readAsStringAsync(path)) as T;
  } catch {
    return null;
  }
}
async function writeJson(folder: string, name: string, value: unknown): Promise<void> {
  await ensure(folder);
  // Written beside the target and moved over it, so a half-written file is never read.
  const temp = `${folder}${name}.tmp`;
  await FileSystem.writeAsStringAsync(temp, JSON.stringify(value));
  await FileSystem.moveAsync({ from: temp, to: `${folder}${name}` });
}
const remove = (path: string) => FileSystem.deleteAsync(path, { idempotent: true }).catch(() => undefined);
async function list(folder: string): Promise<string[]> {
  return (await FileSystem.readDirectoryAsync(folder).catch(() => [] as string[])).filter((n) => n.endsWith('.json')).sort();
}

export async function deviceId(create: () => string): Promise<string> {
  const saved = await readJson<{ id: string }>(`${root()}device.json`);
  if (saved?.id) return saved.id;
  const id = create();
  await writeJson(root(), 'device.json', { id });
  return id;
}

// ---------- Sessions ----------

export const loadActive = () => readJson<StoredSession>(`${root()}${ACTIVE}`);
export async function saveActive(s: StoredSession): Promise<void> {
  await writeJson(root(), ACTIVE, s);
}
/** The token is kept beside the queue, so points saved without internet can still be sent after the day ends. */
export async function saveToken(s: Pick<StoredSession, 'sessionId' | 'token'>): Promise<void> {
  await writeJson(dir('sessions'), `${s.sessionId}.json`, { token: s.token });
}
export const loadToken = async (sessionId: string) => (await readJson<{ token: string }>(`${dir('sessions')}${sessionId}.json`))?.token ?? null;
export const clearActive = () => remove(`${root()}${ACTIVE}`);
export const dropToken = (sessionId: string) => remove(`${dir('sessions')}${sessionId}.json`);

// ---------- Points waiting to be sent ----------

let counter = 0;
export async function enqueue(item: QueueItem): Promise<void> {
  const name = `${Date.now()}-${String(counter++ % 10_000).padStart(4, '0')}.json`;
  await writeJson(dir('queue'), name, item);
}
export const queueNames = () => list(dir('queue'));
export const readQueue = (name: string) => readJson<QueueItem>(`${dir('queue')}${name}`);
export async function dropQueue(names: readonly string[]): Promise<void> {
  for (const n of names) await remove(`${dir('queue')}${n}`);
}
export const queuedAt = (name: string) => Number(name.split('-')[0]);
export async function tokenSessions(): Promise<string[]> {
  return (await list(dir('sessions'))).map((n) => n.replace(/\.json$/, ''));
}

// ---------- Visits waiting to be sent ----------

export const visitPhoto = (captureId: string) => `${dir('visits')}${captureId}.jpg`;
export async function saveVisit(v: StoredVisit, photoUri: string): Promise<void> {
  await ensure(dir('visits'));
  await FileSystem.copyAsync({ from: photoUri, to: visitPhoto(v.captureId) });
  await writeJson(dir('visits'), `${v.captureId}.json`, v);
}
export async function loadVisits(): Promise<StoredVisit[]> {
  const found = await Promise.all((await list(dir('visits'))).map((n) => readJson<StoredVisit>(`${dir('visits')}${n}`)));
  return found.filter((v): v is StoredVisit => v !== null).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
}
export async function dropVisit(captureId: string): Promise<void> {
  await remove(`${dir('visits')}${captureId}.json`);
  await remove(visitPhoto(captureId));
}
