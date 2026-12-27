import { useEffect, useState } from 'react';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { readsHindi, tipText, type NotificationDto, type TipCopyKey, type TipPublicConfigDto } from '@barbercue/shared';
import { apiDownloadFile, apiFetch, ApiError } from './api';
import { isTipsEnabled } from './feature-flags';
import { hiText } from './hi-text';
import { useLanguage } from './language-context';
import { createQrMatrix } from './qr-poster';
import { qrMatrixToPng, toBase64 } from './qr-png';

/** The visit a tip belongs to: one of the three. */
export type TipSource = { bookingId?: string; queueEntryId?: string; invoiceId?: string };

let config: Promise<boolean> | null = null;
/** Asked once per app start; with the app's own switch off the server is never asked. */
export function tipsOn(): Promise<boolean> {
  if (!isTipsEnabled()) return Promise.resolve(false);
  config ??= apiFetch<TipPublicConfigDto>('tips/config').then(
    (c) => c.enabled,
    () => {
      config = null;
      return false;
    },
  );
  return config;
}

export function useTipsOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!isTipsEnabled()) return undefined;
    let alive = true;
    void tipsOn().then((v) => alive && setOn(v));
    return () => {
      alive = false;
    };
  }, []);
  return on;
}

/** Shared tipping wording (`t`), a pair from shared (`pick`), and the app's own words (`w`), in the chosen language. */
export function useTipWords() {
  const hi = readsHindi(useLanguage().language);
  const w = (en: string, hindi: string) => (hi ? hiText(hindi) : en);
  return { hi, w, pick: (p: { en: string; hi: string }) => w(p.en, p.hi), t: (key: TipCopyKey, vars?: Record<string, string>) => w(tipText(key, 'en', vars), tipText(key, 'hi', vars)) };
}

export const tipError = (e: unknown, w: (en: string, hi: string) => string): string =>
  e instanceof ApiError && e.status < 500 ? e.message : w('That did not work. Please try again.', 'यह नहीं हो सका। फिर से कोशिश करें।');

export const sendTo = <T = unknown>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, headers?: Record<string, string>) =>
  apiFetch<T>(path, { method, ...(headers ? { headers } : {}), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export async function shareTipFile(path: string, name: string, mimeType: string): Promise<void> {
  const uri = await apiDownloadFile(path, name);
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType, dialogTitle: name });
}

export async function shareQrPicture(value: string, name: string): Promise<void> {
  const uri = `${FileSystem.cacheDirectory ?? ''}${name}.png`;
  await FileSystem.writeAsStringAsync(uri, toBase64(qrMatrixToPng(createQrMatrix(value), 12)), { encoding: FileSystem.EncodingType.Base64 });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: name });
}

/** Loaded when it is needed, so a screen that only might show a tip button does not pull in the whole navigator. */
export function openTipPage(screen: 'Tip' | 'TipsGiven', params?: TipSource): void {
  const { openCustomerScreen } = require('./open-customer-screen') as typeof import('./open-customer-screen');
  if (params) openCustomerScreen(screen, params);
  else openCustomerScreen(screen);
}

/** A tapped notice about a tip opens the customer's tips; other notices stay as they were. */
export function openTipNotice(n: Pick<NotificationDto, 'type' | 'deepLink'>): void {
  if (!isTipsEnabled() || !n.type.startsWith('tip.')) return;
  const visit = /^account\/tips\/new\?(bookingId|queueEntryId)=([\w-]{8,64})$/.exec(n.deepLink ?? '');
  if (visit) openTipPage('Tip', { [visit[1]]: visit[2] });
  else if (n.deepLink === 'account/tips') openTipPage('TipsGiven');
}

// ---------------------------------------------------------------- after "Complete service"

type Offer = { salonId: string; queueEntryId: string };
let show: ((o: Offer) => void) | null = null;
/** Called by the queue after a completed service; the host in the navigator shows the QR if this visit can be tipped. */
export function offerTip(salonId: string, queueEntryId: string): void {
  if (isTipsEnabled()) show?.({ salonId, queueEntryId });
}
export function onTipOffer(fn: (o: Offer) => void): () => void {
  show = fn;
  return () => {
    if (show === fn) show = null;
  };
}
