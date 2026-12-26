import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { AI_STUDIO_LIMITS } from '@barbercue/shared';
import { ffmpegThreads, FfmpegError, input, probe, runFfmpeg } from './ffmpeg';
import type { MediaAnalysis } from './timeline';

const SIDE = 320;

/** Variance of the Laplacian: how much fine detail a grey picture has. Low means out of focus. */
export function sharpnessOf(
  grey: Uint8Array,
  width = SIDE,
  height = SIDE,
): number {
  let sum = 0;
  let square = 0;
  let n = 0;
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const v =
        grey[i - 1] +
        grey[i + 1] +
        grey[i - width] +
        grey[i + width] -
        4 * grey[i];
      sum += v;
      square += v * v;
      n++;
    }
  return Math.round((square / n - (sum / n) ** 2) * 10) / 10;
}
export const averageOf = (grey: Uint8Array) => {
  let s = 0;
  for (const v of grey) s += v;
  return Math.round((s / grey.length) * 10) / 10;
};

async function pictureFacts(
  image: Buffer,
): Promise<Pick<MediaAnalysis, 'sharpness' | 'luma' | 'hash' | 'focus'>> {
  const grey = await sharp(image)
    .resize(SIDE, SIDE, { fit: 'fill' })
    .greyscale()
    .raw()
    .toBuffer();
  const tiny = await sharp(image)
    .resize(9, 8, { fit: 'fill' })
    .greyscale()
    .raw()
    .toBuffer();
  let hash = '';
  for (let y = 0; y < 8; y++)
    for (let half = 0; half < 2; half++) {
      let nibble = 0;
      for (let x = 0; x < 4; x++) {
        const i = y * 9 + half * 4 + x;
        nibble = (nibble << 1) | (tiny[i] > tiny[i + 1] ? 1 : 0);
      }
      hash += nibble.toString(16);
    }
  return {
    sharpness: sharpnessOf(grey),
    luma: averageOf(grey),
    hash,
    focus: await focusOf(image),
  };
}

/** Slides a window along one side and returns the centre (0..1) of the place that holds the most. */
function bestWindow(sums: Float32Array, size: number): number {
  let best = 0;
  let at = sums.length / 2;
  for (let c = size / 2; c <= sums.length - size / 2; c += 0.5) {
    let total = 0;
    for (let i = 0; i < sums.length; i++) {
      const d = Math.abs(i + 0.5 - c) / (size / 2);
      if (d < 1) total += sums[i] * (1 - d * d * 0.8);
    }
    if (total > best) {
      best = total;
      at = c;
    }
  }
  return at / sums.length;
}

/**
 * Where to aim when a picture is cropped: the reel-shaped window with the most skin tone and detail,
 * leaning to the middle. Very bright skin colours are left out, because cream chairs and walls have
 * them too. It only measures colour: nobody is recognised and nothing about a face is stored.
 */
export async function focusOf(
  image: Buffer,
): Promise<{ x: number; y: number }> {
  const {
    data,
    info: { width: w, height: h },
  } = await sharp(image)
    .resize(128, 128, { fit: 'inside' })
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const luma = new Float32Array(w * h);
  for (let i = 0; i < luma.length; i++)
    luma[i] =
      0.299 * data[i * 3] + 0.587 * data[i * 3 + 1] + 0.114 * data[i * 3 + 2];
  const cols = new Float32Array(w);
  const rows = new Float32Array(h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const l = luma[i];
      const cr = 0.713 * (data[i * 3] - l) + 128;
      const cb = 0.564 * (data[i * 3 + 2] - l) + 128;
      const skin =
        cr > 136 && cr < 172 && cb > 88 && cb < 124 && l > 35 && l < 205
          ? 1 - Math.min(1, Math.abs(cr - 150) / 26) * 0.5
          : 0;
      const edge = Math.min(
        1,
        (Math.abs(luma[i + 1] - luma[i - 1]) +
          Math.abs(luma[i + w] - luma[i - w])) /
          120,
      );
      const dx = (x / w - 0.5) / 0.42;
      const dy = (y / h - 0.42) / 0.5;
      const weight =
        (skin * (0.35 + edge * 1.3) + edge * 0.18) *
        Math.exp(-0.5 * (dx * dx + dy * dy));
      cols[x] += weight;
      rows[y] += weight;
    }
  return {
    x: bestWindow(cols, Math.min(w, (h * 9) / 16)),
    y: bestWindow(rows, Math.min(h, w * 0.8)),
  };
}

export interface PreparedMedia {
  width: number;
  height: number;
  durationMs: number | null;
  hasAudio: boolean;
  thumb: Buffer;
  analysis: MediaAnalysis;
}

const thumbOf = (image: Buffer) =>
  sharp(image)
    .resize(480, 480, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 78 })
    .toBuffer();

/** Turns the photo upright, drops its location and camera data, and measures it. */
export async function preparePhoto(
  source: Buffer,
): Promise<PreparedMedia & { image: Buffer }> {
  const { data: image, info } = await sharp(source, {
    limitInputPixels: 80_000_000,
    failOn: 'error',
  })
    .rotate()
    .resize(2880, 2880, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .jpeg({ quality: 92 })
    .toBuffer({ resolveWithObject: true });
  return {
    image,
    width: info.width,
    height: info.height,
    durationMs: null,
    hasAudio: false,
    thumb: await thumbOf(image),
    analysis: await pictureFacts(image),
  };
}

/** Makes an upright, standard-colour working copy of a clip and measures it every half second. */
export async function prepareVideo(
  source: string,
  format: string,
  target: string,
  workDir: string,
  signal?: AbortSignal,
): Promise<PreparedMedia> {
  const before = await probe(source, format);
  if (before.durationMs && before.durationMs < 400)
    throw new FfmpegError('This clip is too short.');
  const fast = before.fps >= 50;
  const filters = [
    "scale='if(gt(iw,ih),-2,min(1080,iw))':'if(gt(iw,ih),min(1080,ih),-2)'",
    // iPhones record HDR by default; without this step its colours come out grey.
    ...(before.hdr
      ? [
          'zscale=t=linear:npl=203',
          'format=gbrpf32le',
          'zscale=p=bt709',
          'tonemap=hable:desat=0',
          'zscale=t=bt709:m=bt709:r=tv',
        ]
      : []),
    `fps=${fast ? 60 : 30}`,
    'format=yuv420p',
  ];
  await runFfmpeg(
    [
      ...input(source, format),
      '-t',
      String(AI_STUDIO_LIMITS.maxVideoSeconds),
      '-map',
      '0:v:0',
      '-map',
      '0:a:0?',
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-vf',
      filters.join(','),
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '19',
      '-g',
      '30',
      '-threads',
      String(ffmpegThreads()),
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      '-f',
      'mp4',
      target,
    ],
    { signal, timeoutMs: 8 * 60_000 },
  );
  const now = await probe(target, 'mov');

  const samples: NonNullable<MediaAnalysis['samples']> = [];
  const cutsMs: number[] = [];
  let rest: Buffer = Buffer.alloc(0);
  let last: Buffer | null = null;
  const size = SIDE * SIDE;
  await runFfmpeg(
    [
      ...input(target, 'mov'),
      '-an',
      '-vf',
      `fps=2,scale=${SIDE}:${SIDE},format=gray`,
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    {
      signal,
      onData: (d) => {
        rest = rest.length ? Buffer.concat([rest, d]) : d;
        while (rest.length >= size) {
          const frame = Buffer.from(rest.subarray(0, size));
          rest = rest.subarray(size);
          let change = 0;
          if (last) {
            for (let i = 0; i < size; i += 4)
              change += Math.abs(frame[i] - last[i]);
            change /= size / 4;
          }
          const ms = samples.length * 500;
          const usual =
            samples.length > 2
              ? samples.slice(-4).reduce((n, s) => n + s.motion, 0) /
                Math.min(4, samples.length)
              : 12;
          if (change > 32 && change > usual * 2.5) cutsMs.push(ms - 250);
          samples.push({
            ms,
            sharpness: sharpnessOf(frame),
            luma: averageOf(frame),
            motion: Math.round(change * 10) / 10,
          });
          last = frame;
        }
      },
    },
  );
  const usable = samples.filter((s) => s.luma > 20);
  const best = [...(usable.length ? usable : samples)].sort(
    (a, b) => b.sharpness - a.sharpness,
  )[0] ?? { ms: 0, sharpness: 0, luma: 0, motion: 0 };
  const still = `${workDir}/still.jpg`;
  await runFfmpeg(
    [
      '-ss',
      String(Math.min(best.ms, Math.max(0, now.durationMs - 100)) / 1000),
      ...input(target, 'mov'),
      '-frames:v',
      '1',
      '-q:v',
      '3',
      still,
    ],
    { signal },
  );
  const image = await readFile(still);
  const facts = await pictureFacts(image);
  return {
    width: now.width,
    height: now.height,
    durationMs: now.durationMs,
    hasAudio: now.hasAudio,
    thumb: await thumbOf(image),
    analysis: {
      ...facts,
      sharpness: best.sharpness,
      luma:
        averageOf(Buffer.from(samples.map((s) => Math.round(s.luma)))) ||
        facts.luma,
      cutsMs,
      samples,
      sourceFps: before.fps,
    },
  };
}
