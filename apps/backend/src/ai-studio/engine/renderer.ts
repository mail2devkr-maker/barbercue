import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { AiStudioSettings } from '@barbercue/shared';
import { ffmpegThreads, input, runFfmpeg } from './ffmpeg';
import {
  badgeLayer,
  logoLayer,
  outroLayers,
  titleLayers,
  type Brand,
  type Layer,
  type Words,
} from './overlays';
import { findTemplate, STUDIO_TEMPLATES } from './templates';
import { writeTrack } from './music';
import {
  WIDE_BELOW,
  type Clip,
  type Timeline,
  type TimelineMedia,
} from './timeline';

/** A wide picture on a tall screen is shown this much larger than edge to edge, which reads better on a phone. */
const WIDE_ZOOM = 1.7;

export interface RenderJob {
  timeline: Timeline;
  settings: AiStudioSettings;
  media: (TimelineMedia & { path: string })[];
  brand: Brand;
  words: Words;
  workDir: string;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}
export interface RenderResult {
  path: string;
  cover: Buffer;
  width: number;
  height: number;
  durationMs: number | null;
}

const FAST = () => [
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  '-crf',
  '14',
  '-pix_fmt',
  'yuv420p',
  '-threads',
  String(ffmpegThreads()),
];
const n3 = (v: number) => v.toFixed(3);

/** Cuts a photo to the video's shape around its centre of interest, slightly larger than needed for the zoom. */
export async function framePhoto(
  source: Buffer | string,
  w: number,
  h: number,
  focus: { x: number; y: number },
  fit: Clip['fit'],
): Promise<Buffer> {
  const meta = await sharp(source).metadata();
  const cover = async (tw: number, th: number) => {
    const k = Math.max(tw / meta.width, th / meta.height);
    const [sw, sh] = [
      Math.max(tw, Math.round(meta.width * k)),
      Math.max(th, Math.round(meta.height * k)),
    ];
    const left = Math.round(
      Math.min(sw - tw, Math.max(0, sw * focus.x - tw / 2)),
    );
    const top = Math.round(
      Math.min(sh - th, Math.max(0, sh * focus.y - th / 2)),
    );
    return sharp(source)
      .resize(sw, sh, { fit: 'fill' })
      .extract({ left, top, width: tw, height: th })
      .toBuffer();
  };
  if (fit === 'COVER')
    return sharp(await cover(w, h))
      .jpeg({ quality: 95 })
      .toBuffer();
  const high = Math.min(
    h,
    Math.round((w / (meta.width / meta.height)) * WIDE_ZOOM),
  );
  const back = await sharp(await cover(Math.round(w / 8), Math.round(h / 8)))
    .blur(9)
    .resize(w, h)
    .modulate({ brightness: 0.62 })
    .toBuffer();
  return sharp(back)
    .composite([
      { input: await cover(w, high), left: 0, top: Math.round((h - high) / 2) },
    ])
    .jpeg({ quality: 95 })
    .toBuffer();
}

function mediaOf(job: RenderJob, id: string) {
  const m = job.media.find((x) => x.id === id);
  if (!m) throw new Error('A photo or clip of this edit is missing.');
  return m;
}

const grade = (t: Timeline, brightness: number) =>
  `eq=brightness=${n3(brightness)}:contrast=${n3(t.contrast)}:saturation=${n3(t.saturation)}`;

function photoMove(clip: Clip, t: Timeline): string {
  const p = `(on/${Math.max(1, clip.frames - 1)})`;
  const z = clip.zoom;
  const middleX = '(iw-iw/zoom)/2';
  const middleY = '(ih-ih/zoom)/2';
  const [zoom, x, y] =
    clip.motion === 'ZOOM_IN'
      ? [`1+${z}*${p}`, middleX, middleY]
      : clip.motion === 'ZOOM_OUT'
        ? [`${1 + z}-${z}*${p}`, middleX, middleY]
        : clip.motion === 'PAN_LEFT'
          ? [`${1 + z}`, `(iw-iw/zoom)*(1-${p})`, middleY]
          : clip.motion === 'PAN_RIGHT'
            ? [`${1 + z}`, `(iw-iw/zoom)*${p}`, middleY]
            : [`${1 + z}`, middleX, `(ih-ih/zoom)*(1-${p})`];
  return `zoompan=z='${zoom}':x='${x}':y='${y}':d=${clip.frames}:s=${t.width}x${t.height}:fps=${t.fps}`;
}

async function clipFile(
  job: RenderJob,
  clip: Clip,
  out: string,
): Promise<void> {
  const { timeline: t, signal, workDir } = job;
  const m = mediaOf(job, clip.mediaId);
  if (clip.kind === 'PHOTO') {
    const still = join(workDir, `photo-${clip.startFrame}.jpg`);
    await writeFile(
      still,
      await framePhoto(
        m.path,
        Math.round(t.width * 1.5),
        Math.round(t.height * 1.5),
        clip.focus,
        clip.fit,
      ),
    );
    await runFfmpeg(
      [
        '-i',
        still,
        '-vf',
        `${photoMove(clip, t)},${grade(t, clip.brightness)},format=yuv420p,setsar=1`,
        '-frames:v',
        String(clip.frames),
        ...FAST(),
        out,
      ],
      { signal },
    );
    return;
  }
  const { width: w, height: h } = t;
  const crop = (cw: number, ch: number) =>
    `scale=${cw}:${ch}:force_original_aspect_ratio=increase:flags=bicubic,crop=${cw}:${ch}:'min(iw-ow,max(0,iw*${n3(clip.focus.x)}-ow/2))':'min(ih-oh,max(0,ih*${n3(clip.focus.y)}-oh/2))'`;
  const high = Math.min(
    h,
    Math.round(((w / (m.width / m.height)) * WIDE_ZOOM) / 2) * 2,
  );
  const picture =
    clip.fit === 'COVER'
      ? crop(w, h)
      : `split[a][b];[a]${crop(Math.round(w / 16) * 2, Math.round(h / 16) * 2)},gblur=sigma=9,scale=${w}:${h},eq=brightness=-0.18[bg];[b]${crop(w, high)}[fg];[bg][fg]overlay=0:(H-h)/2`;
  // A clip that ends early holds its last frame, so the cuts stay on the beat.
  const chain = `setpts=(PTS-STARTPTS)/${clip.speed},fps=${t.fps},${picture},${grade(t, clip.brightness)},tpad=stop_mode=clone:stop_duration=30,format=yuv420p,setsar=1`;
  await runFfmpeg(
    [
      '-ss',
      n3(clip.inMs / 1000),
      ...input(m.path, 'mov'),
      '-an',
      '-vf',
      chain,
      '-frames:v',
      String(clip.frames),
      ...FAST(),
      out,
    ],
    { signal },
  );
}

interface Placed extends Layer {
  from: number;
  to: number;
}

/** Where a text layer is at time t: it settles into place during its first half second. */
function position(
  l: Placed,
  fps: number,
  width: number,
): { x: string; y: string } {
  const left = `pow(1-min(1,max(0,(t-${n3(l.from / fps)})/0.5)),3)`;
  if (l.move === 'RISE')
    return { x: String(l.x), y: `${l.y}+${Math.round(width * 0.07)}*${left}` };
  if (l.move === 'SLIDE')
    return { x: `${l.x}-${Math.round(width * 0.22)}*${left}`, y: String(l.y) };
  return { x: String(l.x), y: String(l.y) };
}

export function accentOf(
  job: Pick<RenderJob, 'settings'> & { templateId: string },
): string {
  return (
    job.settings.accentColor ??
    (findTemplate(job.templateId) ?? STUDIO_TEMPLATES[0]).accent
  );
}

export async function renderReel(job: RenderJob): Promise<RenderResult> {
  const { timeline: t, settings, workDir, signal } = job;
  const template = findTemplate(t.templateId) ?? STUDIO_TEMPLATES[0];
  const accent = accentOf({ settings, templateId: t.templateId });
  const report = (p: number) => job.onProgress?.(Math.min(99, Math.round(p)));
  const seconds = (frames: number) => frames / t.fps;

  // 1. Every shot on its own. Short jobs need little memory, whatever the length of the video.
  const files: string[] = [];
  for (const [i, clip] of t.clips.entries()) {
    const file = join(workDir, `clip-${i}.mp4`);
    await clipFile(job, clip, file);
    files.push(file);
    report(((i + 1) / t.clips.length) * 45);
  }
  // 2. The closing card's background: the best picture, soft and dark.
  const hero = mediaOf(job, t.outro.mediaId);
  let heroImage: Buffer;
  if (hero.kind === 'PHOTO') heroImage = await readFile(hero.path);
  else {
    const still = join(workDir, 'hero.jpg');
    const clip = t.clips.find((c) => c.mediaId === hero.id);
    await runFfmpeg(
      [
        '-ss',
        n3((clip?.inMs ?? 0) / 1000),
        ...input(hero.path, 'mov'),
        '-frames:v',
        '1',
        '-q:v',
        '3',
        still,
      ],
      { signal },
    );
    heroImage = await readFile(still);
  }
  const small = await framePhoto(
    heroImage,
    Math.round(t.width / 6),
    Math.round(t.height / 6),
    hero.focus ?? hero.analysis.focus,
    'COVER',
  );
  const outroStill = join(workDir, 'outro.jpg');
  await writeFile(
    outroStill,
    await sharp(small)
      .blur(7)
      .resize(t.width, t.height)
      .composite([
        {
          input: Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${t.width}" height="${t.height}"><rect width="100%" height="100%" fill="#0c0c10" fill-opacity="0.66"/></svg>`,
          ),
        },
      ])
      .jpeg({ quality: 92 })
      .toBuffer(),
  );
  const outroFile = join(workDir, 'outro.mp4');
  await runFfmpeg(
    [
      '-loop',
      '1',
      '-framerate',
      String(t.fps),
      '-i',
      outroStill,
      '-vf',
      'format=yuv420p,setsar=1',
      '-frames:v',
      String(t.outro.frames),
      ...FAST(),
      outroFile,
    ],
    { signal },
  );
  files.push(outroFile);

  // 3. Words and logo, as see-through pictures with a start and an end.
  const placed: Placed[] = [];
  const put = (layers: (Layer | null)[], from: number, to: number) => {
    for (const l of layers)
      if (l && to - from > 8) placed.push({ ...l, from, to });
  };
  put(
    await titleLayers(t, template, accent, job.words, job.brand.salonName),
    4,
    t.titleFrames,
  );
  const cutAt = (i: number) =>
    t.clips[i].startFrame + (i ? t.transitions[i - 1].frames / 2 : 0);
  const label = {
    en: ['Before', 'After'],
    hi: ['पहले', 'बाद में'],
    hinglish: ['Pehle', 'Baad mein'],
  }[settings.language];
  for (const role of ['BEFORE', 'AFTER'] as const) {
    const first = t.clips.findIndex((c) => c.badge === role);
    if (first < 0) continue;
    let end = first;
    while (t.clips[end + 1]?.badge === role) end++;
    const to = end + 1 < t.clips.length ? cutAt(end + 1) : t.outro.startFrame;
    put(
      [
        await badgeLayer(
          t,
          label[role === 'BEFORE' ? 0 : 1],
          accent,
          role === 'AFTER',
        ),
      ],
      cutAt(first) + 4,
      to,
    );
  }
  if (settings.showLogo && job.brand.logo)
    put(
      [await logoLayer(t, job.brand.logo)],
      t.titleFrames,
      t.outro.startFrame,
    );
  put(
    await outroLayers(t, template, accent, {
      brand: job.brand,
      words: job.words,
      ...settings,
    }),
    t.outro.startFrame +
      Math.round(t.transitions[t.transitions.length - 1].frames * 0.6),
    t.totalFrames,
  );

  // 4. Join everything in one pass.
  const args: string[] = [];
  let inputs = 0;
  const open = (...a: string[]) => {
    args.push(...a);
    return inputs++;
  };
  const graph: string[] = [];
  files.forEach((f) => open('-i', f));
  files.forEach((_, i) =>
    graph.push(`[${i}:v]settb=AVTB,setpts=PTS-STARTPTS,fps=${t.fps}[v${i}]`),
  );
  let picture = 'v0';
  const starts = [...t.clips.map((c) => c.startFrame), t.outro.startFrame];
  t.transitions.forEach((x, i) => {
    graph.push(
      `[${picture}][v${i + 1}]xfade=transition=${x.type}:duration=${n3(seconds(x.frames))}:offset=${n3(seconds(starts[i + 1]))}[x${i}]`,
    );
    picture = `x${i}`;
  });
  for (const [i, l] of placed.entries()) {
    const file = join(workDir, `text-${i}.png`);
    await writeFile(file, l.png);
    const long = seconds(l.to - l.from);
    const at = open(
      '-loop',
      '1',
      '-framerate',
      String(t.fps),
      '-t',
      n3(long),
      '-i',
      file,
    );
    const closing =
      l.to >= t.totalFrames
        ? ''
        : `,fade=t=out:st=${n3(long - 0.3)}:d=0.3:alpha=1`;
    graph.push(
      `[${at}:v]format=rgba,fade=t=in:st=0:d=0.35:alpha=1${closing},setpts=PTS+${n3(seconds(l.from))}/TB[t${i}]`,
    );
    const { x, y } = position(l, t.fps, t.width);
    graph.push(
      `[${picture}][t${i}]overlay=x='${x}':y='${y}':eof_action=pass:enable='between(t,${n3(seconds(l.from))},${n3(seconds(l.to))})'[o${i}]`,
    );
    picture = `o${i}`;
  }
  graph.push(`[${picture}]format=yuv420p[video]`);

  const total = seconds(t.totalFrames);
  const sounds: string[] = [];
  if (t.trackId && settings.musicVolume > 0) {
    const file = join(workDir, 'music.wav');
    await writeTrack(file, t.trackId, t.bpm, total + 0.5);
    const at = open('-i', file);
    // Music steps back while the original sound of a clip plays.
    const spoken = t.clips
      .filter((c) => c.audio)
      .map(
        (c) =>
          `between(t,${n3(seconds(c.startFrame))},${n3(seconds(c.startFrame + c.frames))})`,
      );
    const volume = n3(settings.musicVolume / 100);
    graph.push(
      `[${at}:a]volume='${spoken.length ? `${volume}*(1-0.72*min(1,${spoken.join('+')}))` : volume}':eval=frame,afade=t=in:st=0:d=0.15,afade=t=out:st=${n3(total - 1.4)}:d=1.4[music]`,
    );
    sounds.push('[music]');
  }
  for (const [i, c] of t.clips.entries()) {
    if (!c.audio) continue;
    const m = mediaOf(job, c.mediaId);
    const long = Math.min(
      seconds(c.frames),
      Math.max(0, ((m.durationMs ?? 0) - c.inMs) / 1000),
    );
    if (long < 0.3) continue;
    const at = open(
      '-ss',
      n3(c.inMs / 1000),
      '-t',
      n3(long),
      ...input(m.path, 'mov'),
    );
    graph.push(
      `[${at}:a]aresample=44100,asetpts=PTS-STARTPTS,highpass=f=80,afade=t=in:st=0:d=0.15,afade=t=out:st=${n3(long - 0.2)}:d=0.2,adelay=${Math.round(seconds(c.startFrame) * 1000)}:all=1[s${i}]`,
    );
    sounds.push(`[s${i}]`);
  }
  // Instagram expects a sound track, so a silent video still gets one.
  if (!sounds.length) {
    const at = open('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo');
    graph.push(`[${at}:a]anull[audio]`);
  } else
    graph.push(
      `${sounds.join('')}amix=inputs=${sounds.length}:duration=longest:normalize=0,apad,loudnorm=I=-15:TP=-1.5:LRA=11,aresample=44100[audio]`,
    );

  const path = join(workDir, 'reel.mp4');
  await runFfmpeg(
    [
      ...args,
      '-filter_complex',
      graph.join(';'),
      '-filter_complex_threads',
      String(ffmpegThreads()),
      '-map',
      '[video]',
      '-map',
      '[audio]',
      '-t',
      n3(total),
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-maxrate',
      '10M',
      '-bufsize',
      '20M',
      '-profile:v',
      'high',
      '-level',
      '4.1',
      '-pix_fmt',
      'yuv420p',
      '-r',
      String(t.fps),
      '-g',
      '60',
      '-colorspace',
      'bt709',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-color_range',
      'tv',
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
      '-map_metadata',
      '-1',
      '-movflags',
      '+faststart',
      path,
    ],
    {
      signal,
      timeoutMs: 10 * 60_000,
      onTime: (s) => report(48 + (s / total) * 50),
    },
  );

  const coverFile = join(workDir, 'cover.jpg');
  await runFfmpeg(
    [
      '-ss',
      n3(
        seconds(Math.min(t.titleFrames - 12, Math.round(t.titleFrames * 0.6))),
      ),
      '-i',
      path,
      '-frames:v',
      '1',
      '-q:v',
      '2',
      coverFile,
    ],
    { signal },
  );
  return {
    path,
    cover: await readFile(coverFile),
    width: t.width,
    height: t.height,
    durationMs: Math.round(total * 1000),
  };
}

/** A single picture for a promotional post, made with the same designs. */
export async function renderPost(job: RenderJob): Promise<RenderResult> {
  const { timeline: t, settings, workDir } = job;
  const template = findTemplate(t.templateId) ?? STUDIO_TEMPLATES[0];
  const accent = accentOf({ settings, templateId: t.templateId });
  const { width: w, height: h } = t;
  const image = async (m: RenderJob['media'][number]) => {
    if (m.kind === 'PHOTO') return readFile(m.path);
    const still = join(workDir, `still-${m.id}.jpg`);
    await runFfmpeg(
      [
        '-ss',
        n3((t.clips.find((c) => c.mediaId === m.id)?.inMs ?? 0) / 1000),
        ...input(m.path, 'mov'),
        '-frames:v',
        '1',
        '-q:v',
        '2',
        still,
      ],
      { signal: job.signal },
    );
    return readFile(still);
  };
  const fit = (m: TimelineMedia, tw: number): Clip['fit'] =>
    tw / h / (m.width / m.height) < WIDE_BELOW ? 'FIT' : 'COVER';
  const before = job.media.find((m) => m.role === 'BEFORE');
  const after = job.media.find((m) => m.role === 'AFTER');
  const layers: { input: Buffer; left: number; top: number }[] = [];
  let base: Buffer;
  if (before && after) {
    const half = w / 2;
    const parts = await Promise.all(
      [before, after].map(async (m) =>
        framePhoto(
          await image(m),
          half,
          h,
          m.focus ?? m.analysis.focus,
          'COVER',
        ),
      ),
    );
    base = await sharp({
      create: { width: w, height: h, channels: 3, background: '#000' },
    })
      .composite([
        { input: parts[0], left: 0, top: 0 },
        { input: parts[1], left: half, top: 0 },
        {
          input: Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="${h}"><rect width="8" height="${h}" fill="${accent}"/></svg>`,
          ),
          left: half - 4,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
  } else {
    const m = mediaOf(job, t.clips[0].mediaId);
    base = await framePhoto(
      await image(m),
      w,
      h,
      m.focus ?? m.analysis.focus,
      fit(m, w),
    );
  }
  for (const l of await titleLayers(
    t,
    template,
    accent,
    job.words,
    job.brand.salonName,
  ))
    layers.push({ input: l.png, left: l.x, top: l.y });
  if (settings.showLogo && job.brand.logo) {
    const logo = await logoLayer(t, job.brand.logo);
    if (logo)
      layers.push({
        input: logo.png,
        left: w - logo.width - Math.round(w * 0.07),
        top: logo.y,
      });
  }
  const cover = await sharp(base)
    .composite(layers)
    .jpeg({ quality: 93 })
    .toBuffer();
  const path = join(workDir, 'post.jpg');
  await writeFile(path, cover);
  return { path, cover, width: w, height: h, durationMs: null };
}
