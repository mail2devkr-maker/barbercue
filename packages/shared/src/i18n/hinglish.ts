// Hinglish = the Hindi wording of the product written in Roman letters, the way people type it on
// WhatsApp. There is one source: the Hindi sentence. `toHinglish` turns it into Hinglish at display
// time - phrases first, then the word list, then a spelling rule for any word that is in neither -
// so a new Hindi sentence never needs a second, hand-kept translation and can never be missing.
// Latin text inside a sentence (salon, service and person names, numbers, links) is left alone.

import { HINGLISH_PHRASES, HINGLISH_WORDS } from './hinglish-words';

const DEVANAGARI = /[\u0900-\u097f]/;
const WORD = /[\u0900-\u0963\u0966-\u097f\u200c\u200d]+/g;

const CONSONANT: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'f', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v',
  श: 'sh', ष: 'sh', स: 's', ह: 'h', ळ: 'l',
  'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'd', 'ढ़': 'dh', 'फ़': 'f',
};
const VOWEL: Record<string, string> = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'e',
};
const MATRA: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
};
const NUKTA = '\u093c';
const HALANT = '\u094d';

/** Spelling rule for a word that is not in the list. Keeps the usual silent "a" silent (करना -> karna). */
function spell(word: string): string {
  const s = word.normalize('NFD').replace(/[\u200c\u200d]/g, '');
  // one item per sound: c = consonant, v = vowel ('' when a halant removed it, null when it is the unwritten "a")
  const units: { c: string; v: string | null; nasal: boolean }[] = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    const last = units[units.length - 1];
    if (ch === 'ँ' || ch === 'ं') {
      if (last) last.nasal = true;
    } else if (MATRA[ch] !== undefined) {
      if (last) last.v = MATRA[ch]!;
    } else if (ch === HALANT) {
      if (last) last.v = '';
    } else if (VOWEL[ch] !== undefined) {
      units.push({ c: '', v: VOWEL[ch]!, nasal: false });
    } else if (CONSONANT[ch] !== undefined) {
      const withDot = s[i + 1] === NUKTA ? CONSONANT[(ch + NUKTA).normalize('NFC')] ?? CONSONANT[ch + NUKTA] : undefined;
      if (s[i + 1] === NUKTA) i++;
      units.push({ c: withDot ?? CONSONANT[ch]!, v: null, nasal: false });
    } else if (ch >= '०' && ch <= '९') {
      units.push({ c: String(ch.charCodeAt(0) - 0x0966), v: '', nasal: false });
    }
  }
  const n = units.length;
  let keptBefore = false; // did the previous sound keep a vowel?
  return units
    .map((u, i) => {
      let v = u.v;
      if (v === null) {
        const next = units[i + 1];
        const silent = i > 0 && !u.nasal && (i === n - 1 ? !(units[i - 1]!.v === '' && /^[yrv]$/.test(u.c)) : keptBefore && !!next && next.c !== '' && next.v !== '' && (next.v !== null || i + 1 < n - 1));
        v = silent ? '' : 'a';
      }
      keptBefore = v !== '';
      // करें -> karein, जोड़ें -> jodein; हटाएँ -> hatayein
      if (u.nasal && i === n - 1 && v === 'e') return i > 0 && u.c === '' ? 'yein' : `${u.c}ein`;
      if (u.c === '' && v === 'e' && i > 0) return `ye${u.nasal ? 'n' : ''}`;
      const nasal = u.nasal ? (/^[pbm]/.test(units[i + 1]?.c ?? '') ? 'm' : 'n') : '';
      return u.c + v + nasal;
    })
    .join('');
}

const PHRASES = Object.entries(HINGLISH_PHRASES)
  .map(([hi, roman]) => [hi.normalize('NFC'), roman] as const)
  .sort((a, b) => b[0].length - a[0].length);
const WORDS = new Map(Object.entries(HINGLISH_WORDS).map(([hi, roman]) => [hi.normalize('NFC'), roman] as const));
const EDGE = '\u0900-\u0963\u0966-\u097f\u200c\u200d';
const PHRASE_RE = PHRASES.length
  ? new RegExp(`(?<![${EDGE}])(?:${PHRASES.map(([hi]) => hi.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![${EDGE}])`, 'g')
  : null;
const PHRASE_MAP = new Map(PHRASES);

const cache = new Map<string, string>();

/** Hindi (Devanagari) -> Hinglish. Text without any Devanagari comes back unchanged. */
export function toHinglish(text: string): string {
  if (!DEVANAGARI.test(text)) return text;
  const seen = cache.get(text);
  if (seen !== undefined) return seen;
  let out = text.normalize('NFC');
  if (PHRASE_RE) out = out.replace(PHRASE_RE, (m) => PHRASE_MAP.get(m) ?? m);
  out = out
    .replace(WORD, (w) => WORDS.get(w) ?? spell(w))
    .replace(/\s*।/g, '.')
    .replace(/\u0970/g, '.');
  // Sentences start with a capital letter; only a letter this function wrote can be changed.
  if (DEVANAGARI.test(text.trimStart()[0] ?? '')) out = out.replace(/^(\s*)([a-z])/, (_m, sp: string, c: string) => sp + c.toUpperCase());
  out = out.replace(/([.?!]\s+|\n\s*)([a-z])/g, (_m, before: string, c: string) => before + c.toUpperCase());
  if (cache.size > 2000) cache.clear();
  cache.set(text, out);
  return out;
}

type HindiCopy = Readonly<Record<string, unknown>>;

/** A whole block of Hindi copy (labels, or functions that return a sentence) as Hinglish. */
export function hinglishCopy<T extends object>(hindi: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(hindi as HindiCopy)) out[key] = convert(value);
  return out as T;
}

function convert(value: unknown): unknown {
  if (typeof value === 'string') return toHinglish(value);
  if (typeof value === 'function') return (...args: unknown[]) => convert((value as (...a: unknown[]) => unknown)(...args));
  if (Array.isArray(value)) return value.map(convert);
  if (value && typeof value === 'object') return hinglishCopy(value);
  return value;
}
