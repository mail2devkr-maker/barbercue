import { useCallback, useEffect, useState } from 'react';
import { TALENT_COPY, TALENT_WORDS, talentProfessionLabel, type TalentCopyKey, type TalentVacancyCard, readsHindi } from '@barbercue/shared';
import { ApiError, apiFetch } from './api';
import { useLanguage } from './language-context';
import { hiText } from './hi-text';

/** FastQue Talent helpers, same as the website's lib/talent.ts. The backend decides every rule. */
export const talentGet = <T,>(path: string) => apiFetch<T>(`talent/${path}`);
export const talentSend = <T,>(path: string, body?: unknown, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'POST') =>
  apiFetch<T>(`talent/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });

/** The checker's own wording ("Too small…", "Invalid…") says nothing about the field; the rules we wrote do. */
const isBareMessage = (m: string) => /^(Too |Invalid|Required|Expected|Unrecognized)/.test(m);
/** "breakMinutes" → "Break minutes": the owner never sees a code name. */
const fieldName = (path: string) => {
  const words = (path.split('.').pop() ?? path).replace(/([A-Z])/g, ' $1').toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export function talentError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!(err instanceof ApiError)) return fallback;
  const issues = (err.details as { issues?: { path: string; message: string }[] } | undefined)?.issues;
  return issues?.length ? issues.map((i) => (i.path && isBareMessage(i.message) ? `${fieldName(i.path)}: ${i.message}` : i.message)).join(' · ') : err.message || fallback;
}

export function useTalentLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  // A slow answer for the previous filter or page must never replace the current one.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    talentGet<T>(path)
      .then((d) => { if (alive) { setData(d); setError(null); } })
      .catch((e: unknown) => { if (alive) setError(e); });
    return () => { alive = false; };
  }, [path, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { data, error, reload, setData };
}

/** Wording in the app's own language setting (the website keeps a separate choice for these pages). */
export function useTalentCopy() {
  const { language } = useLanguage();
  const lang = readsHindi(language) ? ('hi' as const) : ('en' as const);
  return { lang, hi: lang === 'hi', t: (k: TalentCopyKey) => hiText(TALENT_COPY[lang][k]), prof: (slug: string) => hiText(talentProfessionLabel(slug, lang === 'hi')) };
}

export const rupees = (paise: number) => `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(paise / 100)}`;
const PER: Record<string, [string, string]> = { MONTH: ['month', 'महीना'], DAY: ['day', 'दिन'], HOUR: ['hour', 'घंटा'] };
export function payRange(v: Pick<TalentVacancyCard, 'salaryMinPaise' | 'salaryMaxPaise' | 'payPeriod'>, hi = false): string {
  const range = v.salaryMaxPaise && v.salaryMaxPaise !== v.salaryMinPaise ? `${rupees(v.salaryMinPaise)} – ${rupees(v.salaryMaxPaise)}` : rupees(v.salaryMinPaise);
  return `${range} / ${hiText(PER[v.payPeriod]?.[hi ? 1 : 0]) ?? ''}`;
}
export const date = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
export const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export function experience(months: number, hi = false): string {
  if (!months) return hi ? hiText('फ्रेशर') : 'Fresher';
  const y = Math.round(months / 1.2) / 10;
  return hi ? hiText(`${y} साल`) : `${y} ${y === 1 ? 'year' : 'years'}`;
}
export const word = (k: string, hi = false) => hiText(TALENT_WORDS[k]?.[hi ? 1 : 0]) ?? k.toLowerCase().replace(/_/g, ' ');
export const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
/** Rupee text field to paise; empty means "not given". */
export const toPaise = (s: string): number | null => (s.trim() === '' ? null : Math.round(Number(s) * 100));
export const fromPaise = (p: number | null | undefined) => (p ? String(p / 100) : '');
