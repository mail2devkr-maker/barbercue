import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { AI_STUDIO_LIMITS } from '@barbercue/shared';
import { ffmpegThreads, FfmpegError, input, probe, runFfmpeg } from './ffmpeg';
import type { MediaAnalysis } from './timeline';

const SIDE = 320;

/** Variance of the Laplacian: how much fine detail a grey picture has. Low means out of focus. */
export function sharpnessOf(grey: Uint8Array, width = SIDE, height = SIDE): number {
  let sum = 0; let square = 0; let n = 0;
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x;
    const v = grey[i - 1] + grey[i + 1] + grey[i - width] + grey[i + width] - 4 * grey[i];
    sum += v; square += v * v; n++;
  }
  return Math.round((square / n - (sum / n) ** 2) * 10) / 10;
}
export const averageOf = (grey: Uint8Array) => { let s = 0; for (const v of grey) s += v; return Math.round((s / grey.length) * 10) / 10; };

async function pictureFacts(image: Buffer): Promise<Pick<MediaAnalysis, 'sharpness' | 'luma' | 'hash' | 'focus'>> {
  const grey = await sharp(image).resize(SIDE, SIDE, { fit: 'fill' }).greyscale().raw().toBuffer();
  const tiny = await sharp(image).resize(9, 8, { fit: 'fill' }).greyscale().raw().toBuffer();
  let hash = '';
  for (let y = 0; y < 8; y++) for (let half = 0; half < 2; half++) {
    let nibble = 0;
    for (let x = 0; x < 4; x++) { const i = y * 9 + half * 4 + x; nibble = (nibble << 1) | (tiny[i] > tiny[i + 1] ? 1 : 0); }
    hash += nibble.toString(16);
  }
  return { sharpness: sharpnessOf(grey), luma: averageOf(grey), hash, focus: await focusOf(image) };
}

/**
 * The part of a picture people look at first (skin tones, contrast, saturated colour), found by
 * libvips. It keeps faces and hair in frame without recognising anyone or storing biometric data.
 */
export async function focusOf(image: Buffer): Promise<{ x: number; y: number }> {
  const small = await sharp(image).resize(480, 480, { fit: 'inside' }).toBuffer({ resolveWithObject: true });
  const { width, height } = small.info;
  const side = Math.round(Math.min(width, height) * 0.6);
  const { info } = await sharp(small.data).resize(side, side, { fit: 'cover', position: 'attention' }).toBuffer({ resolveWithObject: true });
  const at = (v: number | undefined, size: number) => (v === undefined || !Number.isFinite(v) ? 0.5 : 0.5 + (Math.min(1, Math.max(0, v / size)) - 0.5) * 0.75);
  // Pulled a little towards the middle, because one bright corner can win.
  // The point is given on the picture after it was shrunk to cover the square.
  const k = side / Math.min(width, height);
  return { x: at(info.attentionX, width * k), y: at(info.attentionY, height * k) };
}

export interface PreparedMedia { width: number; height: number; durationMs: number | null; hasAudio: boolean; thumb: Buffer; analysis: MediaAnalysis }

const thumbOf = (image: Buffer) => sharp(image).resize(480, 480, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();

/** Turns the photo upright, drops its location and camera data, and measures it. */
export async function preparePhoto(source: Buffer): Promise<PreparedMedia & { image: Buffer }> {
  const { data: image, info } = await sharp(source, { limitInputPixels: 80_000_000, failOn: 'error' })
    .rotate().resize(2880, 2880, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' })
    .toColourspace('srgb').jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
  return { image, width: info.width, height: info.height, durationMs: null, hasAudio: false, thumb: await thumbOf(image), analysis: await pictureFacts(image) };
}

/** Makes an upright, standard-colour working copy of a clip and measures it every half second. */
export async function prepareVideo(source: string, format: string, target: string, workDir: string, signal?: AbortSignal): Promise<PreparedMedia> {
  const before = await probe(source, format);
  if (before.durationMs && before.durationMs < 400) throw new FfmpegError('This clip is too short.');
  const fast = before.fps >= 50;
  const filters = [
    "scale='if(gt(iw,ih),-2,min(1080,iw))':'if(gt(iw,ih),min(1080,ih),-2)'",
    // iPhones record HDR by default; without this step its colours come out grey.
    ...(before.hdr ? ['zscale=t=linear:npl=203', 'format=gbrpf32le', 'zscale=p=bt709', 'tonemap=hable:desat=0', 'zscale=t=bt709:m=bt709:r=tv'] : []),
    `fps=${fast ? 60 : 30}`, 'format=yuv420p',
  ];
  await runFfmpeg([
    ...input(source, format), '-t', String(AI_STUDIO_LIMITS.maxVideoSeconds), '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1',
    '-vf', filters.join(','), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-g', '30', '-threads', String(ffmpegThreads()),
    '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2', '-movflags', '+faststart', '-f', 'mp4', target,
  ], { signal, timeoutMs: 8 * 60_000 });
  const now = await probe(target, 'mov');

  const samples: NonNullable<MediaAnalysis['samples']> = [];
  const cutsMs: number[] = [];
  let rest: Buffer = Buffer.alloc(0);
  let last: Buffer | null = null;
  const size = SIDE * SIDE;
  await runFfmpeg([...input(target, 'mov'), '-an', '-vf', `fps=2,scale=${SIDE}:${SIDE},format=gray`, '-f', 'rawvideo', 'pipe:1'], {
    signal,
    onData: (d) => {
      rest = rest.length ? Buffer.concat([rest, d]) : d;
      while (rest.length >= size) {
        const frame = Buffer.from(rest.subarray(0, size));
        rest = rest.subarray(size);
        let change = 0;
        if (last) { for (let i = 0; i < size; i += 4) change += Math.abs(frame[i] - last[i]); change /= size / 4; }
        const ms = samples.length * 500;
        const usual = samples.length > 2 ? samples.slice(-4).reduce((n, s) => n + s.motion, 0) / Math.min(4, samples.length) : 12;
        if (change > 32 && change > usual * 2.5) cutsMs.push(ms - 250);
        samples.push({ ms, sharpness: sharpnessOf(frame), luma: averageOf(frame), motion: Math.round(change * 10) / 10 });
        last = frame;
      }
    },
  });
  const usable = samples.filter((s) => s.luma > 20);
  const best = [...(usable.length ? usable : samples)].sort((a, b) => b.sharpness - a.sharpness)[0] ?? { ms: 0, sharpness: 0, luma: 0, motion: 0 };
  const still = `${workDir}/still.jpg`;
  await runFfmpeg(['-ss', String(Math.min(best.ms, Math.max(0, now.durationMs - 100)) / 1000), ...input(target, 'mov'), '-frames:v', '1', '-q:v', '3', still], { signal });
  const image = await readFile(still);
  const facts = await pictureFacts(image);
  return {
    width: now.width, height: now.height, durationMs: now.durationMs, hasAudio: now.hasAudio, thumb: await thumbOf(image),
    analysis: { ...facts, sharpness: best.sharpness, luma: averageOf(Buffer.from(samples.map((s) => Math.round(s.luma)))) || facts.luma, cutsMs, samples, sourceFps: before.fps },
  };
}
