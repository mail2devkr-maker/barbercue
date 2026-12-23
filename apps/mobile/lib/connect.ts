import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConnectBookingCardDto, ConnectMessageDto } from '@barbercue/shared';
import { ApiError, apiFetch, getApiBaseUrl } from './api';
import { newIdempotencyKey } from './idempotency';
import { useOnlineStatus } from './network-status';
import { getRealtimeSocket, onReconnect } from './realtime';
import { deleteItem, getItem, setItem } from './secure-storage';

/** FastQue Connect client, same rules as the website's lib/connect.ts. The server decides every permission and price. */
type Method = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
export function connectApi<T>(path: string, method: Method = 'GET', body?: unknown): Promise<T> {
  return apiFetch<T>(`connect/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}
/** Signed media addresses are relative to the API root ("connect/media/…"). */
export const mediaUrl = (relative: string) => `${getApiBaseUrl().replace(/\/+$/, '')}/${relative.replace(/^\/+/, '')}`;

export function connectErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    const issues = (err.details as { issues?: { message: string }[] } | undefined)?.issues;
    return issues?.length ? issues.map((i) => i.message).join(' · ') : err.message;
  }
  return 'Something went wrong. Please try again.';
}
/** In the app a failed connection is an ApiError with status 0, not a plain error as on the website. */
export const isOffline = (err: unknown) => !(err instanceof ApiError) || err.status === 0;
const newClientId = () => newIdempotencyKey().replace(/-/g, '').slice(0, 32);

export interface ConnectDetail {
  id: string;
  kind: string;
  side: 'CUSTOMER' | 'SALON';
  role: string | null;
  card: ConnectBookingCardDto | null;
  lifecycle: { status: 'ACTIVE' | 'READ_ONLY'; writableUntil: string | null; reason: string | null };
  presence: { online: boolean | null; lastActiveAt: string | null };
  lastMessageSeq: number;
  muted: boolean;
  archived: boolean;
  pinned?: boolean;
  favourite?: boolean;
  labels?: string[];
  blockedByMe: boolean;
  blockedByOther: boolean;
  hasOpenComplaint: boolean;
  flags: { ai: boolean; actions: boolean; quotations: boolean; translation: boolean; location: boolean };
  title?: string;
  priority?: string;
  awaiting?: string;
  tags?: string[];
  sentiment?: string | null;
  sentimentReason?: string | null;
  summary?: string | null;
  assignedToUserId?: string | null;
  replyingNow?: { userId: string; name: string } | null;
  canAssign?: boolean;
  staff?: { userId: string; name: string; role: string }[];
}

/** Messages typed while offline stay on this phone and are retried with the same id, so none is ever sent twice. */
export interface Pending { clientMessageId: string; body: string; replyToId?: string; createdAt: string; failed?: string }
const pendingKey = (id: string) => `fq-connect-pending.${id}`;
async function readPending(id: string): Promise<Pending[]> {
  try {
    return JSON.parse((await getItem(pendingKey(id))) ?? '[]') as Pending[];
  } catch {
    return [];
  }
}
async function writePending(id: string, list: Pending[]): Promise<void> {
  try {
    if (list.length) await setItem(pendingKey(id), JSON.stringify(list.slice(-20)));
    else await deleteItem(pendingKey(id));
  } catch {
    /* storage unavailable: the message stays on screen for this visit */
  }
}

type Page = { messages: ConnectMessageDto[]; hasMore: boolean };

/** One conversation: messages by page, live updates, catch-up after a reconnect, offline queue, read receipts. */
export function useConversation(id: string) {
  const [detail, setDetail] = useState<ConnectDetail | null>(null);
  const [messages, setMessages] = useState<ConnectMessageDto[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const online = useOnlineStatus();
  const lastSeq = useRef(0);
  const shown = useRef<ConnectMessageDto[]>([]);
  const queue = useRef<Pending[]>([]);
  const flushing = useRef(false);
  const alive = useRef(true);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback((list: ConnectMessageDto[]) => {
    shown.current = list;
    setMessages(list);
  }, []);
  const saveQueue = useCallback((list: Pending[]) => {
    queue.current = list;
    if (alive.current) setPending(list);
    void writePending(id, list);
  }, [id]);

  const loadDetail = useCallback(async () => {
    try {
      const d = await connectApi<ConnectDetail>(`conversations/${id}`);
      if (!alive.current) return;
      setDetail(d);
      setError(null);
    } catch (e) {
      if (alive.current) setError(connectErrorText(e));
    }
  }, [id]);

  const loadLatest = useCallback(async () => {
    try {
      const r = await connectApi<Page>(`conversations/${id}/messages?limit=40`);
      if (!alive.current) return;
      // Older pages already on screen stay there; the newest page replaces its own part of the list.
      const first = r.messages[0]?.seq ?? 0;
      const older = shown.current.filter((m) => m.seq < first);
      if (older.length > 0 && older[older.length - 1].seq >= first - 1) show([...older, ...r.messages]);
      else {
        show(r.messages);
        setHasMore(r.hasMore);
      }
      lastSeq.current = r.messages.length ? r.messages[r.messages.length - 1].seq : 0;
      if (lastSeq.current) void connectApi(`conversations/${id}/read`, 'POST', { seq: lastSeq.current }).catch(() => undefined);
    } catch (e) {
      if (alive.current) setError(connectErrorText(e));
    }
  }, [id, show]);

  const loadOlder = useCallback(async () => {
    const top = shown.current[0]?.seq;
    if (top === undefined) return;
    try {
      const r = await connectApi<Page>(`conversations/${id}/messages?limit=40&before=${top}`);
      if (!alive.current) return;
      const now = shown.current;
      show([...r.messages.filter((x) => x.seq < (now[0]?.seq ?? Infinity)), ...now]);
      setHasMore(r.hasMore);
    } catch (e) {
      if (alive.current) setError(connectErrorText(e));
    }
  }, [id, show]);

  const refresh = useCallback(async () => {
    await Promise.all([loadDetail(), loadLatest()]);
  }, [loadDetail, loadLatest]);

  /** retryId: also try a message the server refused earlier (the owner tapped Retry). */
  const flush = useCallback(async (retryId?: string) => {
    if (flushing.current) return;
    flushing.current = true;
    let sent = false;
    try {
      for (const p of [...queue.current]) {
        if (p.failed && p.clientMessageId !== retryId) continue;
        try {
          await connectApi(`conversations/${id}/messages`, 'POST', { clientMessageId: p.clientMessageId, body: p.body, replyToId: p.replyToId });
          sent = true;
          saveQueue(queue.current.filter((x) => x.clientMessageId !== p.clientMessageId));
        } catch (e) {
          if (isOffline(e)) break;
          saveQueue(queue.current.map((x) => (x.clientMessageId === p.clientMessageId ? { ...x, failed: connectErrorText(e) } : x)));
        }
      }
    } finally {
      flushing.current = false;
    }
    if (sent) void loadLatest();
  }, [id, loadLatest, saveQueue]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    void readPending(id).then((list) => {
      if (!alive.current) return;
      queue.current = list;
      setPending(list);
      void flush();
    });
    const s = getRealtimeSocket();
    const mine = (fn: () => void) => (p: { conversationId: string }) => { if (p.conversationId === id) fn(); };
    const onMsg = mine(() => { setTyping(false); void loadLatest(); });
    const onUpd = mine(() => void refresh());
    const onRead = mine(() => void loadLatest());
    const onTyping = mine(() => {
      setTyping(true);
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping(false), 4000);
    });
    s.on('connect.message', onMsg);
    s.on('connect.updated', onUpd);
    s.on('connect.read', onRead);
    s.on('connect.typing', onTyping);
    const offRe = onReconnect(() => { void refresh(); void flush(); });
    // A slow safety net for a missed live update.
    const poll = setInterval(() => void loadDetail(), 60_000);
    return () => {
      alive.current = false;
      s.off('connect.message', onMsg);
      s.off('connect.updated', onUpd);
      s.off('connect.read', onRead);
      s.off('connect.typing', onTyping);
      offRe();
      clearInterval(poll);
      if (typingTimer.current) clearTimeout(typingTimer.current);
    };
  }, [id, refresh, flush, loadLatest, loadDetail]);
  useEffect(() => { if (online) void flush(); }, [online, flush]);

  const send = useCallback(async (input: { body?: string; replyToId?: string; attachmentIds?: string[]; templateKey?: string }) => {
    const clientMessageId = newClientId();
    try {
      await connectApi(`conversations/${id}/messages`, 'POST', { clientMessageId, lastSeenSeq: lastSeq.current, ...input });
    } catch (e) {
      if (isOffline(e) && input.body && !input.attachmentIds?.length) {
        saveQueue([...queue.current, { clientMessageId, body: input.body, replyToId: input.replyToId, createdAt: new Date().toISOString() }]);
        return;
      }
      throw e;
    }
    await loadLatest();
    void loadDetail();
  }, [id, loadLatest, loadDetail, saveQueue]);

  const discardPending = useCallback((clientMessageId: string) => saveQueue(queue.current.filter((p) => p.clientMessageId !== clientMessageId)), [saveQueue]);

  const lastTypingSent = useRef(0);
  const notifyTyping = useCallback(() => {
    if (Date.now() - lastTypingSent.current < 3000) return;
    lastTypingSent.current = Date.now();
    void connectApi(`conversations/${id}/typing`, 'POST').catch(() => undefined);
  }, [id]);

  return { detail, messages, hasMore, error, typing, pending, send, refresh, loadOlder, flush, discardPending, notifyTyping };
}

const IST = { timeZone: 'Asia/Kolkata' } as const;
export const msgTime = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { ...IST, hour: 'numeric', minute: '2-digit' });
export const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { ...IST, weekday: 'short', day: 'numeric', month: 'short' });
export const whenLabel = (iso: string) => new Date(iso).toLocaleString('en-IN', { ...IST, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
