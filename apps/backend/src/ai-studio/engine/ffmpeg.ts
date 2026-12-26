import { spawn } from 'node:child_process';
import { constants, setPriority } from 'node:os';

/** The server's own FFmpeg: FFMPEG_PATH, or "ffmpeg" on the PATH (see docs/ai-studio/DEPLOY.md). */
export const ffmpegPath = () => process.env.FFMPEG_PATH?.trim() || 'ffmpeg';
/** Rendering shares the machine with the live queue, so it may use only this many processor threads. */
export const ffmpegThreads = () => {
  const n = Number(process.env.AI_STUDIO_THREADS);
  return Number.isInteger(n) && n > 0 && n <= 64 ? n : 2;
};

export class FfmpegError extends Error {}
export class RenderCancelled extends Error {}

export interface RunOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Called with the seconds of output written so far. */
  onTime?: (seconds: number) => void;
  onData?: (chunk: Buffer) => void;
}

/** Runs FFmpeg without a shell, at low priority. Resolves with its log text. */
export function runFfmpeg(
  args: string[],
  options: RunOptions = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) return reject(new RenderCancelled());
    const child = spawn(
      ffmpegPath(),
      ['-hide_banner', '-nostdin', '-y', ...args],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
    );
    if (child.pid)
      try {
        setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL);
      } catch {
        /* Not allowed here: normal priority then. */
      }
    let log = '';
    let reason: Error | null = null;
    const stop = (why: Error) => {
      reason ??= why;
      child.kill('SIGKILL');
    };
    const onAbort = () => stop(new RenderCancelled());
    options.signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(
      () => stop(new FfmpegError('Video processing took too long.')),
      options.timeoutMs ?? 5 * 60_000,
    );
    child.stdout.on('data', (d: Buffer) => options.onData?.(d));
    child.stderr.on('data', (d: Buffer) => {
      const text = d.toString();
      log = (log + text).slice(-20_000);
      const at = /time=(\d+):(\d+):([\d.]+)/.exec(text);
      if (at)
        options.onTime?.(
          Number(at[1]) * 3600 + Number(at[2]) * 60 + Number(at[3]),
        );
    });
    child.on('error', (e) => {
      reason ??= new FfmpegError(`FFmpeg could not start: ${e.message}`);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      if (reason) reject(reason);
      else if (code !== 0)
        reject(new FfmpegError(`FFmpeg failed (${code}): ${log.slice(-1200)}`));
      else resolve(log);
    });
  });
}

let checked: { path: string; at: number; result: Promise<string[]> } | null =
  null;
/** What this server's FFmpeg lacks. Empty means it can render. Asked again after a minute. */
export function ffmpegProblems(): Promise<string[]> {
  const path = ffmpegPath();
  if (checked && checked.path === path && Date.now() - checked.at < 60_000)
    return checked.result;
  const result = (async () => {
    let text = '';
    const onData = (d: Buffer) => {
      text += d.toString();
    };
    try {
      await runFfmpeg(['-filters'], { onData, timeoutMs: 15_000 });
      await runFfmpeg(['-encoders'], { onData, timeoutMs: 15_000 });
    } catch {
      return [
        'FFmpeg is not installed on the server (set FFMPEG_PATH or install the ffmpeg package).',
      ];
    }
    return ['xfade', 'zoompan', 'overlay', 'loudnorm', 'libx264']
      .filter((f) => !text.includes(` ${f} `))
      .map((f) => `FFmpeg on the server has no ${f}.`);
  })();
  checked = { path, at: Date.now(), result };
  return result;
}

export interface Probe {
  width: number;
  height: number;
  durationMs: number;
  fps: number;
  hasAudio: boolean;
  hdr: boolean;
}

/** Reads a file's details from FFmpeg's own log, so FFprobe is not needed as well. */
export async function probe(path: string, format: string): Promise<Probe> {
  let log = '';
  try {
    log = await runFfmpeg(
      [...input(path, format), '-t', '0.01', '-f', 'null', '-'],
      { timeoutMs: 30_000 },
    );
  } catch (e) {
    throw e instanceof RenderCancelled
      ? e
      : new FfmpegError('This video cannot be opened.');
  }
  const video = /Stream #0:\d+.*Video: (.*)/.exec(log)?.[1] ?? '';
  const size = /(\d{2,5})x(\d{2,5})/.exec(video);
  const time = /Duration: (\d+):(\d+):([\d.]+)/.exec(log);
  if (!size) throw new FfmpegError('This file has no video in it.');
  return {
    width: Number(size[1]),
    height: Number(size[2]),
    durationMs: time
      ? Math.round(
          (Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3])) *
            1000,
        )
      : 0,
    fps: Number(/([\d.]+) fps/.exec(video)?.[1] ?? 30),
    hasAudio: /Stream #0:\d+.*Audio: /.test(log),
    hdr: /arib-std-b67|smpte2084/.test(video),
  };
}

/** Uploaded files are read as exactly the format we recognised, and can never point at another file or address. */
export const input = (path: string, format: string) => [
  '-protocol_whitelist',
  'file',
  '-f',
  format,
  '-i',
  path,
];
