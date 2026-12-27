import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import QRCode from 'qrcode';
import sharp from 'sharp';
import {
  MKT_RATIOS,
  type MktCharacter,
  type MktRatio,
  type MktScene,
  type MktScript,
} from '@barbercue/shared';
import {
  FfmpegError,
  RenderCancelled,
  ffmpegPath,
  ffmpegThreads,
  runFfmpeg,
} from '../../ai-studio/engine/ffmpeg';
import {
  STUDIO_TRACKS,
  findTrack,
  writeTrack,
} from '../../ai-studio/engine/music';
import { drawText, safeArea } from '../../ai-studio/engine/overlays';
import { drawScene, type Actor, type Extras, type Moment } from './art';
import { RATE, effect, mouths, readWav, resample, wav } from './sound';

export const FPS = 25;
const FONT = join(
  __dirname,
  '../../../assets/ai-studio/fonts/Poppins_700Bold.ttf',
);
const BRAND = join(__dirname, '../../../assets/marketing-agent/brand');
const END_SECONDS = 3.4;

export interface TimedLine {
  scene: string;
  who: string;
  text: string;
  start: number;
  end: number;
}
export interface TimedScene {
  id: string;
  start: number;
  length: number;
}
export interface Timeline {
  seconds: number;
  scenes: TimedScene[];
  lines: TimedLine[];
  end: { start: number; length: number };
}
export interface Picture {
  data: Buffer;
  width: number;
  height: number;
  note?: string;
}
export interface VideoJob {
  script: MktScript;
  characters: MktCharacter[];
  ratio: MktRatio;
  /** One WAV per spoken line: "s1.0", "s1.1", ..., "end". Missing lines are shown but not heard. */
  voices: Map<string, Buffer>;
  /** Pictures and screens by asset key. A clip is a list of frames at FPS. */
  pictures: Map<string, Picture>;
  clips?: Map<string, { frames: string[]; width: number; height: number }>;
  link: string;
  linkText: string;
  subtitles: boolean;
  workDir: string;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}
export interface VideoResult {
  path: string;
  cover: Buffer;
  timeline: Timeline;
  width: number;
  height: number;
}

/** Time to read a line when there is no voice: about 14 letters a second. */
const readingTime = (text: string) => Math.max(1.1, [...text].length / 14);

export function buildTimeline(
  script: MktScript,
  seconds: ReadonlyMap<string, number>,
): Timeline {
  const scenes: TimedScene[] = [];
  const lines: TimedLine[] = [];
  let at = 0;
  for (const s of script.scenes) {
    let t = at + (s.lines.length ? 0.22 : 0);
    s.lines.forEach((l, i) => {
      const d = seconds.get(`${s.id}.${i}`) ?? readingTime(l.text);
      lines.push({
        scene: s.id,
        who: l.who,
        text: l.text,
        start: t,
        end: t + d,
      });
      t += d + 0.16;
    });
    const least =
      s.kind === 'CARD'
        ? 1 + s.points.length * 0.75
        : s.words
          ? Math.max(1.5, [...s.words].length / 15)
          : 1.2;
    const length =
      Math.ceil(
        Math.max(least, t - at - (s.lines.length ? 0.16 : 0)) * FPS +
          s.hold * FPS,
      ) / FPS;
    scenes.push({ id: s.id, start: at, length });
    at += length;
  }
  const length =
    Math.ceil(
      Math.max(END_SECONDS, 0.6 + (seconds.get('end') ?? 0) + 0.9) * FPS,
    ) / FPS;
  return { seconds: at + length, scenes, lines, end: { start: at, length } };
}

export interface Chunk {
  words: string[];
  start: number;
  end: number;
  at: number[];
}
/** Short pieces a phone screen can show, each word with the moment it is spoken. */
export function captionChunks(l: TimedLine, max = 24): Chunk[] {
  const words = l.text.split(/\s+/).filter(Boolean);
  const weight = (w: string) =>
    [...w.replace(/[\u093C\u094D\p{P}]/gu, '')].length +
    1.4 +
    (/[.!?।,]$/.test(w) ? 1.6 : 0);
  const total = words.reduce((n, w) => n + weight(w), 0) || 1;
  const out: Chunk[] = [];
  let t = l.start;
  let now: Chunk | null = null;
  for (const w of words) {
    if (
      !now ||
      [...now.words.join(' ')].length + w.length + 1 > max ||
      /[.!?।]$/.test(now.words[now.words.length - 1])
    )
      out.push((now = { words: [], start: t, end: t, at: [] }));
    now.words.push(w);
    now.at.push(t);
    t += (weight(w) / total) * (l.end - l.start);
    now.end = t;
  }
  return out;
}

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const uri = (png: Buffer, type = 'png') =>
  `data:image/${type};base64,${png.toString('base64')}`;
interface Sticker {
  href: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

async function captionSticker(
  words: string[],
  active: number,
  size: { width: number; height: number },
): Promise<Sticker> {
  const u = Math.min(size.width, size.height) / 1080;
  const safe = safeArea(size);
  const markup = words
    .map(
      (w, i) =>
        `<span foreground="${i === active ? '#FFB066' : '#FFFFFF'}">${esc(w)}</span>`,
    )
    .join(' ');
  const { data, info } = await sharp({
    text: {
      text: markup,
      font: `Poppins Bold ${Math.round(56 * u)}`,
      fontfile: FONT,
      width: Math.round((safe.right - safe.left) * 0.96),
      align: 'center',
      rgba: true,
      dpi: 72,
      wrap: 'word',
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  const [px, py] = [34 * u, 20 * u];
  const [w, h] = [
    Math.round(info.width + px * 2),
    Math.round(info.height + py * 2),
  ];
  const box = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${22 * u}" fill="#141018" fill-opacity="0.82"/></svg>`,
    ),
  )
    .composite([{ input: data, left: Math.round(px), top: Math.round(py) }])
    .png()
    .toBuffer();
  return {
    href: uri(box),
    x: (safe.left + safe.right) / 2 - w / 2,
    y: safe.bottom - h,
    w,
    h,
  };
}

/** The scene's big words on the brand's colours. */
async function headline(
  text: string,
  size: { width: number; height: number },
  big: boolean,
): Promise<Sticker | null> {
  const u = Math.min(size.width, size.height) / 1080;
  const safe = safeArea(size);
  const room = Math.min(safe.right - safe.left, 980 * u);
  const t = await drawText(text, {
    font: 'SANS',
    size: (big ? 78 : 60) * u,
    color: '#FFFFFF',
    maxWidth: room - 88 * u,
    maxHeight: size.height * 0.2,
    align: 'center',
  });
  if (!t) return null;
  const [w, h] = [Math.round(t.width + 88 * u), Math.round(t.height + 56 * u)];
  const png = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0.4"><stop offset="0" stop-color="#d81f52"/><stop offset="1" stop-color="#e2561c"/></linearGradient></defs><rect width="${w}" height="${h}" rx="${30 * u}" fill="url(#g)"/></svg>`,
    ),
  )
    .composite([
      {
        input: t.data,
        left: Math.round((w - t.width) / 2),
        top: Math.round((h - t.height) / 2),
      },
    ])
    .png()
    .toBuffer();
  return {
    href: uri(png),
    x: (safe.left + safe.right) / 2 - w / 2,
    y: safe.top,
    w,
    h,
  };
}
async function small(
  text: string,
  size: { width: number; height: number },
  where: 'TOP' | 'BOTTOM',
): Promise<Sticker | null> {
  const u = Math.min(size.width, size.height) / 1080;
  const t = await drawText(text, {
    font: 'BODY',
    size: 27 * u,
    color: '#FFFFFF',
    maxWidth: size.width * 0.8,
    maxHeight: 40 * u,
    align: 'center',
  });
  if (!t) return null;
  const [w, h] = [Math.round(t.width + 32 * u), Math.round(t.height + 16 * u)];
  const png = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${h / 2}" fill="#000" fill-opacity="0.5"/></svg>`,
    ),
  )
    .composite([
      {
        input: t.data,
        left: Math.round((w - t.width) / 2),
        top: Math.round((h - t.height) / 2),
      },
    ])
    .png()
    .toBuffer();
  const safe = safeArea(size);
  return {
    href: uri(png),
    x: safe.left,
    y: where === 'TOP' ? safe.top - h - 14 * u : safe.bottom + 10 * u,
    w,
    h,
  };
}

const FICTION = {
  en: 'Fictional story, animated',
  hinglish: 'Kalpanik kahani, animated',
  hi: 'काल्पनिक कहानी, एनिमेटेड',
} as const;
const SAMPLE = {
  en: 'Real FastQue screen, sample data',
  hinglish: 'Asli FastQue screen, sample data',
  hi: 'असली FastQue स्क्रीन, नमूना डेटा',
} as const;

async function endCard(
  job: Pick<VideoJob, 'script' | 'link' | 'linkText'>,
  size: { width: number; height: number },
): Promise<Array<Sticker & { from: number }>> {
  const { width: W, height: H } = size;
  const u = Math.min(W, H) / 1080;
  const wide = W > H;
  const logo = await sharp(join(BRAND, 'lockup.png'))
    .resize(Math.round(780 * u))
    .png()
    .toBuffer({ resolveWithObject: true });
  const cta = await headline(job.script.cta.text, size, true);
  const url = await drawText(job.linkText, {
    font: 'SANS',
    size: 46 * u,
    color: '#FFFFFF',
    maxWidth: W * 0.8,
    maxHeight: 70 * u,
    align: 'center',
  });
  const side = Math.round((wide ? 330 : H / W > 1.5 ? 400 : 280) * u);
  const qr = await QRCode.toBuffer(job.link, {
    width: side,
    margin: 3,
    errorCorrectionLevel: 'M',
  });
  const gap = 44 * u;
  const parts = [
    { href: uri(logo.data), w: logo.info.width, h: logo.info.height, from: 0 },
    cta && { ...cta, from: 0.25 },
    { href: uri(qr), w: side, h: side, from: 0.5 },
    url && { href: uri(url.data), w: url.width, h: url.height, from: 0.6 },
  ].filter((x) => !!x);
  let y = (H - parts.reduce((n, p) => n + p.h + gap, -gap)) / 2;
  return parts.map((p) => {
    const s = { ...p, x: (W - p.w) / 2, y };
    y += p.h + gap;
    return s;
  });
}

const image = (s: Sticker, o = 1, dy = 0, k = 1) =>
  o <= 0
    ? ''
    : `<image href="${s.href}" x="${(s.x + (s.w * (1 - k)) / 2).toFixed(1)}" y="${(s.y + dy + (s.h * (1 - k)) / 2).toFixed(1)}" width="${(s.w * k).toFixed(1)}" height="${(s.h * k).toFixed(1)}" opacity="${o.toFixed(2)}"/>`;
const pop = (t: number) =>
  t <= 0 ? 0 : t >= 0.26 ? 1 : 1 - (1 - t / 0.26) ** 3;

/** Everything that is the same in all frames, prepared once; then any frame can be drawn on its own. */
export async function painter(job: VideoJob, timeline: Timeline) {
  const [width, height] = MKT_RATIOS[job.ratio];
  const size = { width, height };
  const u = Math.min(width, height) / 1080;
  const people = new Map(job.characters.map((c) => [c.key, c]));
  const code = QRCode.create(job.link, { errorCorrectionLevel: 'M' }).modules;
  const qr: Extras['qr'] = {
    size: code.size,
    dark: (x, y) => !!code.get(y, x),
  };
  const { script } = job;
  const mouth = new Map<string, number[]>();
  for (const [k, b] of job.voices) {
    const { samples, rate } = readWav(b);
    mouth.set(k, mouths(samples, rate, FPS));
  }
  const pictures = new Map<string, Extras['picture']>();
  for (const [k, p] of job.pictures) {
    const { data, info } = await sharp(p.data)
      .resize(Math.min(p.width, Math.round(width * 1.15)), undefined, {
        withoutEnlargement: true,
      })
      .jpeg({ quality: 88 })
      .toBuffer({ resolveWithObject: true });
    pictures.set(k, {
      href: uri(data, 'jpeg'),
      width: info.width,
      height: info.height,
    });
  }
  const words = new Map<string, Sticker>();
  const points = new Map<string, Sticker[]>();
  for (const [i, s] of script.scenes.entries()) {
    const w =
      s.words && (await headline(s.words, size, i === 0 || s.kind === 'CARD'));
    if (w) words.set(s.id, w);
    if (s.kind === 'CARD' && s.points.length) {
      const safe = safeArea(size);
      let y = safe.top + (w ? w.h + 70 * u : height * 0.12);
      const list: Sticker[] = [];
      const room = (safe.bottom - 220 * u - y) / s.points.length;
      for (const [k, p] of s.points.entries()) {
        const t = await drawText(p, {
          font: 'SANS',
          size: 58 * u,
          color: '#FFFFFF',
          maxWidth: safe.right - safe.left - 150 * u,
          maxHeight: Math.min(190 * u, room - 30 * u),
        });
        const n = await drawText(String(k + 1), {
          font: 'SANS',
          size: 46 * u,
          color: '#FFFFFF',
          maxWidth: 80 * u,
          maxHeight: 60 * u,
        });
        if (!t || !n) continue;
        const h = Math.max(t.height, 92 * u);
        const w2 = Math.round(safe.right - safe.left);
        const png = await sharp(
          Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${w2}" height="${Math.round(h)}"><circle cx="${46 * u}" cy="${h / 2}" r="${44 * u}" fill="#f2295c"/></svg>`,
          ),
        )
          .composite([
            {
              input: n.data,
              left: Math.round(46 * u - n.width / 2),
              top: Math.round(h / 2 - n.height / 2),
            },
            {
              input: t.data,
              left: Math.round(124 * u),
              top: Math.round((h - t.height) / 2),
            },
          ])
          .png()
          .toBuffer();
        list.push({ href: uri(png), x: safe.left, y, w: w2, h: Math.round(h) });
        y += h + 40 * u;
      }
      points.set(s.id, list);
    }
  }
  const mark = await sharp(join(BRAND, 'mark.png'))
    .resize(Math.round(104 * u))
    .png()
    .toBuffer({ resolveWithObject: true });
  const safe = safeArea(size);
  const logo: Sticker = {
    href: uri(mark.data),
    x: width - mark.info.width - 36 * u,
    y: Math.max(30 * u, safe.top - mark.info.height - 26 * u),
    w: mark.info.width,
    h: mark.info.height,
  };
  const fiction = script.fictional
    ? await small(FICTION[script.language], size, 'TOP')
    : null;
  const sample = await small(SAMPLE[script.language], size, 'BOTTOM');
  const end = await endCard(job, size);
  const chunks = job.subtitles
    ? timeline.lines.flatMap((l) => captionChunks(l, width > height ? 38 : 24))
    : [];
  const captions = new Map<string, Promise<Sticker>>();
  const caption = (c: Chunk, active: number) => {
    const k = `${c.start}:${active}`;
    let p = captions.get(k);
    if (!p) captions.set(k, (p = captionSticker(c.words, active, size)));
    return p;
  };
  const backdrop: MktScene = { ...script.scenes[0], kind: 'CARD', id: 's0' };

  const scenePart = (i: number, t: number): string => {
    const s = script.scenes[i];
    const at = timeline.scenes[i];
    const cast: Actor[] = s.cast.flatMap((c) => {
      const p = people.get(c.who);
      return p
        ? [{ who: c.who, look: p.look, mood: c.mood, action: c.action }]
        : [];
    });
    const first = timeline.lines.findIndex((l) => l.scene === s.id);
    const k = timeline.lines.findIndex(
      (l) => l.scene === s.id && t >= l.start && t < l.end,
    );
    const open =
      k < 0
        ? 0
        : (mouth.get(`${s.id}.${k - first}`)?.[
            Math.floor((t - timeline.lines[k].start) * FPS)
          ] ?? 0.45 + 0.4 * Math.sin(t * 19));
    const m: Moment = {
      t: t - at.start,
      length: at.length,
      speaker: k < 0 ? null : timeline.lines[k].who,
      mouth: open,
    };
    const clip = s.asset ? job.clips?.get(s.asset) : undefined;
    const picture = clip
      ? {
          href: clip.frames[
            Math.min(clip.frames.length - 1, Math.floor(m.t * FPS))
          ],
          width: clip.width,
          height: clip.height,
        }
      : s.asset
        ? pictures.get(s.asset)
        : undefined;
    return drawScene(s, cast, m, size, { qr, picture });
  };

  const frame = async (t: number): Promise<string> => {
    let body = '';
    if (t >= timeline.end.start) {
      const q = t - timeline.end.start;
      body =
        drawScene(
          backdrop,
          [],
          { t: q, length: timeline.end.length, speaker: null, mouth: 0 },
          size,
        ) +
        end
          .map((s) => image(s, pop(q - s.from), (1 - pop(q - s.from)) * 40 * u))
          .join('') +
        (fiction
          ? image({
              ...fiction,
              x: (width - fiction.w) / 2,
              y: height * 0.94 - fiction.h,
            })
          : '');
    } else {
      let i = timeline.scenes.length - 1;
      while (i > 0 && t < timeline.scenes[i].start) i--;
      const s = script.scenes[i];
      const q = t - timeline.scenes[i].start;
      body = scenePart(i, t);
      if (i > 0 && s.cut !== 'CUT' && q < 0.3) {
        const before = scenePart(i - 1, timeline.scenes[i].start - 0.001);
        const k = pop(q * 0.87);
        body = `${before}<g ${s.cut === 'FADE' ? `opacity="${k.toFixed(2)}"` : `transform="translate(${((1 - k) * width).toFixed(1)} 0)"`}>${body}</g>`;
      }
      const w = words.get(s.id);
      // The first words stand there from the very first frame: that is the picture people decide on.
      if (w)
        body +=
          i === 0
            ? image(w, 1, 0, 1 + 0.05 * Math.max(0, 1 - q / 0.3))
            : image(w, pop(q), 0, 0.86 + 0.14 * pop(q));
      points
        .get(s.id)
        ?.forEach(
          (p, k) =>
            (body += image(
              p,
              pop(q - 0.35 - k * 0.7),
              (1 - pop(q - 0.35 - k * 0.7)) * 34 * u,
            )),
        );
      if (s.kind === 'SCREEN' && sample) body += image(sample);
      if (i > 0) body += image(logo, 0.96);
      if (fiction && t < 4) body += image(fiction, Math.min(1, 4 - t));
      const c = chunks.find((x) => t >= x.start - 0.04 && t < x.end + 0.1);
      if (c)
        body += image(
          await caption(
            c,
            Math.max(0, c.at.filter((a) => t >= a - 0.02).length - 1),
          ),
        );
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`;
  };
  return { width, height, frame, chunks };
}

/** Voice, effects and music as three tracks of the video's length. */
async function soundTracks(
  job: VideoJob,
  tl: Timeline,
): Promise<{ voice: string; fx: string; music: string }> {
  const n = Math.ceil(tl.seconds * RATE);
  const [voice, fx] = [new Float32Array(n), new Float32Array(n)];
  const put = (to: Float32Array, x: Float32Array, at: number, gain = 1) => {
    const from = Math.round(at * RATE);
    for (let i = 0; i < x.length && from + i < n; i++)
      to[from + i] += x[i] * gain;
  };
  const count = new Map<string, number>();
  for (const l of tl.lines) {
    const k = count.get(l.scene) ?? 0;
    count.set(l.scene, k + 1);
    const b = job.voices.get(`${l.scene}.${k}`);
    if (b) {
      const w = readWav(b);
      put(voice, resample(w.samples, w.rate), l.start);
    }
  }
  const last = job.voices.get('end');
  if (last) {
    const w = readWav(last);
    put(voice, resample(w.samples, w.rate), tl.end.start + 0.6);
  }
  job.script.scenes.forEach((s, i) => {
    if (s.sound !== 'NONE')
      put(fx, effect(s.sound), tl.scenes[i].start + 0.05, 0.55);
    if (s.cut === 'SLIDE')
      put(fx, effect('WHOOSH'), Math.max(0, tl.scenes[i].start - 0.08), 0.35);
  });
  put(fx, effect('DING'), tl.end.start + 0.1, 0.4);
  const paths = {
    voice: join(job.workDir, 'voice.wav'),
    fx: join(job.workDir, 'fx.wav'),
    music: join(job.workDir, 'music.wav'),
  };
  await writeFile(paths.voice, wav(voice));
  await writeFile(paths.fx, wav(fx));
  const track = findTrack(job.script.music) ?? STUDIO_TRACKS[5];
  await writeTrack(paths.music, track.id, track.bpm, tl.seconds);
  return paths;
}

const LOUDNESS = 'loudnorm=I=-14:TP=-1.5:LRA=11';
export async function renderVideo(job: VideoJob): Promise<VideoResult> {
  const seconds = new Map<string, number>();
  for (const [k, b] of job.voices) {
    const w = readWav(b);
    seconds.set(k, w.samples.length / w.rate);
  }
  const timeline = buildTimeline(job.script, seconds);
  const paint = await painter(job, timeline);
  const tracks = await soundTracks(job, timeline);
  const path = join(job.workDir, `video-${job.ratio.replace(':', 'x')}.mp4`);
  const total = Math.round(timeline.seconds * FPS);
  const child = spawn(
    ffmpegPath(),
    [
      '-hide_banner',
      '-y',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-s',
      `${paint.width}x${paint.height}`,
      '-r',
      String(FPS),
      '-i',
      'pipe:0',
      '-i',
      tracks.voice,
      '-i',
      tracks.fx,
      '-i',
      tracks.music,
      '-filter_complex',
      // The music steps back whenever somebody speaks.
      `[1:a]asplit=2[v][key];[3:a]volume=0.32,aformat=channel_layouts=mono,afade=t=out:st=${Math.max(0, timeline.seconds - 1).toFixed(2)}:d=1[m];[m][key]sidechaincompress=threshold=0.015:ratio=9:attack=15:release=420[d];[v][2:a][d]amix=inputs=3:normalize=0:duration=longest,${LOUDNESS},aresample=44100[a]`,
      '-map',
      '0:v',
      '-map',
      '[a]',
      '-vf',
      'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-profile:v',
      'high',
      '-g',
      String(FPS * 2),
      '-colorspace',
      'bt709',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-threads',
      String(ffmpegThreads()),
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-ac',
      '2',
      '-t',
      timeline.seconds.toFixed(3),
      '-movflags',
      '+faststart',
      path,
    ],
    { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true },
  );
  if (child.pid)
    try {
      setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {
      /* Not allowed here: normal priority then. */
    }
  let log = '';
  // Set inside a callback, so it lives in an object.
  const broken: { error?: Error } = {};
  child.stderr.on(
    'data',
    (d: Buffer) => (log = (log + d.toString()).slice(-6000)),
  );
  child.stdin.on('error', () => undefined);
  const closed = new Promise<number | null>((resolve) => {
    child.on('close', resolve);
    child.on('error', (e) => {
      broken.error = new FfmpegError(`FFmpeg could not start: ${e.message}`);
      resolve(-1);
    });
  });
  try {
    const ahead = Math.max(2, ffmpegThreads());
    const waiting: Array<Promise<Buffer>> = [];
    const make = async (f: number) =>
      sharp(Buffer.from(await paint.frame(f / FPS)), { unlimited: true })
        .removeAlpha()
        .raw()
        .toBuffer();
    for (let f = 0, next = 0; f < total; f++) {
      if (job.signal?.aborted) throw new RenderCancelled();
      while (next < total && waiting.length < ahead) {
        const p = make(next++);
        p.catch(() => undefined);
        waiting.push(p);
      }
      const data = await waiting.shift()!;
      if (broken.error || child.exitCode !== null) break;
      if (!child.stdin.write(data))
        await Promise.race([
          new Promise((r) => child.stdin.once('drain', r)),
          closed,
        ]);
      if (f % 20 === 0) job.onProgress?.(Math.round((f / total) * 100));
    }
    child.stdin.end();
  } catch (e) {
    child.kill('SIGKILL');
    await closed;
    throw e;
  }
  const exit = await closed;
  if (broken.error) throw broken.error;
  if (exit !== 0)
    throw new FfmpegError(`FFmpeg failed (${exit}): ${log.slice(-900)}`);
  return {
    path,
    cover: await cover(job, timeline, paint),
    timeline,
    width: paint.width,
    height: paint.height,
  };
}

/** The still that stands for the video: the opening scene with the cover words. */
async function cover(
  job: VideoJob,
  tl: Timeline,
  paint: {
    width: number;
    height: number;
    frame: (t: number) => Promise<string>;
  },
): Promise<Buffer> {
  const size = { width: paint.width, height: paint.height };
  const first = { ...job.script.scenes[0], words: job.script.cover };
  const p = await painter(
    {
      ...job,
      script: { ...job.script, scenes: [first, ...job.script.scenes.slice(1)] },
      subtitles: false,
    },
    tl,
  );
  return sharp(
    Buffer.from(await p.frame(Math.min(0.9, tl.scenes[0].length * 0.6))),
    { unlimited: true },
  )
    .resize(size.width, size.height)
    .jpeg({ quality: 88 })
    .toBuffer();
}

/** Graphics: one picture per scene, with the end card's link on the last one. */
export async function renderGraphics(job: VideoJob): Promise<Buffer[]> {
  const tl = buildTimeline(job.script, new Map());
  const p = await painter({ ...job, subtitles: false }, tl);
  const at = [
    ...tl.scenes.map((s) => s.start + s.length * 0.97),
    tl.end.start + tl.end.length * 0.95,
  ];
  return Promise.all(
    at.map(async (t) =>
      sharp(Buffer.from(await p.frame(t)), { unlimited: true })
        .jpeg({ quality: 90 })
        .toBuffer(),
    ),
  );
}

/** A provider's video clip as separate pictures, so words and subtitles are always drawn by us. */
export async function clipFrames(
  path: string,
  dir: string,
  size: { width: number; height: number },
  signal?: AbortSignal,
): Promise<string[]> {
  await runFfmpeg(
    [
      '-i',
      path,
      '-vf',
      `fps=${FPS},scale=${size.width}:${size.height}:force_original_aspect_ratio=increase,crop=${size.width}:${size.height}`,
      '-q:v',
      '4',
      join(dir, 'f%05d.jpg'),
    ],
    { signal },
  );
  const { readdir } = await import('node:fs/promises');
  const names = (await readdir(dir))
    .filter((f) => /^f\d{5}\.jpg$/.test(f))
    .sort();
  return Promise.all(
    names.map(async (n) => uri(await readFile(join(dir, n)), 'jpeg')),
  );
}
