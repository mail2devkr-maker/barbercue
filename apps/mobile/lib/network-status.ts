import { useEffect, useState } from 'react';
import { AppState, type AppStateStatus, type NativeEventSubscription } from 'react-native';

/**
 * Phase 15 (Low-Network / Resilience Mode). React Native has no `navigator.onLine` — rather than
 * pull in a new native module (`@react-native-community/netinfo`) just to read an OS-level flag
 * that can itself be true while the backend is unreachable, this tracks the signal that actually
 * matters: whether the backend answers. lib/api.ts reports into this store; it flags the app
 * offline only after a reachability probe also failed (one failed request is not "offline").
 *
 * Owner (2 Dec): the banner used to stay up until the user happened to trigger another request.
 * While offline, the probe now re-runs every few seconds and whenever the app returns to the
 * foreground, so the banner clears by itself as soon as the backend answers again.
 */
type Listener = (online: boolean) => void;

const RECHECK_INTERVAL_MS = 8000;

let online = true;
const listeners = new Set<Listener>();
let probe: (() => Promise<boolean>) | null = null;
let recheckTimer: ReturnType<typeof setInterval> | null = null;
let appStateSub: NativeEventSubscription | null = null;
let probing = false;

async function recheck(): Promise<void> {
  if (online || probing || !probe) return;
  probing = true;
  try {
    await probe(); // reports success/failure itself
  } finally {
    probing = false;
  }
}

function startRecovery(): void {
  if (!recheckTimer) recheckTimer = setInterval(() => void recheck(), RECHECK_INTERVAL_MS);
  if (!appStateSub) {
    appStateSub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') void recheck();
    });
  }
}

function stopRecovery(): void {
  if (recheckTimer) clearInterval(recheckTimer);
  recheckTimer = null;
  appStateSub?.remove();
  appStateSub = null;
}

function setOnline(next: boolean): void {
  if (online === next) return;
  online = next;
  if (online) stopRecovery();
  else startRecovery();
  listeners.forEach((listener) => listener(online));
}

/** lib/api.ts registers its backend reachability probe here (avoids an import cycle). */
export function setReachabilityProbe(fn: () => Promise<boolean>): void {
  probe = fn;
}

/** Called by lib/api.ts only when the backend is confirmed unreachable. */
export function reportNetworkFailure(): void {
  setOnline(false);
}

/** Called by lib/api.ts whenever a request actually reaches the server. */
export function reportNetworkSuccess(): void {
  setOnline(true);
}

export function isOnline(): boolean {
  return online;
}

export function useOnlineStatus(): boolean {
  const [state, setState] = useState(online);
  useEffect(() => {
    const listener: Listener = (next) => setState(next);
    listeners.add(listener);
    setState(online);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return state;
}
