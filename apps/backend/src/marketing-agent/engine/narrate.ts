import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  MktCharacter,
  MktLanguage,
  MktScript,
  MktVoice,
} from '@barbercue/shared';
import { sha256 } from '../ma-support';
import { NARRATOR } from './cast';
import { readWav, tidy, wav } from './sound';
import { speak, spoken, type SpokenLine } from './voice';

export interface VoiceLine {
  key: string;
  hash: string;
  text: string;
  language: MktLanguage;
  voice: MktVoice;
  speed: number;
}
const VOICE_VERSION = 'kokoro-1';
/** Every line of a script with its voice. The hash is the cache key: an unchanged line is never spoken twice. */
export function voiceLines(
  s: MktScript,
  characters: readonly MktCharacter[],
  words: ReadonlyArray<{ word: string; say: string }>,
): VoiceLine[] {
  const one = (key: string, who: string, raw: string): VoiceLine => {
    const c = characters.find((x) => x.key === who);
    const { voice, speed } = c ?? NARRATOR;
    const text = spoken(raw, s.language, words);
    return {
      key,
      text,
      language: s.language,
      voice,
      speed,
      hash: sha256(JSON.stringify([VOICE_VERSION, text, voice, speed])),
    };
  };
  return [
    ...s.scenes.flatMap((x) =>
      x.lines.map((l, i) => one(`${x.id}.${i}`, l.who, l.say ?? l.text)),
    ),
    one('end', 'NARRATOR', s.cta.say ?? s.cta.text),
  ];
}
export interface VoiceStore {
  get(hash: string): Promise<Buffer | null>;
  put(hash: string, wav: Buffer): Promise<void>;
}

export async function narrate(
  lines: VoiceLine[],
  dir: string,
  store?: VoiceStore,
  signal?: AbortSignal,
): Promise<Map<string, Buffer>> {
  const out = new Map<string, Buffer>();
  const todo: Array<VoiceLine & { out: string }> = [];
  for (const l of lines) {
    const b = (await store?.get(l.hash)) ?? null;
    if (b) out.set(l.key, b);
    else todo.push({ ...l, out: join(dir, `${l.hash.slice(0, 24)}.wav`) });
  }
  const once = [...new Map(todo.map((l) => [l.hash, l])).values()];
  await speak(
    once.map((l): SpokenLine => ({
      out: l.out,
      text: l.text,
      language: l.language,
      voice: l.voice,
      speed: l.speed,
    })),
    signal,
  );
  for (const l of todo) {
    const w = readWav(await readFile(l.out));
    const b = wav(tidy(w.samples, w.rate), w.rate);
    out.set(l.key, b);
    await store?.put(l.hash, b);
  }
  return out;
}
