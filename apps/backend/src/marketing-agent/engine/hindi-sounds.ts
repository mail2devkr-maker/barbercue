/**
 * Hindi text to sounds (IPA) for the local Kokoro voice. Devanagari is written almost as it is spoken;
 * what a table cannot know is the silent "a", so the usual deletion rule is applied from the right.
 * Written for FastQue, so no GPL phonemizer (espeak-ng) is needed.
 */
const CONSONANT: Record<string, string> = {
  क: 'k',
  ख: 'kʰ',
  ग: 'ɡ',
  घ: 'ɡʰ',
  ङ: 'ŋ',
  च: 'ʧ',
  छ: 'ʧʰ',
  ज: 'ʤ',
  झ: 'ʤʰ',
  ञ: 'ɲ',
  ट: 'ʈ',
  ठ: 'ʈʰ',
  ड: 'ɖ',
  ढ: 'ɖʰ',
  ण: 'ɳ',
  त: 't',
  थ: 'tʰ',
  द: 'd',
  ध: 'dʰ',
  न: 'n',
  प: 'p',
  फ: 'pʰ',
  ब: 'b',
  भ: 'bʰ',
  म: 'm',
  य: 'j',
  र: 'ɾ',
  ल: 'l',
  व: 'ʋ',
  श: 'ʃ',
  ष: 'ʂ',
  स: 's',
  ह: 'h',
  ळ: 'l',
};
const NUKTA: Record<string, string> = {
  क: 'k',
  ख: 'kʰ',
  ग: 'ɡ',
  ज: 'z',
  ड: 'ɽ',
  ढ: 'ɽʰ',
  फ: 'f',
};
const SIGN: Record<string, string> = {
  'ा': 'aː',
  'ि': 'ɪ',
  'ी': 'iː',
  'ु': 'ʊ',
  'ू': 'uː',
  'ृ': 'ɾɪ',
  'े': 'eː',
  'ै': 'ɛː',
  'ो': 'oː',
  'ौ': 'ɔː',
  'ॉ': 'ɔː',
  'ॅ': 'æ',
};
const LETTER: Record<string, string> = {
  अ: 'ə',
  आ: 'aː',
  इ: 'ɪ',
  ई: 'iː',
  उ: 'ʊ',
  ऊ: 'uː',
  ऋ: 'ɾɪ',
  ए: 'eː',
  ऐ: 'ɛː',
  ओ: 'oː',
  औ: 'ɔː',
  ऑ: 'ɔː',
  ऍ: 'æ',
};
const VIRAMA = '\u094D';
const NUKTA_SIGN = '\u093C';
/** Words that are not spoken the way they are written. */
const SPOKEN: Record<string, string> = {
  यह: 'ये',
  वह: 'वो',
  यहाँ: 'यहाँ',
  नहीं: 'नहीं',
  बहुत: 'बोहत',
  पहले: 'पेहले',
  पहला: 'पेहला',
  पहली: 'पेहली',
  शहर: 'शेहर',
  कहना: 'केहना',
  रहना: 'रेहना',
  रहता: 'रेहता',
  रहती: 'रेहती',
  रहते: 'रेहते',
  कहता: 'केहता',
  कहते: 'केहते',
  महीने: 'महीने',
};

interface Unit {
  c: string;
  v: string;
  nasal: boolean;
  silent: boolean;
}
const NASAL_BEFORE = (c: string) =>
  /^[kɡ]/.test(c)
    ? 'ŋ'
    : /^[ʧʤ]/.test(c)
      ? 'n'
      : /^[ʈɖ]/.test(c)
        ? 'ɳ'
        : /^[td]/.test(c)
          ? 'n'
          : /^[pb]/.test(c)
            ? 'm'
            : null;

/** The brand and English words that Indian speakers say the English way. */
const SOUNDS: Record<string, string> = {
  फ़ास्टक्यू: 'fˈast kjˈuː',
  फ़ोन: 'fˈoːn',
  सैलून: 'səlˈuːn',
  लाइन: 'lˈaːjɪn',
};

export function hindiWord(raw: string): string {
  const fixed = SOUNDS[raw.normalize('NFC')] ?? SOUNDS[raw];
  if (fixed) return fixed;
  // NFD keeps "ज़" as two signs, whichever way it was typed.
  const word = [...(SPOKEN[raw] ?? raw).normalize('NFD')];
  const units: Unit[] = [];
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    if (CONSONANT[ch]) {
      let c = CONSONANT[ch];
      if (word[i + 1] === NUKTA_SIGN) {
        c = NUKTA[ch] ?? c;
        i++;
      }
      let v = 'ə';
      if (word[i + 1] === VIRAMA) {
        v = '';
        i++;
      } else if (SIGN[word[i + 1]]) v = SIGN[word[++i]];
      units.push({ c, v, nasal: false, silent: v === '' });
    } else if (LETTER[ch])
      units.push({ c: '', v: LETTER[ch], nasal: false, silent: false });
    else if ((ch === 'ं' || ch === 'ँ') && units.length)
      units[units.length - 1].nasal = true;
    else if (ch === 'ः' && units.length)
      units.push({ c: 'h', v: '', nasal: false, silent: true });
  }
  // The silent "a": at the end of a word, and between "vowel + consonant" and "consonant + vowel".
  const spoken = (u?: Unit) => !!u && u.v !== '';
  for (let i = units.length - 1; i > 0; i--) {
    const u = units[i];
    if (u.v !== 'ə' || u.nasal || !u.c) continue;
    const last = i === units.length - 1;
    if (last) {
      if (!units[i - 1].silent || !/^[jɾlʋ]/.test(u.c)) u.v = '';
    } else if (
      !units[i - 1].nasal &&
      spoken(units[i - 1]) &&
      spoken(units[i + 1]) &&
      units[i + 1].c &&
      !(units.length === 3 && i === 1 && units[2].v === 'ə')
    )
      u.v = '';
  }
  const heavy = units.findIndex((u) => u.v.endsWith('ː') || u.v === 'æ');
  const stress =
    heavy >= 0 && heavy < 3 ? heavy : units.findIndex((u) => u.v !== '');
  let out = '';
  units.forEach((u, i) => {
    out += u.c;
    if (!u.v) return;
    out += i === stress ? `ˈ${u.v === 'ə' ? 'ʌ' : u.v}` : u.v;
    if (u.nasal) {
      const next = units[i + 1]?.c;
      const n = next && NASAL_BEFORE(next);
      out += n && !u.v.endsWith('ː') ? n : '\u0303';
    }
  });
  return out;
}

const ONES =
  'शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस'.split(
    ' ',
  );
const TENS: Record<number, string> = {
  40: 'चालीस',
  45: 'पैंतालीस',
  50: 'पचास',
  60: 'साठ',
  70: 'सत्तर',
  80: 'अस्सी',
  90: 'नब्बे',
  100: 'सौ',
};
/** Null for a number this list cannot say: the writer must then spell it out. */
export const hindiNumber = (n: number): string | null =>
  ONES[n] ?? TENS[n] ?? null;

/** Devanagari text as sounds. Check `unspeakable` first, so nothing is silently skipped. */
export function hindiSounds(text: string): string {
  return text
    .replace(/[।॥]/g, '.')
    .replace(/\d+/g, (d) => hindiNumber(Number(d)) ?? d)
    .replace(/[\u0900-\u097F]+/g, (w) => hindiWord(w))
    .replace(/["“”'’()]/g, '')
    .replace(/[–—-]+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}
/** Latin letters or digits left in a line for the Hindi voice: it could not pronounce them. */
export const unspeakable = (text: string): string[] =>
  text
    .replace(/\d+/g, (d) => hindiNumber(Number(d)) ?? d)
    .match(/[A-Za-z]+|\d+/g) ?? [];
