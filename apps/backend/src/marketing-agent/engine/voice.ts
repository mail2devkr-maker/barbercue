import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { MktLanguage, MktVoice } from '@barbercue/shared';
import { hindiSounds, unspeakable } from './hindi-sounds';

/**
 * Speech. The local voice (Kokoro, Apache-2.0) runs on this server at no cost; a cloud voice can take
 * its place. Hindi and Hinglish lines are spoken from Devanagari, English ones by the same Indian voices.
 *   MARKETING_VOICE_DIR    folder of the Kokoro model (docs/marketing-agent/DEPLOY.md)
 *   MARKETING_LISTEN_DIR   folder of a Whisper model that checks the speech (optional)
 */
export const VOICES: Record<MktVoice, number> = {
  asha: 31,
  meera: 32,
  dev: 33,
  arjun: 34,
};
export interface SpokenLine {
  out: string;
  text: string;
  language: MktLanguage;
  voice: MktVoice;
  speed: number;
}
const folder = (name: string, file: string) => {
  const dir = process.env[name]?.trim();
  return dir && existsSync(join(dir, file)) ? dir : null;
};
export const voiceDir = () => folder('MARKETING_VOICE_DIR', 'model.onnx');
export const listenDir = () => {
  const dir = process.env.MARKETING_LISTEN_DIR?.trim();
  return dir && existsSync(dir) ? dir : null;
};
const WORKER = join(
  __dirname,
  '../../../assets/marketing-agent/voice-worker.cjs',
);
const threads = () => {
  const n = Number(process.env.AI_STUDIO_THREADS);
  return Number.isInteger(n) && n > 0 && n <= 16 ? n : 2;
};

function work<T>(
  job: object,
  signal?: AbortSignal,
  timeoutMs = 240_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    // Only what the worker needs: it must not inherit the server's secrets.
    const {
      PATH,
      Path,
      SystemRoot,
      TEMP,
      TMP,
      HOME,
      NODE_PATH,
      LD_LIBRARY_PATH,
    } = process.env;
    const child = spawn(process.execPath, [WORKER], {
      env: {
        PATH,
        Path,
        SystemRoot,
        TEMP,
        TMP,
        HOME,
        NODE_PATH,
        LD_LIBRARY_PATH,
      },
      windowsHide: true,
      signal,
      timeout: timeoutMs,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on(
      'data',
      (d: Buffer) => (err = (err + d.toString()).slice(-2000)),
    );
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0)
        return reject(
          new Error(
            `The voice could not be made: ${err.slice(-400) || `code ${code}`}`,
          ),
        );
      try {
        resolve(JSON.parse(out) as T);
      } catch {
        reject(new Error('The voice worker gave no answer.'));
      }
    });
    child.stdin.on('error', () => undefined);
    child.stdin.end(JSON.stringify(job));
  });
}

/** What the voice should say; words from the brand's pronunciation list first. */
export function spoken(
  text: string,
  language: MktLanguage,
  words: ReadonlyArray<{ word: string; say: string }> = [],
): string {
  let t = text.normalize('NFC');
  for (const w of words) t = t.split(w.word).join(w.say);
  return language === 'en'
    ? t.replace(/\bFastQue\b/g, 'fast queue').replace(/\bQR\b/g, 'Q R')
    : t;
}
/** Devanagari in the line means the Hindi way of speaking, whatever the video's language is. */
export const isHindi = (t: string) => /[\u0900-\u097F]/.test(t);
/** Why a line cannot be spoken, or null. */
export function speechProblem(
  text: string,
  language: MktLanguage,
): string | null {
  const strange = text.match(
    /[^\p{Script=Latin}\p{Script=Devanagari}\p{Script=Common}\p{Script=Inherited}]+/u,
  );
  if (strange) return `The voice cannot say "${strange[0]}".`;
  if (language === 'en' && !isHindi(text)) return null;
  if (!isHindi(text)) return 'This line needs its spoken form in Devanagari.';
  const rest = unspeakable(text);
  return rest.length
    ? `The voice cannot say "${rest.slice(0, 3).join(', ')}". Write it in Devanagari.`
    : null;
}

export async function speak(
  lines: SpokenLine[],
  signal?: AbortSignal,
): Promise<Map<string, number>> {
  const model = voiceDir();
  if (!model)
    throw new Error(
      'No voice is installed on the server (MARKETING_VOICE_DIR).',
    );
  if (!lines.length) return new Map();
  const r = await work<{ done: Array<{ out: string; seconds: number }> }>(
    {
      mode: 'speak',
      model,
      threads: threads(),
      lines: lines.map((l) => ({
        out: l.out,
        sid: VOICES[l.voice],
        speed: l.speed,
        ...(isHindi(l.text)
          ? { sounds: [hindiSounds(l.text)] }
          : { text: l.text }),
      })),
    },
    signal,
  );
  return new Map(r.done.map((d) => [d.out, d.seconds]));
}
export async function hear(
  files: string[],
  language: 'hi' | 'en',
  signal?: AbortSignal,
): Promise<string[]> {
  const model = listenDir();
  if (!model || !files.length) return [];
  return (
    await work<{ heard: string[] }>(
      { mode: 'hear', model, threads: threads(), language, files },
      signal,
    )
  ).heard;
}

/** Spelling differences that sound the same must not count as mistakes. */
const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\u093C/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[ँं]/g, '')
    .replace(/[ीि]/g, 'ि')
    .replace(/[ूु]/g, 'ु')
    .replace(/[ेै]/g, 'े')
    .replace(/[ोौॉ]/g, 'ो')
    .replace(/ई/g, 'इ')
    .replace(/ऊ/g, 'उ')
    .replace(/ऐ/g, 'ए')
    .replace(/[औऑ]/g, 'ओ')
    .replace(/[शष]/g, 'स')
    .replace(/ण/g, 'न')
    .replace(/्/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
/** 0 to 1: how much of what should be said was heard (letters, in order). */
export function heardShare(wanted: string, heard: string): number {
  const [a, b] = [[...plain(wanted)], [...plain(heard)]];
  if (!a.length) return 1;
  let row = Array.from({ length: b.length + 1 }, () => 0);
  for (const x of a) {
    const next = [0];
    b.forEach((y, j) =>
      next.push(x === y ? row[j] + 1 : Math.max(row[j + 1], next[j])),
    );
    row = next;
  }
  return row[b.length] / a.length;
}
