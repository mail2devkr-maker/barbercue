import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { DASHBOARD_PATHS, type CapacitySummaryDto, type OwnerInsightsDto, type OwnerOverviewDto } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../../lib/api';
import { setForegroundInterval } from '../../../lib/foreground-interval';
import { locationNudge, parseLocation, type LocationNudge } from '../../../lib/location-proposal';
import { getRealtimeSocket, joinSalonRoom, onReconnect } from '../../../lib/realtime';

export const salonPath = (salonId: string, rest: string) => `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${rest}`;

const REFRESH_MS = 60_000;
/** Several realtime events often arrive together (assign = queue + staff); ask the server once. */
const EVENT_SETTLE_MS = 700;
const LIVE_EVENTS = ['queue.updated', 'staff.status.changed', 'booking.created', 'booking.cancelled', 'booking.rescheduled'] as const;

export interface OverviewState {
  overview: OwnerOverviewDto | null;
  capacity: CapacitySummaryDto | null;
  location: LocationNudge | null;
  overviewError: string | null;
  capacityFailed: boolean;
  loading: boolean;
  reload: () => Promise<void>;
  setTarget: (target: number | null) => void;
}

/**
 * Everything the Overview tab shows, from the existing overview, capacity and location endpoints. Loads on
 * focus, after live queue / booking / staff events, when the connection or the app comes back, and once a
 * minute while the dashboard is on screen (so "today" also moves on after midnight). A failed refresh keeps the
 * last numbers. `owner` false: a shop where this person only works, whose money the server does not share.
 */
export function useOverviewData(salonId: string | null, owner: boolean, loadErrorText: string): OverviewState {
  const focused = useIsFocused();
  const [overview, setOverview] = useState<OwnerOverviewDto | null>(null);
  const [capacity, setCapacity] = useState<CapacitySummaryDto | null>(null);
  const [location, setLocation] = useState<LocationNudge | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [capacityFailed, setCapacityFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const request = useRef(0);
  const errorText = useRef(loadErrorText);
  errorText.current = loadErrorText;

  useEffect(() => {
    request.current += 1;
    setOverview(null);
    setCapacity(null);
    setLocation(null);
    setOverviewError(null);
    setCapacityFailed(false);
    setLoading(true);
  }, [salonId, owner]);

  const reload = useCallback(async () => {
    if (!salonId) return;
    const id = ++request.current;
    const current = () => id === request.current;
    await Promise.all([
      owner
        ? apiFetch<OwnerOverviewDto>(salonPath(salonId, 'overview'))
          .then((next) => { if (current()) { setOverview(next); setOverviewError(null); } })
          .catch((err: unknown) => { if (current()) setOverviewError(err instanceof ApiError ? err.message : errorText.current); })
        : undefined,
      apiFetch<CapacitySummaryDto>(salonPath(salonId, DASHBOARD_PATHS.capacity))
        .then((next) => { if (current()) { setCapacity(next); setCapacityFailed(false); } })
        .catch(() => { if (current()) setCapacityFailed(true); }),
    ]);
    if (current()) setLoading(false);
  }, [salonId, owner]);

  useEffect(() => {
    if (!focused || !salonId) return undefined;
    let live = true;
    void reload();
    if (owner) {
      apiFetch<unknown>(salonPath(salonId, DASHBOARD_PATHS.location))
        .then((raw) => { if (live) setLocation(locationNudge(parseLocation(raw))); })
        .catch(() => { if (live) setLocation(null); });
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const soon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void reload(), EVENT_SETTLE_MS);
    };
    const onEvent = (payload: { salonId: string }) => { if (payload.salonId === salonId) soon(); };
    const socket = getRealtimeSocket();
    joinSalonRoom(salonId);
    LIVE_EVENTS.forEach((event) => socket.on(event, onEvent));
    const offReconnect = onReconnect(soon);
    // Also runs once as soon as the app returns from the background.
    const offInterval = setForegroundInterval(() => void reload(), REFRESH_MS);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      LIVE_EVENTS.forEach((event) => socket.off(event, onEvent));
      offReconnect();
      offInterval();
    };
  }, [focused, salonId, owner, reload]);

  const setTarget = useCallback((target: number | null) => {
    setOverview((prev) => (prev ? { ...prev, dailyRevenueTarget: target } : prev));
  }, []);

  return { overview, capacity, location, overviewError, capacityFailed, loading, reload, setTarget };
}

export type InsightsProblem = 'update' | 'failed';

export interface InsightsState {
  data: OwnerInsightsDto | null;
  loading: boolean;
  problem: InsightsProblem | null;
  message: string | null;
  reload: () => Promise<void>;
}

/** The figures of one period. Asked only while Insights is open, and again when the period changes. */
export function useInsightsData(salonId: string | null, range: { from: string; to: string } | null, active: boolean): InsightsState {
  const focused = useIsFocused();
  const [data, setData] = useState<OwnerInsightsDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<InsightsProblem | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const request = useRef(0);
  const from = range?.from;
  const to = range?.to;

  useEffect(() => { request.current += 1; setData(null); setProblem(null); setMessage(null); }, [salonId]);

  const reload = useCallback(async () => {
    if (!salonId || !from || !to) return;
    const id = ++request.current;
    setLoading(true);
    try {
      const next = await apiFetch<OwnerInsightsDto>(`${salonPath(salonId, 'insights')}?from=${from}&to=${to}`);
      if (id !== request.current) return;
      setData(next);
      setProblem(null);
      setMessage(null);
    } catch (err) {
      if (id !== request.current) return;
      // Numbers of another period must never stand under the newly chosen dates.
      setData((prev) => (prev && prev.salonId === salonId && prev.from === from && prev.to === to ? prev : null));
      setProblem(err instanceof ApiError && err.status === 404 ? 'update' : 'failed');
      setMessage(err instanceof ApiError ? err.message : null);
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [salonId, from, to]);

  useEffect(() => {
    if (!active || !focused) return undefined;
    void reload();
    return undefined;
  }, [active, focused, reload]);

  return { data, loading, problem, message, reload };
}
