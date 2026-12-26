import { createHmac, timingSafeEqual } from 'node:crypto';

const HOUR = 3_600_000;
const PREFIX = 'ai-studio/';

/** The signing key is derived from the server's own secret, so no new setting is needed. */
function sign(body: string): Buffer {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) throw new Error('JWT_ACCESS_SECRET is not set.');
  return createHmac(
    'sha256',
    createHmac('sha256', secret).update('ai-studio-files').digest(),
  )
    .update(body)
    .digest();
}

/**
 * A link to one private studio file that stops working after one to two hours. Video players and
 * image views cannot send a sign-in header, so the link itself carries the permission. The end time
 * is rounded, so asking again within the hour gives the same link and the phone's cache is used.
 */
export function fileToken(
  key: string,
  downloadName?: string,
  now = Date.now(),
): string {
  const body = Buffer.from(
    JSON.stringify({
      k: key,
      e: (Math.floor(now / HOUR) + 2) * HOUR,
      ...(downloadName ? { n: downloadName } : {}),
    }),
  ).toString('base64url');
  return `${body}.${sign(body).toString('base64url')}`;
}

export function readFileToken(
  token: string,
  now = Date.now(),
): { key: string; downloadName: string | null } | null {
  const [body, mark, extra] = token.split('.');
  if (!body || !mark || extra !== undefined) return null;
  const given = Buffer.from(mark, 'base64url');
  const expected = sign(body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null;
  try {
    const { k, e, n } = JSON.parse(
      Buffer.from(body, 'base64url').toString(),
    ) as { k: string; e: number; n?: string };
    return typeof k === 'string' && k.startsWith(PREFIX) && e > now
      ? { key: k, downloadName: n ?? null }
      : null;
  } catch {
    return null;
  }
}

/** The bytes a "Range" header asks for. iPhones play a video only from a server that answers these. */
export function byteRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | 'INVALID' | null {
  const m = header && /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start > end || start >= size ? 'INVALID' : { start, end };
}
