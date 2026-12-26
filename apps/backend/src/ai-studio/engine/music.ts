import { writeFile } from 'node:fs/promises';

/**
 * FastQue's own background music. It is composed by this code, note by note, so there is no
 * recording or sample whose licence could be a problem on social media, any length is possible, and
 * every beat is exactly where the editor cuts.
 */
export interface StudioTrack {
  id: string;
  name: string;
  mood: string;
  bpm: number;
  /** Chords as semitones from A3, one per bar. */
  chords: number[][];
  /** Sixteen steps per bar; 0 is silent, up to 1 is loudest. */
  kick: string;
  snare: string;
  hat: string;
  bass: string;
  /** Which chord note is played on each step ('.' none). */
  melody: string;
  lead: 'PLUCK' | 'KEYS' | 'BELL';
  pad: number;
  swing: number;
}
const maj = (r: number) => [r, r + 4, r + 7, r + 12];
const min = (r: number) => [r, r + 3, r + 7, r + 12];
const maj7 = (r: number) => [r, r + 4, r + 7, r + 11];
const min7 = (r: number) => [r, r + 3, r + 7, r + 10];

export const STUDIO_TRACKS: readonly StudioTrack[] = [
  {
    id: 'sunrise',
    name: 'Sunrise',
    mood: 'Happy and bright',
    bpm: 112,
    chords: [maj(3), maj(-2), min(0), maj(-4)],
    kick: '9...5...9...5...',
    snare: '....8.......8..3',
    hat: '3.6.3.6.3.6.3.6.',
    bass: '8..6..8...6.8...',
    melody: '0.2.3.2.1.2.3...',
    lead: 'PLUCK',
    pad: 0.5,
    swing: 0,
  },
  {
    id: 'pulse',
    name: 'Pulse',
    mood: 'High energy',
    bpm: 126,
    chords: [min(0), min(0), maj(-4), maj(-2)],
    kick: '9...9...9...9...',
    snare: '....8.......8...',
    hat: '..7...7...7...74',
    bass: '..8...8...8...8.',
    melody: '3..3..2...3..1..',
    lead: 'PLUCK',
    pad: 0.45,
    swing: 0,
  },
  {
    id: 'velvet',
    name: 'Velvet',
    mood: 'Soft and luxurious',
    bpm: 84,
    chords: [maj7(-4), min7(0), maj7(3), min7(-5)],
    kick: '7.....4.6.......',
    snare: '....4.......4...',
    hat: '2.2.2.2.2.2.2.23',
    bass: '7.......5..4....',
    melody: '3...2.1...2.....',
    lead: 'KEYS',
    pad: 0.8,
    swing: 0.12,
  },
  {
    id: 'skyline',
    name: 'Skyline',
    mood: 'Cinematic',
    bpm: 92,
    chords: [min(0), maj(-4), maj(3), maj(-2)],
    kick: '9.........6.....',
    snare: '........8.......',
    hat: '......2.......3.',
    bass: '9.......6.......',
    melody: '0..1..2..3..2.1.',
    lead: 'BELL',
    pad: 1,
    swing: 0,
  },
  {
    id: 'spark',
    name: 'Spark',
    mood: 'Festive',
    bpm: 104,
    chords: [min(0), min(0), min(5), maj(-2)],
    kick: '9..6..8...7.6...',
    snare: '...5..6...5...74',
    hat: '6.36.36.6.36.36.',
    bass: '8..5..8...8.5...',
    melody: '3.32.21.0.12.3..',
    lead: 'PLUCK',
    pad: 0.4,
    swing: 0.06,
  },
  {
    id: 'clean',
    name: 'Clean',
    mood: 'Calm and simple',
    bpm: 100,
    chords: [maj(3), min(0), maj(-4), maj(-2)],
    kick: '6.......5.......',
    snare: '............2...',
    hat: '....2.......2...',
    bass: '6.......5.......',
    melody: '0...2...3...2...',
    lead: 'KEYS',
    pad: 0.7,
    swing: 0,
  },
];
export const findTrack = (id: string | null | undefined) =>
  STUDIO_TRACKS.find((t) => t.id === id);

const RATE = 44_100;
const hz = (semitone: number) => 220 * 2 ** (semitone / 12);
const level = (pattern: string, step: number) => {
  const c = pattern[step % 16];
  return c === '.' ? 0 : Number(c) / 9;
};

/** Composes `seconds` of a track at `bpm` and returns a 16-bit stereo WAV. */
export async function composeTrack(
  track: StudioTrack,
  bpm: number,
  seconds: number,
): Promise<Buffer> {
  const total = Math.ceil(seconds * RATE);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const soft = new Float32Array(total); // Pads and bass dip on each kick, which gives the pulse.
  const step = (60 / bpm / 4) * RATE;
  const bars = Math.ceil(total / (step * 16));
  const noise = new Float32Array(RATE);
  let n = 12345;
  for (let i = 0; i < RATE; i++) {
    n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff;
    noise[i] = n / 0x3fffffff - 1;
  }
  const kicks: number[] = [];

  const tone = (
    at: number,
    freq: number,
    length: number,
    gain: number,
    pan: number,
    voice: StudioTrack['lead'],
  ) => {
    const count = Math.min(Math.floor(length * RATE), total - at);
    const w = (2 * Math.PI * freq) / RATE;
    const [a2, a3, decay] =
      voice === 'PLUCK'
        ? [0.45, 0.25, 7]
        : voice === 'KEYS'
          ? [0.22, 0.06, 3.2]
          : [0.0, 0.5, 2.6];
    const third = voice === 'BELL' ? 2.76 : 3;
    for (let i = 0; i < count; i++) {
      const t = i / RATE;
      const env =
        Math.min(1, i / 120) *
        Math.exp(-decay * t) *
        Math.min(1, (count - i) / 400);
      const v =
        (Math.sin(w * i) +
          a2 * Math.sin(2 * w * i) * Math.exp(-6 * t) +
          a3 * Math.sin(third * w * i) * Math.exp(-9 * t)) *
        env *
        gain;
      left[at + i] += v * (1 - pan);
      right[at + i] += v * (1 + pan);
    }
  };

  for (let bar = 0; bar < bars; bar++) {
    const chord = track.chords[bar % track.chords.length];
    const from = Math.round(bar * 16 * step);
    // The arrangement grows: first bar without snare and hats, a small fill every fourth bar.
    const opening = bar === 0;
    const fill = bar % 4 === 3;

    const padLength = Math.min(Math.ceil(16 * step), total - from);
    for (const [k, note] of chord.entries()) {
      for (const detune of [-0.06, 0.06]) {
        const w = hz(note + detune) / RATE;
        let low = 0;
        for (let i = 0; i < padLength; i++) {
          const phase = (w * i + k * 0.21) % 1;
          low += (phase * 2 - 1 - low) * 0.045; // A soft low-pass takes the edge off the saw wave.
          soft[from + i] +=
            low *
            0.05 *
            track.pad *
            Math.min(1, i / 3500) *
            Math.min(1, (padLength - i) / 2500);
        }
      }
    }

    for (let s = 0; s < 16; s++) {
      const at = Math.round(from + (s + (s % 2 ? track.swing : 0)) * step);
      if (at >= total) break;
      const k = level(track.kick, s);
      if (k) {
        kicks.push(at);
        let phase = 0;
        for (let i = 0; i < Math.min(RATE * 0.32, total - at); i++) {
          const t = i / RATE;
          phase += (2 * Math.PI * (46 + 110 * Math.exp(-32 * t))) / RATE;
          const v = Math.sin(phase) * Math.exp(-9 * t) * k * 0.62;
          left[at + i] += v;
          right[at + i] += v;
        }
      }
      const sn = opening
        ? 0
        : level(track.snare, s) || (fill && s >= 13 ? 0.35 : 0);
      if (sn)
        for (let i = 0; i < Math.min(RATE * 0.2, total - at); i++) {
          const t = i / RATE;
          const v =
            (noise[(i * 1 + s * 911) % RATE] * 0.5 * Math.exp(-20 * t) +
              Math.sin(2 * Math.PI * 190 * t) * 0.35 * Math.exp(-28 * t)) *
            sn *
            0.36;
          left[at + i] += v * 0.95;
          right[at + i] += v * 1.05;
        }
      const h = opening ? 0 : level(track.hat, s);
      if (h) {
        let prev = 0;
        for (let i = 0; i < Math.min(RATE * 0.06, total - at); i++) {
          const x = noise[(i + s * 577) % RATE];
          const v = (x - prev) * Math.exp((-75 * i) / RATE) * h * 0.1;
          prev = x;
          left[at + i] += v * 1.25;
          right[at + i] += v * 0.75;
        }
      }
      const b = level(track.bass, s);
      if (b) {
        const w = (2 * Math.PI * hz(chord[0] - 24)) / RATE;
        const length = Math.min(Math.floor(step * 2.2), total - at);
        for (let i = 0; i < length; i++)
          soft[at + i] +=
            (Math.sin(w * i) +
              0.35 * Math.sin(2 * w * i) +
              0.12 * Math.sin(3 * w * i)) *
            Math.min(1, i / 200) *
            Math.min(1, (length - i) / 900) *
            b *
            0.26;
      }
      const m = track.melody[s];
      if (m !== '.' && !(opening && s < 8)) {
        const note = chord[Number(m)] + 12;
        const pan = s % 4 < 2 ? -0.3 : 0.3;
        tone(at, hz(note), 0.9, 0.15, pan, track.lead);
        // One quiet echo on the other side.
        const echo = at + Math.round(step * 3);
        if (echo < total) tone(echo, hz(note), 0.6, 0.045, -pan, track.lead);
      }
    }
    // Hands the server back to other requests between bars.
    await new Promise((r) => setImmediate(r));
  }

  const dip = Math.round(RATE * 0.2);
  let next = 0;
  let since = dip;
  const out = Buffer.alloc(44 + total * 4);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + total * 4, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(2, 22);
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 4, 28);
  out.writeUInt16LE(4, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(total * 4, 40);
  for (let i = 0; i < total; i++) {
    if (kicks[next] === i) {
      since = 0;
      next++;
      while (kicks[next] === i) next++;
    }
    const duck = since < dip ? 0.45 + 0.55 * (since / dip) : 1;
    since++;
    const s = soft[i] * duck;
    out.writeInt16LE(
      Math.round(Math.tanh((left[i] + s) * 1.15) * 30_000),
      44 + i * 4,
    );
    out.writeInt16LE(
      Math.round(Math.tanh((right[i] + s) * 1.15) * 30_000),
      46 + i * 4,
    );
    if (i % 200_000 === 199_999) await new Promise((r) => setImmediate(r));
  }
  return out;
}

export async function writeTrack(
  path: string,
  id: string,
  bpm: number,
  seconds: number,
): Promise<void> {
  const track = findTrack(id) ?? STUDIO_TRACKS[0];
  await writeFile(path, await composeTrack(track, bpm, seconds));
}
