import {
  AI_STUDIO_FORMAT_SIZE,
  type AiStudioSettings,
} from '@barbercue/shared';
import {
  findTemplate,
  STUDIO_TEMPLATES,
  STYLE_RULES,
  type Motion,
} from './templates';
import { findTrack, STUDIO_TRACKS } from './music';

export const FPS = 30;

/** What the media check measured. Stored with the media, so a later edit does not measure again. */
export interface MediaAnalysis {
  /** Edge sharpness; under BLURRY_BELOW reads as out of focus. */
  sharpness: number;
  /** Average brightness, 0 to 255. */
  luma: number;
  /** 64-bit picture fingerprint in hex, to find near-identical photos. */
  hash: string;
  /** Centre of interest, 0 to 1. A place in the picture only; nobody is recognised. */
  focus: { x: number; y: number };
  /** Video: scene changes, and one score per half second. */
  cutsMs?: number[];
  samples?: { ms: number; sharpness: number; luma: number; motion: number }[];
  sourceFps?: number;
}
export interface TimelineMedia {
  id: string;
  kind: 'PHOTO' | 'VIDEO';
  role: 'NONE' | 'BEFORE' | 'AFTER';
  pinned: boolean;
  focus: { x: number; y: number } | null;
  width: number;
  height: number;
  durationMs: number | null;
  hasAudio: boolean;
  analysis: MediaAnalysis;
}

export const BLURRY_BELOW = 45;
export const DARK_BELOW = 38;
const DUPLICATE_BITS = 6;
/** Filling the screen would cut away more than this share of a wide picture: show it over a soft background. */
export const WIDE_BELOW = 0.4;

export interface Clip {
  mediaId: string;
  kind: 'PHOTO' | 'VIDEO';
  /** Frames on the finished video, including the overlap with its neighbours. */
  frames: number;
  startFrame: number;
  inMs: number;
  speed: number;
  focus: { x: number; y: number };
  /** COVER fills the screen; FIT shows a wide picture whole over a soft background. */
  fit: 'COVER' | 'FIT';
  motion: Motion;
  zoom: number;
  brightness: number;
  badge: 'BEFORE' | 'AFTER' | null;
  audio: boolean;
}
export interface Timeline {
  version: 1;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  templateId: string;
  trackId: string | null;
  bpm: number;
  clips: Clip[];
  /** transitions[i] joins clips[i] and clips[i + 1]; the last one leads into the closing card. */
  transitions: { type: string; frames: number }[];
  titleFrames: number;
  /** The closing card, always last. */
  outro: { startFrame: number; frames: number; mediaId: string };
  contrast: number;
  saturation: number;
  /** Told to the owner next to the finished video. */
  notes: ('SKIPPED_BLURRY' | 'SKIPPED_DUPLICATE' | 'SHORTENED')[];
}

export function hashDistance(a: string, b: string): number {
  let bits = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      bits += x & 1;
      x >>= 1;
    }
  }
  return bits;
}

/** Leaves out blurry and repeated media, unless the owner pinned it or too little would be left. */
export function chooseMedia(all: TimelineMedia[]): {
  used: TimelineMedia[];
  notes: Timeline['notes'];
} {
  const notes = new Set<Timeline['notes'][number]>();
  const kept: TimelineMedia[] = [];
  const dropped: TimelineMedia[] = [];
  for (const m of all) {
    // A before photo is often plain, and it is needed, so media with a role always stays.
    const protectedOne = m.pinned || m.role !== 'NONE';
    const twin = kept.find(
      (k) =>
        k.kind === m.kind &&
        hashDistance(k.analysis.hash, m.analysis.hash) <= DUPLICATE_BITS,
    );
    if (!protectedOne && m.analysis.sharpness < BLURRY_BELOW) {
      notes.add('SKIPPED_BLURRY');
      dropped.push(m);
      continue;
    }
    if (!protectedOne && twin) {
      notes.add('SKIPPED_DUPLICATE');
      dropped.push(m);
      continue;
    }
    kept.push(m);
  }
  if (kept.length >= Math.min(2, all.length))
    return { used: kept, notes: [...notes] };
  return { used: all, notes: [] };
}

/** The best stretches of a clip: sharp, well lit, steady, inside one scene, not overlapping. */
export function bestWindows(
  m: TimelineMedia,
  needMs: number,
  count: number,
): number[] {
  const length = m.durationMs ?? 0;
  const samples = m.analysis.samples ?? [];
  if (length <= needMs || samples.length < 2) return [0];
  const top = Math.max(1, ...samples.map((s) => s.sharpness));
  const last = length - needMs;
  const options: { at: number; score: number }[] = [];
  for (let at = 0; at <= last; at += 250) {
    const inside = samples.filter((s) => s.ms >= at && s.ms <= at + needMs);
    if (!inside.length) continue;
    const mean = (f: (s: (typeof inside)[number]) => number) =>
      inside.reduce((n, s) => n + f(s), 0) / inside.length;
    const sharp = mean((s) => s.sharpness) / top;
    const light = 1 - Math.min(1, Math.abs(mean((s) => s.luma) - 125) / 125);
    const motion = mean((s) => s.motion);
    // Some movement is good; a swinging camera is not, and a frozen picture is dull.
    const steady = motion > 28 ? 0.2 : motion < 0.6 ? 0.55 : 1;
    const cut = (m.analysis.cutsMs ?? []).some(
      (c) => c > at + 120 && c < at + needMs - 120,
    );
    options.push({
      at,
      score: sharp * 0.5 + light * 0.2 + steady * 0.3 - (cut ? 0.5 : 0),
    });
  }
  options.sort((a, b) => b.score - a.score || a.at - b.at);
  const picked: number[] = [];
  for (const o of options) {
    if (picked.length === count) break;
    if (picked.every((p) => Math.abs(p - o.at) >= needMs)) picked.push(o.at);
  }
  return (picked.length ? picked : [0]).sort((a, b) => a - b);
}

/** Small repeatable random numbers: the same project and variation always gives the same edit. */
export function seeded(seed: number): () => number {
  let s = (seed * 2654435761 + 1013904223) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickTemplate(
  settings: AiStudioSettings,
  media: TimelineMedia[],
  disabled: readonly string[] = [],
) {
  const allowed = STUDIO_TEMPLATES.filter((t) => !disabled.includes(t.id));
  const pool = allowed.length ? allowed : STUDIO_TEMPLATES;
  const wanted = findTemplate(settings.templateId);
  if (wanted && pool.includes(wanted)) return wanted;
  const pair =
    media.some((m) => m.role === 'BEFORE') &&
    media.some((m) => m.role === 'AFTER');
  const id = pair ? 'makeover' : STYLE_RULES[settings.style].defaultTemplate;
  return pool.find((t) => t.id === id) ?? pool[0];
}

export function buildTimeline(
  settings: AiStudioSettings,
  all: TimelineMedia[],
  disabled: readonly string[] = [],
): Timeline {
  if (!all.length) throw new Error('A video needs at least one photo or clip.');
  const template = pickTemplate(settings, all, disabled);
  const style = STYLE_RULES[settings.style];
  const random = seeded(settings.variation + 1);
  const { used, notes } = chooseMedia(all);

  const ordered = [
    ...used.filter((m) => m.role === 'BEFORE'),
    ...used.filter((m) => m.role === 'NONE'),
    ...used.filter((m) => m.role === 'AFTER'),
  ];
  const hasPair =
    ordered.some((m) => m.role === 'BEFORE') &&
    ordered.some((m) => m.role === 'AFTER');
  const sequence = hasPair ? ordered : used;

  // Music sets the grid: every cut lands on a beat. Another version may take another track.
  let track = settings.musicId === 'NONE' ? null : findTrack(settings.musicId);
  if (!track && settings.musicId !== 'NONE') {
    track = findTrack(style.trackId ?? template.trackId) ?? STUDIO_TRACKS[0];
    if (settings.variation % 3 === 2)
      track =
        STUDIO_TRACKS[
          (STUDIO_TRACKS.indexOf(track) + settings.variation) %
            STUDIO_TRACKS.length
        ];
  }
  const baseBpm = track?.bpm ?? 100;
  const outroBeats = 5;

  // How often one item may be shown: a long clip has several good moments, a photo at most two.
  const shotMs = style.beats * (60_000 / baseBpm);
  const uses = sequence.map((m) =>
    m.kind === 'PHOTO'
      ? 2
      : Math.max(
          1,
          Math.min(6, Math.floor((m.durationMs ?? 0) / (shotMs * 1.1))),
        ),
  );
  const natural = sequence.reduce(
    (n, m) =>
      n + (m.kind === 'VIDEO' ? Math.min(2, uses[sequence.indexOf(m)]) : 1),
    0,
  );
  const wantedMs = settings.durationSec
    ? settings.durationSec * 1000
    : Math.min(
        30_000,
        Math.max(8_000, natural * shotMs + outroBeats * (60_000 / baseBpm)),
      );
  // Bend the tempo a hair so that a whole number of beats is exactly the asked length.
  let beats = Math.max(
    outroBeats + 2,
    Math.round((wantedMs / 60_000) * baseBpm),
  );
  const bpm = (beats * 60_000) / wantedMs;
  const beatMs = 60_000 / bpm;
  let content = beats - outroBeats;

  const maxShots = uses.reduce((a, b) => a + b, 0);
  let shots = Math.min(
    maxShots,
    Math.max(1, Math.round(content / style.beats)),
  );
  // Every chosen item should appear when there is time for at least one beat each.
  shots = Math.max(shots, Math.min(sequence.length, content));
  const longest = Math.max(style.beats, Math.ceil(4500 / beatMs));
  if (content / shots > longest) {
    content = shots * longest;
    beats = content + outroBeats;
    if (settings.durationSec) notes.push('SHORTENED');
  }

  // Which item fills each shot. Before and after stay in their own halves.
  const plan: number[] = [];
  const left = [...uses];
  const deal = (group: number[], places: number) => {
    const counts = group.map(() => 0);
    for (let n = 0; n < places;) {
      let moved = false;
      for (let g = 0; g < group.length && n < places; g++) {
        if (left[group[g]] <= 0) continue;
        left[group[g]]--;
        counts[g]++;
        n++;
        moved = true;
      }
      if (!moved) break;
    }
    if (hasPair)
      group.forEach((g, i) => plan.push(...Array<number>(counts[i]).fill(g)));
    else
      for (let round = 0; round < Math.max(0, ...counts); round++)
        group.forEach((g, i) => {
          if (counts[i] > round) plan.push(g);
        });
  };
  const index = sequence.map((_, i) => i);
  if (hasPair) {
    const first = index.filter((i) => sequence[i].role !== 'AFTER');
    const after = index.filter((i) => sequence[i].role === 'AFTER');
    const firstShots = Math.min(
      first.reduce((n, i) => n + uses[i], 0),
      Math.max(first.length, Math.floor(shots * 0.4)),
    );
    deal(first, Math.min(firstShots, Math.max(1, shots - after.length)));
    deal(after, shots - plan.length);
  } else deal(index, shots);
  shots = plan.length;

  // Spread the beats: spare ones go to the opening shot, then to the reveal, then to the rest.
  const lengths = Array<number>(shots).fill(Math.floor(content / shots));
  let spare = content - lengths.reduce((a, b) => a + b, 0);
  const reveal = hasPair
    ? plan.findIndex((i) => sequence[i].role === 'AFTER')
    : -1;
  for (const i of [0, reveal, ...Array.from({ length: shots }, (_, k) => k)])
    if (i >= 0 && spare > 0) {
      lengths[i]++;
      spare--;
    }

  const frameAt = (beat: number) => Math.round((beat * beatMs * FPS) / 1000);
  const cuts = [0];
  let beat = 0;
  for (const n of lengths) cuts.push(frameAt((beat += n)));
  const totalFrames = frameAt(beats);

  const pool = settings.templateId
    ? template.transitions
    : (style.transitions ?? template.transitions);
  const offset = Math.floor(random() * pool.length);
  const transitions = lengths.map((_, i) => {
    const isReveal = i + 1 === reveal;
    const shortest = Math.min(
      cuts[i + 1] - cuts[i],
      (cuts[i + 2] ?? totalFrames) - cuts[i + 1],
    );
    const want = Math.round(
      ((isReveal ? 900 : style.transitionMs) * FPS) / 1000,
    );
    const frames = Math.max(2, Math.min(want, Math.floor(shortest * 0.7)));
    return {
      type:
        i === lengths.length - 1
          ? 'fade'
          : isReveal
            ? 'wiperight'
            : pool[(i + offset) % pool.length],
      frames: frames - (frames % 2),
    };
  });

  const { width, height } = scaleSize(settings);
  const windows = sequence.map((m, i) => {
    const count = plan.filter((p) => p === i).length;
    const longestShot = Math.max(
      ...plan.map((p, k) => (p === i ? lengths[k] * beatMs + 900 : 0)),
      0,
    );
    return m.kind === 'VIDEO' && count
      ? bestWindows(m, longestShot, count)
      : [0];
  });
  const seen = sequence.map(() => 0);
  const clips = plan.map((which, i): Clip => {
    const m = sequence[which];
    const turn = seen[which]++;
    const before = i === 0 ? 0 : transitions[i - 1].frames / 2;
    const after = transitions[i].frames / 2;
    const frames = cuts[i + 1] - cuts[i] + before + after;
    const motion =
      template.motions[(i + settings.variation) % template.motions.length];
    // Slow motion only from a high-speed source, where it stays smooth.
    const slow =
      m.kind === 'VIDEO' &&
      style.slowMotion &&
      (m.analysis.sourceFps ?? 0) >= 50;
    const shown = width / height / (m.width / m.height);
    return {
      mediaId: m.id,
      kind: m.kind,
      frames,
      startFrame: cuts[i] - before,
      inMs: windows[which][turn % windows[which].length],
      speed: slow ? 0.5 : 1,
      focus: m.focus ?? m.analysis.focus,
      fit: shown < WIDE_BELOW ? 'FIT' : 'COVER',
      motion: turn % 2 && motion === 'ZOOM_IN' ? 'ZOOM_OUT' : motion,
      zoom: style.zoom,
      // Lifts dark footage a little; never more, so the real colour and skin tone stay.
      brightness: Math.max(
        -0.03,
        Math.min(0.07, ((112 - m.analysis.luma) / 255) * 0.35),
      ),
      badge: hasPair && m.role !== 'NONE' ? m.role : null,
      audio: settings.keepAudio && m.kind === 'VIDEO' && m.hasAudio && !slow,
    };
  });

  const outroStart =
    cuts[lengths.length] - transitions[lengths.length - 1].frames / 2;
  const hero =
    [...sequence].reverse().find((m) => m.role === 'AFTER') ??
    [...sequence].sort(
      (a, b) => b.analysis.sharpness - a.analysis.sharpness,
    )[0];
  return {
    version: 1,
    width,
    height,
    fps: FPS,
    totalFrames,
    templateId: template.id,
    trackId: track?.id ?? null,
    bpm,
    clips,
    transitions,
    titleFrames:
      Math.min(
        (reveal > 0 ? cuts[reveal] : cuts[lengths.length]) - 8,
        Math.max(FPS * 2, Math.min(FPS * 3.2, frameAt(4))),
      ) | 0,
    outro: {
      startFrame: outroStart,
      frames: totalFrames - outroStart,
      mediaId: hero.id,
    },
    contrast: style.contrast,
    saturation: style.saturation,
    notes,
  };
}

export function scaleSize(
  settings: Pick<AiStudioSettings, 'format' | 'quality'>,
) {
  const full = AI_STUDIO_FORMAT_SIZE[settings.format];
  const k = settings.quality === '720p' ? 2 / 3 : 1;
  const even = (n: number) => Math.round((n * k) / 2) * 2;
  return { width: even(full.width), height: even(full.height) };
}
