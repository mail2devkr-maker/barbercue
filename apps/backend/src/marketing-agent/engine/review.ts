import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import jsQR from 'jsqr';
import sharp from 'sharp';
import {
  MKT_CTAS,
  MKT_PERSONAS,
  MKT_RUBRIC,
  mktScore,
  mktScriptProblems,
  type MktCharacter,
  type MktClaimContext,
  type MktFactor,
  type MktGate,
  type MktReview,
  type MktScript,
} from '@barbercue/shared';
import { probe, runFfmpeg } from '../../ai-studio/engine/ffmpeg';
import { captionChunks, type Timeline } from './compose';
import { readWav, resample, wav } from './sound';
import { hear, heardShare } from './voice';

/**
 * Looks at the finished file, not at the plan: decodes the video, listens to the sound, reads the QR
 * code from the picture and compares the speech with the script. The points are fixed arithmetic; an AI
 * model may add its opinion to the creative ones, but can never open a gate.
 */
export interface ReviewJob {
  path: string;
  width: number;
  height: number;
  script: MktScript;
  timeline: Timeline;
  voices: ReadonlyMap<string, Buffer>;
  /** What each line should sound like, by the same keys as `voices`. */
  spoken: ReadonlyMap<string, string>;
  characters: readonly MktCharacter[];
  claims: MktClaimContext;
  link: string;
  /** Why a picture, sound or person may not be used; empty when everything is cleared. */
  licence: string[];
  consent: string[];
  similarity: number;
  subtitles: boolean;
  workDir: string;
  signal?: AbortSignal;
}
export interface Measured {
  seconds: number;
  loudness: number | null;
  peak: number | null;
  black: number;
  frozen: number;
  silent: number;
  heard: number | null;
  heardLines: Array<{ key: string; share: number }>;
  qr: string | null;
  frames: Buffer[];
  sharpness: number[];
  change: number[];
}
type Fix = MktReview['problems'][number];

const nums = (log: string, re: RegExp) =>
  [...log.matchAll(re)].map((m) => Number(m[1]));

export async function measure(j: ReviewJob): Promise<Measured> {
  const log = await runFfmpeg(
    [
      '-i',
      j.path,
      '-vf',
      'scale=270:-2,blackdetect=d=0.4:pix_th=0.06,freezedetect=n=0.0005:d=2.5',
      '-af',
      'silencedetect=n=-45dB:d=1.6,ebur128=peak=true:framelog=quiet',
      '-f',
      'null',
      '-',
    ],
    { signal: j.signal },
  );
  const p = await probe(j.path, 'mp4');
  const shot = async (t: number, k: number) => {
    const out = join(j.workDir, `look-${k}.png`);
    await runFfmpeg(
      ['-ss', t.toFixed(2), '-i', j.path, '-frames:v', '1', out],
      { signal: j.signal },
    );
    return sharp(out).png().toBuffer();
  };
  const at = [
    0.04,
    ...j.timeline.scenes.map((s) => s.start + s.length * 0.6),
    j.timeline.end.start + j.timeline.end.length - 0.4,
  ];
  const frames: Buffer[] = [];
  for (const [k, t] of at.entries()) frames.push(await shot(t, k));
  const small = await Promise.all(
    frames.map((f) =>
      sharp(f).resize(64, 64, { fit: 'fill' }).greyscale().raw().toBuffer(),
    ),
  );
  const sharpness = await Promise.all(
    frames.map(
      async (f) => (await sharp(f).greyscale().stats()).channels[0].stdev,
    ),
  );
  const change = small
    .slice(1)
    .map(
      (b, i) =>
        b.reduce((n, v, x) => n + Math.abs(v - small[i][x]), 0) / b.length,
    );
  const last = await sharp(frames[frames.length - 1])
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const qr =
    jsQR(new Uint8ClampedArray(last.data), last.info.width, last.info.height)
      ?.data ?? null;
  // Speech is checked on the single voice lines: music would only make the listener guess.
  const heardLines: Measured['heardLines'] = [];
  const keys = [...j.voices.keys()].filter((k) => j.spoken.has(k));
  const files: string[] = [];
  for (const [i, k] of keys.entries()) {
    const w = readWav(j.voices.get(k)!);
    const f = join(j.workDir, `hear-${i}.wav`);
    await writeFile(f, wav(resample(w.samples, w.rate, 16_000), 16_000));
    files.push(f);
  }
  const heard = await hear(
    files,
    j.script.language === 'en' ? 'en' : 'hi',
    j.signal,
  ).catch(() => [] as string[]);
  heard.forEach((h, i) =>
    heardLines.push({
      key: keys[i],
      share: heardShare(j.spoken.get(keys[i])!, h),
    }),
  );
  const letters = heardLines.reduce(
    (n, l) => n + j.spoken.get(l.key)!.length,
    0,
  );
  return {
    seconds: p.durationMs / 1000,
    black: nums(log, /black_duration:([\d.]+)/g).reduce((a, b) => a + b, 0),
    frozen: nums(log, /freeze_duration: ([\d.]+)/g).reduce((a, b) => a + b, 0),
    silent: nums(log, /silence_duration: ([\d.]+)/g).reduce((a, b) => a + b, 0),
    loudness: nums(log, /I:\s+(-?[\d.]+) LUFS/g).pop() ?? null,
    peak: nums(log, /Peak:\s+(-?[\d.]+) dBFS/g).pop() ?? null,
    heard: heardLines.length
      ? heardLines.reduce(
          (n, l) => n + l.share * j.spoken.get(l.key)!.length,
          0,
        ) / letters
      : null,
    heardLines,
    qr,
    frames,
    sharpness,
    change,
  };
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const TRADE =
  /salon|parlou?r|shop|chair|barber|customer|client|hair|shave|scissors|dukaan|kursi|baal|branch|staff|queue|line|booking|appointment|दुकान|कुर्सी|ग्राहक|बाल|सैलून|पार्लर|लाइन|दुल्हन|बुकिंग|शेव/iu;

export function judge(j: ReviewJob, m: Measured): MktReview {
  const s = j.script;
  const problems: Fix[] = [];
  const bad = (scene: string | null, part: Fix['part'], text: string) =>
    void problems.push({ scene, part, text });
  const facts = mktScriptProblems(
    s,
    j.claims,
    j.characters.map((c) => c.key),
  );
  facts.forEach((f) =>
    bad(
      null,
      f.rule === 'CHARACTER' ? 'PICTURE' : 'SCRIPT',
      `${f.text}${f.quote ? ` "${f.quote}"` : ''}`,
    ),
  );

  // ---------- Gates ----------
  const spokenLines = j.timeline.lines.length;
  const voiced = [...j.voices.keys()].filter((k) => k !== 'end').length;
  const weak = m.heardLines.filter(
    (l) => l.share < 0.45 && [...j.spoken.get(l.key)!].length > 8,
  );
  weak.forEach((l) =>
    bad(
      l.key === 'end' ? null : l.key.split('.')[0],
      'VOICE',
      `A listener would not understand this line (${Math.round(l.share * 100)}% recognised).`,
    ),
  );
  if (voiced < spokenLines)
    bad(
      null,
      'VOICE',
      `${spokenLines - voiced} of ${spokenLines} lines have no voice.`,
    );
  const loud =
    m.loudness !== null &&
    m.loudness > -18 &&
    m.loudness < -11 &&
    (m.peak ?? 0) <= 0.1;
  if (!loud)
    bad(
      null,
      'MUSIC',
      `The loudness is ${m.loudness ?? 'unknown'} LUFS; about -14 is right.`,
    );
  const planned = j.timeline.seconds;
  const file =
    Math.abs(m.seconds - planned) < 0.4 &&
    m.black < 0.4 &&
    m.frozen < 4 &&
    m.sharpness.every((x) => x > 8);
  if (!file)
    bad(
      null,
      'FILE',
      `Length ${m.seconds.toFixed(1)} s (planned ${planned.toFixed(1)}), black ${m.black.toFixed(1)} s, frozen ${m.frozen.toFixed(1)} s.`,
    );
  const chunks = j.timeline.lines.flatMap((l) =>
    captionChunks(l, j.width > j.height ? 38 : 24).map((c) => ({
      ...c,
      scene: l.scene,
    })),
  );
  const fast = chunks.filter(
    (c) => [...c.words.join('')].length / Math.max(0.2, c.end - c.start) > 26,
  );
  fast.forEach((c) =>
    bad(
      c.scene,
      'CAPTIONS',
      `The subtitle "${c.words.join(' ')}" is too fast to read.`,
    ),
  );
  const long = chunks.filter((c) => [...c.words.join(' ')].length > 40);
  long.forEach((c) =>
    bad(
      c.scene,
      'CAPTIONS',
      `The subtitle "${c.words.join(' ')}" is too long.`,
    ),
  );
  const captions =
    !j.subtitles || (!long.length && fast.length <= chunks.length * 0.1);
  const link = m.qr === j.link;
  if (!link)
    bad(
      null,
      'BRAND',
      m.qr
        ? 'The QR code leads somewhere else.'
        : 'The QR code on the end card cannot be read.',
    );
  j.licence.forEach((t) => bad(null, 'PICTURE', t));
  j.consent.forEach((t) => bad(null, 'PICTURE', t));
  const gate = (ok: boolean, note: string) => ({ ok, note });
  const gates: Record<MktGate, { ok: boolean; note: string }> = {
    facts: gate(
      !facts.length,
      facts.length
        ? `${facts.length} claims to correct`
        : 'No forbidden claim, every fact has a source',
    ),
    licence: gate(
      !j.licence.length,
      j.licence[0] ??
        'Drawings, music, sounds and fonts are owned or freely licensed',
    ),
    consent: gate(!j.consent.length, j.consent[0] ?? 'No real person appears'),
    brand: gate(
      MKT_CTAS[s.cta.kind].say[s.language] === s.cta.text && link,
      'Official logo file and approved call to action',
    ),
    technical: gate(
      file,
      `${j.width} x ${j.height}, ${m.seconds.toFixed(1)} s, no black or stuck picture over the limit`,
    ),
    audio: gate(
      loud &&
        voiced >= spokenLines &&
        weak.length <= Math.max(1, spokenLines * 0.15),
      m.heard === null
        ? `Loudness ${m.loudness} LUFS. Speech was not checked by a listener model.`
        : `Loudness ${m.loudness} LUFS, ${Math.round(m.heard * 100)}% of the speech recognised`,
    ),
    captions: gate(
      captions,
      j.subtitles
        ? `${chunks.length} subtitles inside the safe area, timed to the voice`
        : 'Subtitles are switched off',
    ),
    link: gate(
      link,
      link ? 'Read from the picture and correct' : 'Not readable or wrong',
    ),
  };

  // ---------- Points ----------
  const first = j.timeline.scenes[0];
  const said = j.timeline.lines[0];
  const moods = new Set(s.scenes.flatMap((x) => x.cast.map((c) => c.mood)));
  const shots = new Set(s.scenes.map((x) => `${x.kind}${x.set}${x.shot}`));
  const persona = MKT_PERSONAS[s.persona];
  const text = s.scenes
    .flatMap((x) => [x.words ?? '', ...x.points, ...x.lines.map((l) => l.text)])
    .join(' ');
  const speakers = new Set(s.scenes.flatMap((x) => x.lines.map((l) => l.who)));
  const mean = m.change.length
    ? m.change.reduce((a, b) => a + b, 0) / m.change.length
    : 0;
  const dull = m.change.filter((c) => c < 3).length;
  const pts = (max: number, list: Array<[boolean, number, string]>) => {
    const missing = list.filter(([ok]) => !ok).map(([, , t]) => t);
    return {
      points: Math.max(
        0,
        max - list.reduce((n, [ok, cost]) => n + (ok ? 0 : cost), 0),
      ),
      note: missing.join('; ') || 'Nothing to improve found',
    };
  };
  const max = (k: MktFactor) => MKT_RUBRIC[k].max;
  const factors: MktReview['factors'] = {
    hook: pts(max('hook'), [
      [words(s.hook) <= 12, 3, 'The first sentence is long'],
      [!!s.scenes[0].words, 4, 'No words on the first picture'],
      [!!said && said.start < 1, 3, 'Nobody speaks in the first second'],
      [first.length <= 6, 2, 'The first scene is long'],
      [s.altHooks.length > 0, 2, 'No second hook to test'],
    ]),
    relevance: pts(max('relevance'), [
      [TRADE.test(text), 6, 'It does not mention salon work'],
      [
        !s.need || (persona.pains as readonly string[]).includes(s.need),
        2,
        'The problem is not typical for this audience',
      ],
      [
        s.scenes.some(
          (x) =>
            ['SHOP', 'PARLOUR', 'COUNTER', 'SPA', 'STREET'].includes(x.set) &&
            x.kind !== 'CARD',
        ),
        3,
        'No salon is seen',
      ],
    ]),
    story: pts(max('story'), [
      [s.scenes.length >= 3, 4, 'Too few scenes for a story'],
      [
        m.seconds >= 12 && m.seconds <= 62,
        3,
        'Shorter than 12 or longer than 62 seconds',
      ],
      [moods.size >= 2 || s.format === 'POSTER', 3, 'The mood never changes'],
      [s.scenes.some((x) => x.cut !== 'CUT'), 1, 'No visible turning point'],
      [speakers.size >= 2, 2, 'Only one voice'],
    ]),
    originality: {
      points: Math.round(
        max('originality') * (1 - Math.max(0, j.similarity - 0.3) / 0.7),
      ),
      note: `Closest earlier piece: ${Math.round(j.similarity * 100)}% alike`,
    },
    emotion: pts(max('emotion'), [
      [moods.size >= 3, 2, 'Few feelings are shown'],
      [
        s.scenes.some((x) => x.shot === 'CLOSE'),
        2,
        'No close picture of a face',
      ],
      [
        s.scenes[s.scenes.length - 1].hold >= 0.6,
        1,
        'The last line has no time to land',
      ],
    ]),
    visual: pts(max('visual'), [
      [shots.size >= Math.min(4, s.scenes.length), 2, 'The pictures repeat'],
      [dull === 0, 2, 'Two scenes look almost the same'],
      [mean > 9, 1, 'Little visual change'],
      [
        m.sharpness.every((x) => x > 18),
        2,
        'A picture has very little contrast',
      ],
      [m.frozen === 0, 1, 'The picture stands still for a while'],
    ]),
    accuracy: pts(max('accuracy'), [
      [!facts.length, 10, 'A claim is not allowed'],
      [
        !s.need || s.facts.length > 0,
        3,
        'No source for what is said about FastQue',
      ],
    ]),
    cta: pts(max('cta'), [
      [link, 5, 'The QR code does not work'],
      [j.voices.has('end'), 2, 'The call to action is not spoken'],
      [j.timeline.end.length >= 3, 2, 'The end card is too short'],
      [words(s.cta.text) <= 8, 1, 'The call to action is long'],
    ]),
    language: pts(max('language'), [
      [
        m.heard === null || m.heard > 0.72,
        2,
        'Parts of the speech are hard to understand',
      ],
      [!weak.length, 1, 'A line was not recognised by the listener model'],
      [
        j.timeline.lines.every((l) => words(l.text) <= 20),
        1,
        'A sentence is long for a video',
      ],
      [
        s.language === 'en' ||
          s.scenes.every((x) =>
            x.lines.every((l) => /[\u0900-\u097F]/.test(l.say ?? l.text)),
          ),
        2,
        'A line has no Hindi spoken form',
      ],
      [m.heard !== null, 1, 'Speech was not checked by a listener model'],
    ]),
  };
  // Fixed checks see mistakes, not taste. They never give full marks for it.
  for (const [k, less] of [
    ['hook', 2],
    ['relevance', 1],
    ['story', 2],
    ['emotion', 2],
    ['visual', 1],
  ] as const) {
    factors[k].points = Math.max(0, factors[k].points - less);
    factors[k].note += `. ${less} held back: a person has to judge this`;
  }
  return {
    score: mktScore(factors),
    factors,
    gates,
    problems: problems.slice(0, 40),
    method: 'RULES',
  };
}
