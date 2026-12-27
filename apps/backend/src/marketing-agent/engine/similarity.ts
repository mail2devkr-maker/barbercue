import { createHash } from 'node:crypto';

/**
 * Finds ideas that say the same thing again. Runs on the server without a provider: words and their
 * parts are hashed into 256 numbers, after spellings of Hindi, Hinglish and English that mean the same
 * are brought together. An embedding model could replace `embed`; `EMBEDDER` is stored with each vector.
 */
export const EMBEDDER = 'fastque-hash-2';
const SIZE = 256;
const SAME: Array<[RegExp, string]> = [
  [
    /\b(?:wait(?:ing)?|intez+a*r|intazaar|queue|line|baari|turn|bheed|crowd|rush)\b|इंतज़ार|इंतजार|लाइन|बारी|भीड़|क्यू/giu,
    ' waitline ',
  ],
  [/\b(?:customers?|clients?|grahak|graahak)\b|ग्राहक|कस्टमर/giu, ' client '],
  [
    /\b(?:salon|shop|dukaan|dukan|parlou?r|barber ?shop)s?\b|दुकान|सैलून|पार्लर/giu,
    ' salon ',
  ],
  [/\b(?:father|papa|dad|pitaji)\b|पापा|पिता/giu, ' father '],
  [/\b(?:son|beta|bete)\b|बेटा|बेटे/giu, ' son '],
  [/\b(?:phone|mobile|calls?|ringing)\b|फ़ोन|फोन|मोबाइल/giu, ' phone '],
  [
    /\b(?:diary|register|notebook|ledger|hisaab|accounts?)\b|डायरी|रजिस्टर|हिसाब/giu,
    ' ledger ',
  ],
  [/\b(?:sunday|ravivar|itwaar|weekend)\b|रविवार|इतवार/giu, ' sunday '],
  [/\b(?:bride|dulhan|wedding|shaadi)s?\b|दुल्हन|शादी/giu, ' wedding '],
  [
    /\b(?:festival|diwali|eid|holi|tyohaar|tyohar)\b|त्योहार|दिवाली|दीवाली|होली|ईद/giu,
    ' festival ',
  ],
  [/\b(?:lunch|food|khaana|khana|roti|tiffin|dinner)\b|खाना|रोटी/giu, ' meal '],
  [/\b(?:empty|khaali|khali|sannata)\b|ख़ाली|खाली|सन्नाटा/giu, ' empty '],
];
const STOP = new Set(
  'the a an and or of to in on at is are was were it his her he she they that this with for from by as but not one has have had who what when hai hain ka ki ke ko se mein par aur ek ne nahi yeh woh to bhi kya है हैं का की के को से में पर और एक ने नहीं यह वह तो भी क्या'.split(
    ' ',
  ),
);
export const embedText = (t: string): number[] => {
  let s = t.normalize('NFC').toLowerCase();
  for (const [re, to] of SAME) s = s.replace(re, to);
  const v = new Array<number>(SIZE).fill(0);
  const add = (k: string, w: number) => {
    const h = createHash('md5').update(k).digest();
    v[h.readUInt16LE(0) % SIZE] += h[2] & 1 ? w : -w;
  };
  const words =
    s
      .match(/[\p{L}\p{M}\p{N}]+/gu)
      ?.filter((w) => w.length > 1 && !STOP.has(w)) ?? [];
  words.forEach((w, i) => {
    add(`w:${w}`, 1);
    if (i) add(`p:${words[i - 1]} ${w}`, 0.5);
    if (w.length > 4)
      for (let k = 0; k + 4 <= w.length; k++)
        add(`c:${w.slice(k, k + 4)}`, 0.2);
  });
  const len = Math.hypot(...v) || 1;
  return v.map((x) => Math.round((x / len) * 1e5) / 1e5);
};
export const similarity = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length
    ? Math.max(
        0,
        a.reduce((n, x, i) => n + x * b[i], 0),
      )
    : 0;
export function nearest<T extends { embedding: number[] }>(
  v: readonly number[],
  all: readonly T[],
): { item: T | null; score: number } {
  let best: { item: T | null; score: number } = { item: null, score: 0 };
  for (const item of all) {
    const score = similarity(v, item.embedding);
    if (score > best.score) best = { item, score };
  }
  return best;
}
