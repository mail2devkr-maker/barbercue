import type { MktScene } from '@barbercue/shared';

/** Small sound effects and WAV helpers, made by calculation: no recordings, so no licences. */
export const RATE = 44_100;
export type Sound = Exclude<MktScene['sound'], 'NONE'>;

export function effect(kind: Sound): Float32Array {
  const secs: Record<Sound, number> = {
    POP: 0.16,
    WHOOSH: 0.45,
    DING: 1.1,
    TICK: 2.1,
    SNIP: 0.7,
    RING: 1.6,
  };
  const n = Math.round(secs[kind] * RATE);
  const out = new Float32Array(n);
  let seed = 7;
  const noise = () =>
    (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x3fffffff -
    1;
  let low = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const w = 2 * Math.PI;
    if (kind === 'POP')
      out[i] = Math.sin(w * (320 + 900 * t) * t) * Math.exp(-28 * t) * 0.7;
    else if (kind === 'WHOOSH') {
      const k = 0.02 + 0.22 * Math.sin((Math.PI * t) / 0.45);
      low += (noise() - low) * k;
      out[i] = low * Math.sin((Math.PI * t) / 0.45) * 0.8;
    } else if (kind === 'DING')
      out[i] =
        (Math.sin(w * 1318 * t) +
          0.5 * Math.sin(w * 2637 * t) +
          0.24 * Math.sin(w * 3951 * t)) *
        Math.exp(-4.4 * t) *
        0.34;
    else if (kind === 'TICK') {
      const k = t % 0.5;
      out[i] =
        noise() * Math.exp(-240 * k) * 0.5 +
        Math.sin(w * (t % 1 < 0.5 ? 1900 : 1500) * k) *
          Math.exp(-120 * k) *
          0.4;
    } else if (kind === 'SNIP') {
      const k = t % 0.33;
      low += (noise() - low) * 0.75;
      out[i] =
        (noise() - low) *
        (Math.exp(-70 * k) + 0.6 * Math.exp(-90 * Math.abs(k - 0.07))) *
        0.4;
    } else {
      const on = t % 0.8 < 0.55 ? 1 : 0;
      out[i] =
        (Math.sin(w * 880 * t) + Math.sin(w * 1108 * t)) *
        on *
        (0.6 + 0.4 * Math.sin(w * 18 * t)) *
        0.16;
    }
  }
  return out;
}

export function wav(samples: Float32Array, rate = RATE): Buffer {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + samples.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++)
    b.writeInt16LE(
      Math.round(Math.max(-1, Math.min(1, samples[i])) * 32_000),
      44 + i * 2,
    );
  return b;
}

/** Reads a mono 16-bit or float WAV, the two kinds a speech engine returns. */
export function readWav(b: Buffer): { samples: Float32Array; rate: number } {
  if (b.toString('latin1', 0, 4) !== 'RIFF')
    throw new Error('This is not a WAV file.');
  let at = 12;
  let rate = RATE;
  let bits = 16;
  let kind = 1;
  let channels = 1;
  while (at + 8 <= b.length) {
    const id = b.toString('latin1', at, at + 4);
    const size = b.readUInt32LE(at + 4);
    if (id === 'fmt ') {
      kind = b.readUInt16LE(at + 8);
      channels = b.readUInt16LE(at + 10);
      rate = b.readUInt32LE(at + 12);
      bits = b.readUInt16LE(at + 22);
    } else if (id === 'data') {
      const step = (bits / 8) * channels;
      const n = Math.floor(Math.min(size, b.length - at - 8) / step);
      const samples = new Float32Array(n);
      for (let i = 0; i < n; i++)
        samples[i] =
          kind === 3
            ? b.readFloatLE(at + 8 + i * step)
            : b.readInt16LE(at + 8 + i * step) / 32768;
      return { samples, rate };
    }
    at += 8 + size + (size % 2);
  }
  throw new Error('This WAV file has no sound in it.');
}
export function resample(
  x: Float32Array,
  from: number,
  to = RATE,
): Float32Array {
  if (from === to) return x;
  const n = Math.floor((x.length * to) / from);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = (i * from) / to;
    const k = Math.floor(p);
    out[i] = x[k] + ((x[k + 1] ?? x[k]) - x[k]) * (p - k);
  }
  return out;
}
/** Cuts the silence a voice leaves before and after a line, and brings every speaker to one loudness. */
export function tidy(x: Float32Array, rate: number): Float32Array {
  const quiet = 0.012;
  let a = 0;
  let b = x.length - 1;
  while (a < b && Math.abs(x[a]) < quiet) a++;
  while (b > a && Math.abs(x[b]) < quiet) b--;
  a = Math.max(0, a - Math.round(rate * 0.03));
  b = Math.min(x.length, b + Math.round(rate * 0.09));
  const y = x.slice(a, b);
  let sum = 0;
  let n = 0;
  let peak = 0;
  for (const v of y) {
    if (Math.abs(v) > quiet) {
      sum += v * v;
      n++;
    }
    peak = Math.max(peak, Math.abs(v));
  }
  const gain = Math.min(
    0.13 / (Math.sqrt(sum / Math.max(1, n)) || 1),
    0.97 / (peak || 1),
  );
  const edge = Math.min(Math.round(rate * 0.008), y.length >> 1);
  for (let i = 0; i < y.length; i++)
    y[i] *= gain * Math.min(1, i / edge, (y.length - 1 - i) / edge);
  return y;
}
/** How far a mouth is open at each video frame: the loudness of the voice, smoothed. */
export function mouths(x: Float32Array, rate: number, fps: number): number[] {
  const step = rate / fps;
  const out: number[] = [];
  let last = 0;
  for (let f = 0; f * step < x.length; f++) {
    let sum = 0;
    const end = Math.min(x.length, Math.floor((f + 1) * step));
    const from = Math.floor(f * step);
    for (let i = from; i < end; i++) sum += x[i] * x[i];
    const v = Math.min(1, Math.sqrt(sum / Math.max(1, end - from)) / 0.2);
    last = v > last ? last + (v - last) * 0.8 : last + (v - last) * 0.5;
    out.push(last);
  }
  return out;
}
