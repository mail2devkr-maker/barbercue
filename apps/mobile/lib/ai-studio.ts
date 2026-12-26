import { useEffect, useState, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { ImagePickerAsset } from 'expo-image-picker';
import {
  AI_STUDIO_LIMITS, AI_STUDIO_PATHS as P, DASHBOARD_PATHS, type AiStudioMediaDto, type AiStudioMediaRole, type AiStudioOverviewDto, type AiStudioProjectDto, type AiStudioRenderDto, type AiStudioSettings,
} from '@barbercue/shared';
import { ApiError, apiDownloadFile, apiFetch, getApiBaseUrl } from './api';
import { hiText } from './hi-text';
import { deleteItem, getItem, setItem } from './secure-storage';

export const studioPath = (salonId: string, path = '') => `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${P.root}${path && `/${path}`}`;
export const projectPath = (salonId: string, id: string, path = '') => studioPath(salonId, `${P.projects}/${id}${path && `/${path}`}`);
/** Server links to private files are relative to the API address. */
export const studioFile = (path: string | null) => (path ? `${getApiBaseUrl()}/${path}` : null);
export const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

/** Whether the menu shows the studio. Off, or a server without it: nothing is shown. */
export function useStudioEnabled(salonId: string | null): boolean {
  const [on, setOn] = useState<string | null>(null);
  useEffect(() => {
    if (!salonId) return undefined;
    let alive = true;
    apiFetch<AiStudioOverviewDto>(studioPath(salonId)).then((o) => { if (alive) setOn(o?.enabled ? salonId : null); }).catch(() => undefined);
    return () => { alive = false; };
  }, [salonId]);
  return on !== null && on === salonId;
}

const HINDI: Record<string, string> = {
  AI_STUDIO_NO_CREDITS: 'इस महीने के सारे क्रेडिट इस्तेमाल हो गए। नए मुफ़्त क्रेडिट 1 तारीख को मिलेंगे।',
  AI_STUDIO_DAILY_LIMIT: 'आज की सीमा पूरी हो गई। कृपया कल फिर बनाएँ।',
  AI_STUDIO_NOT_READY: 'सर्वर अभी तैयार नहीं है। कृपया थोड़ी देर बाद कोशिश करें।',
  AI_STUDIO_MEDIA_BUSY: 'फ़ोटो और वीडियो अभी तैयार हो रहे हैं। कृपया थोड़ा रुकें।',
  AI_STUDIO_NO_MEDIA: 'पहले कम से कम एक फ़ोटो या वीडियो जोड़ें।',
  AI_STUDIO_FILE_TOO_LARGE: 'यह फ़ाइल बहुत बड़ी है।',
  AI_STUDIO_PROJECT_TOO_LARGE: 'इस प्रोजेक्ट की फ़ाइलें बहुत बड़ी हो गई हैं।',
  AI_STUDIO_MEDIA_LIMIT: `एक प्रोजेक्ट में ${AI_STUDIO_LIMITS.maxMediaPerProject} फ़ोटो और वीडियो तक जोड़ सकते हैं।`,
};
export function studioError(e: unknown, hi: boolean): string {
  if (e instanceof ApiError) return (hi && HINDI[e.code] && hiText(HINDI[e.code])) || e.message;
  return hi ? hiText('यह नहीं हो सका। कृपया फिर कोशिश करें।') : 'That did not work. Please try again.';
}

// ---------- Files on the phone ----------

export interface PickedFile { uri: string; name: string; kind: 'PHOTO' | 'VIDEO'; size: number; role: AiStudioMediaRole }
export function toPicked(a: ImagePickerAsset, role: AiStudioMediaRole = 'NONE'): PickedFile {
  const kind = a.type === 'video' || a.mimeType?.startsWith('video/') ? 'VIDEO' : 'PHOTO';
  return { uri: a.uri, kind, role, size: a.fileSize ?? 0, name: (a.fileName || a.uri.split(/[\\/]/).pop() || (kind === 'VIDEO' ? 'video.mp4' : 'photo.jpg')).slice(-150) };
}

interface Reader { size: number; read: (offset: number, length: number) => Promise<Uint8Array>; close: () => void }
async function openFile(uri: string): Promise<Reader> {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    return { size: blob.size, read: async (o, n) => new Uint8Array(await blob.slice(o, o + n).arrayBuffer()), close: () => undefined };
  }
  const file = new File(uri);
  if (!file.exists) throw new FileGoneError();
  const handle = file.open();
  // Only one piece is in memory at a time, so a long video is fine on a small phone.
  return { size: file.size ?? 0, read: async (o, n) => { handle.offset = o; return handle.readBytes(n); }, close: () => handle.close() };
}
export class FileGoneError extends Error {}

// ---------- Uploads, which go on while the owner looks at another screen ----------

export interface UploadState { sent: number; size: number; problem: 'NONE' | 'WAITING' | 'GONE' | 'FAILED'; message?: string }
const uploads = new Map<string, UploadState>();
const listeners = new Set<() => void>();
let snapshot: ReadonlyMap<string, UploadState> = new Map();
const publish = () => { snapshot = new Map(uploads); listeners.forEach((l) => l()); };
const setUpload = (id: string, s: UploadState | null) => { if (s) uploads.set(id, s); else uploads.delete(id); publish(); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useUploads = () => useSyncExternalStore(subscribe, () => snapshot, () => snapshot);

const cancelled = new Set<string>();
/** Where the file of an unfinished upload is, to go on after the app was closed. */
const uriKey = (id: string) => `fastque_studio_upload_${id}`;
let line: Promise<unknown> = Promise.resolve();
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function send(salonId: string, projectId: string, media: AiStudioMediaDto, uri: string): Promise<void> {
  const path = projectPath(salonId, projectId, `${P.media}/${media.id}`);
  const file = await openFile(uri);
  try {
    if (file.size !== media.sizeBytes) throw new FileGoneError();
    let at = media.receivedBytes;
    let misses = 0;
    while (at < file.size) {
      if (cancelled.has(media.id)) return;
      try {
        const body = await file.read(at, Math.min(AI_STUDIO_LIMITS.chunkBytes, file.size - at));
        const r = await apiFetch<{ receivedBytes: number }>(`${path}/${P.chunk}?offset=${at}`, { method: 'PUT', body: body as unknown as BodyInit, headers: { 'Content-Type': 'application/octet-stream' } });
        at = r.receivedBytes;
        misses = 0;
        setUpload(media.id, { sent: at, size: file.size, problem: 'NONE' });
      } catch (e) {
        // No connection, or a busy server: wait and go on from the same place. Anything else is final.
        const again = e instanceof ApiError && (e.status === 0 || e.status === 400 || e.status === 429 || e.status >= 500);
        misses += 1;
        if (!again || misses > 40) throw e;
        setUpload(media.id, { sent: at, size: file.size, problem: 'WAITING' });
        await pause(Math.min(1000 * 2 ** (misses - 1), 15_000));
      }
    }
    await apiFetch(`${path}/${P.complete}`, json('POST'));
  } finally { file.close(); }
}

/** Uploads one file after another. Safe to call again for the same file. */
export function startUpload(salonId: string, projectId: string, media: AiStudioMediaDto, uri: string): Promise<void> {
  const now = uploads.get(media.id);
  if (now && now.problem !== 'FAILED' && now.problem !== 'GONE') return Promise.resolve();
  setUpload(media.id, { sent: media.receivedBytes, size: media.sizeBytes, problem: 'NONE' });
  const job = line.then(async () => {
    try {
      if (!cancelled.has(media.id)) await send(salonId, projectId, media, uri);
      setUpload(media.id, null);
      await deleteItem(uriKey(media.id)).catch(() => undefined);
    } catch (e) {
      setUpload(media.id, cancelled.has(media.id) ? null : { sent: media.receivedBytes, size: media.sizeBytes, problem: e instanceof FileGoneError ? 'GONE' : 'FAILED', message: e instanceof ApiError ? e.message : undefined });
    }
  });
  line = job;
  return job;
}
export async function addFile(salonId: string, projectId: string, f: PickedFile): Promise<AiStudioMediaDto> {
  let size = f.size;
  if (!size || Platform.OS === 'web') { const r = await openFile(f.uri); size = r.size; r.close(); }
  const media = await apiFetch<AiStudioMediaDto>(projectPath(salonId, projectId, P.media), json('POST', { kind: f.kind, name: f.name, sizeBytes: size, role: f.role }));
  if (Platform.OS !== 'web') await setItem(uriKey(media.id), f.uri).catch(() => undefined);
  void startUpload(salonId, projectId, media, f.uri);
  return media;
}
/** Goes on with uploads that were cut off, also after the app was closed. */
export async function resumeUploads(salonId: string, project: AiStudioProjectDto): Promise<void> {
  for (const m of project.media) {
    if (m.status !== 'UPLOADING' || uploads.has(m.id)) continue;
    const uri = await getItem(uriKey(m.id)).catch(() => null);
    if (uri) void startUpload(salonId, project.id, m, uri);
    else setUpload(m.id, { sent: m.receivedBytes, size: m.sizeBytes, problem: 'GONE' });
  }
}
export async function retryUpload(salonId: string, projectId: string, media: AiStudioMediaDto): Promise<void> {
  const uri = await getItem(uriKey(media.id)).catch(() => null);
  if (uri) void startUpload(salonId, projectId, media, uri);
  else setUpload(media.id, { sent: media.receivedBytes, size: media.sizeBytes, problem: 'GONE' });
}
export function forgetUpload(id: string): void {
  cancelled.add(id);
  setUpload(id, null);
  void deleteItem(uriKey(id)).catch(() => undefined);
}

// ---------- Sharing ----------

/** Opens the phone's own share sheet (Instagram, Facebook, WhatsApp and so on) with the finished file. */
export async function shareRender(r: AiStudioRenderDto): Promise<boolean> {
  if (!r.downloadUrl || !(await Sharing.isAvailableAsync())) return false;
  const video = r.kind === 'REEL';
  const uri = await apiDownloadFile(r.downloadUrl, `fastque-${r.id.slice(0, 8)}.${video ? 'mp4' : 'jpg'}`);
  await Sharing.shareAsync(uri, video ? { mimeType: 'video/mp4', UTI: 'public.mpeg-4' } : { mimeType: 'image/jpeg', UTI: 'public.jpeg' });
  return true;
}

// ---------- Undo and redo ----------

export interface History { past: AiStudioSettings[]; now: AiStudioSettings; next: AiStudioSettings[]; lastKey: string; lastAt: number }
export const newHistory = (now: AiStudioSettings): History => ({ past: [], now, next: [], lastKey: '', lastAt: 0 });
export function change(h: History, patch: Partial<AiStudioSettings>, at = Date.now()): History {
  if (Object.entries(patch).every(([k, v]) => h.now[k as keyof AiStudioSettings] === v)) return h;
  const key = Object.keys(patch).join();
  // Typing a word is one step to undo, not one for each letter.
  const same = key === h.lastKey && at - h.lastAt < 1500 && h.past.length > 0;
  return { past: same ? h.past : [...h.past, h.now].slice(-30), now: { ...h.now, ...patch }, next: [], lastKey: key, lastAt: at };
}
export const undo = (h: History): History => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], next: [h.now, ...h.next], lastKey: '', lastAt: 0 } : h);
export const redo = (h: History): History => (h.next.length ? { past: [...h.past, h.now], now: h.next[0], next: h.next.slice(1), lastKey: '', lastAt: 0 } : h);

export const isBusy = (p: AiStudioProjectDto | null) => !!p && (p.media.some((m) => m.status === 'QUEUED' || m.status === 'PROCESSING') || p.renders.some((r) => r.status === 'QUEUED' || r.status === 'RUNNING'));
export function moveItem(ids: string[], id: string, by: -1 | 1): string[] {
  const i = ids.indexOf(id); const j = i + by;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  const out = [...ids]; [out[i], out[j]] = [out[j], out[i]];
  return out;
}
