import { lookup as dnsLookup, type LookupAddress } from 'dns';
import * as http from 'http';
import * as https from 'https';
import { BlockList, isIP } from 'net';

/**
 * Fetches a page whose address came from outside (a salon's website). It can only ever reach the
 * public internet: every address the name resolves to is checked at connection time, so a name that
 * changes its answer between check and use (DNS rebinding) is caught, and each redirect is checked
 * again. Only http/https on the usual ports, no credentials, small text pages, short time limits.
 */
const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as Array<[string, number]>)
  blocked.addSubnet(net, bits, 'ipv4');
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
const reservedV6 = new BlockList();
// Documentation, 6to4 and Teredo ranges can carry a private IPv4 address inside.
for (const [net, bits] of [
  ['2001:db8::', 32],
  ['2002::', 16],
  ['2001::', 32],
] as Array<[string, number]>)
  reservedV6.addSubnet(net, bits, 'ipv6');

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !blocked.check(ip, 'ipv4');
  if (family === 6)
    return publicV6.check(ip, 'ipv6') && !reservedV6.check(ip, 'ipv6');
  return false;
}

export class UnsafeUrlError extends Error {}

export function assertSafeUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new UnsafeUrlError('Not a web address.');
  }
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password)
    throw new UnsafeUrlError('Only plain web addresses are allowed.');
  if (u.port && !['80', '443'].includes(u.port))
    throw new UnsafeUrlError('Unusual port.');
  if (
    isIP(host)
      ? !isPublicAddress(host)
      : !host.includes('.') ||
        /\.(local|internal|localhost|lan|home|corp|test|invalid)$/.test(host)
  )
    throw new UnsafeUrlError('Not a public address.');
  return u;
}

type Resolver = (
  host: string,
  cb: (err: Error | null, addresses: LookupAddress[]) => void,
) => void;
const systemResolver: Resolver = (host, cb) =>
  dnsLookup(host, { all: true }, (e, a) => cb(e, a ?? []));

export interface SafePage {
  status: number;
  url: string;
  body: string;
  bytes: number;
}
export interface SafeFetchOptions {
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  resolver?: Resolver;
  /** Also accept an RSS or Atom feed. */
  feed?: boolean;
}
export const LEAD_USER_AGENT =
  'FastQueLeadBot/1.0 (reads public salon websites; respects robots.txt)';

function once(
  u: URL,
  o: Required<SafeFetchOptions>,
): Promise<{
  status: number;
  location: string | null;
  body: string;
  bytes: number;
}> {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      u,
      {
        method: 'GET',
        agent: false,
        headers: {
          'user-agent': LEAD_USER_AGENT,
          accept: 'text/html,text/plain;q=0.8',
          'accept-encoding': 'identity',
        },
        lookup: (host, options, cb) => {
          o.resolver(host, (err, list) => {
            const bad =
              !err &&
              (!list.length || list.some((a) => !isPublicAddress(a.address)));
            const error =
              err ?? (bad ? new UnsafeUrlError('Not a public address.') : null);
            const done = cb;
            if (error) done(error, []);
            else if ((options as { all?: boolean }).all) done(null, list);
            else done(null, list[0].address, list[0].family);
          });
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = res.headers.location ?? null;
        if (status >= 300 && status < 400 && location) {
          res.destroy();
          return resolve({ status, location, body: '', bytes: 0 });
        }
        const type = res.headers['content-type'] ?? 'text/html';
        if (
          !/^text\/(html|plain)|^application\/xhtml/i.test(type) &&
          !(o.feed && /^(text|application)\/([\w.-]+\+)?xml/i.test(type))
        ) {
          res.destroy();
          return resolve({ status: 415, location: null, body: '', bytes: 0 });
        }
        const parts: Buffer[] = [];
        let bytes = 0;
        const end = () =>
          resolve({
            status,
            location: null,
            body: Buffer.concat(parts).toString('utf8'),
            bytes,
          });
        res.on('data', (c: Buffer) => {
          bytes += c.length;
          parts.push(c);
          if (bytes >= o.maxBytes) {
            // Enough was read: contact details are near the top or in the footer of small pages.
            res.destroy();
            end();
          }
        });
        res.on('end', end);
        res.on('error', reject);
      },
    );
    const timer = setTimeout(
      () => req.destroy(new Error('Timed out')),
      o.timeoutMs,
    );
    req.on('close', () => clearTimeout(timer));
    req.on('error', reject);
    req.end();
  });
}

export async function safeFetch(
  raw: string,
  options: SafeFetchOptions = {},
): Promise<SafePage> {
  const o = {
    maxBytes: 600_000,
    timeoutMs: 8000,
    maxRedirects: 3,
    resolver: systemResolver,
    feed: false,
    ...options,
  };
  let u = assertSafeUrl(raw);
  for (let i = 0; ; i++) {
    const r = await once(u, o);
    if (!r.location)
      return {
        status: r.status,
        url: u.toString(),
        body: r.body,
        bytes: r.bytes,
      };
    if (i >= o.maxRedirects) throw new Error('Too many redirects');
    u = assertSafeUrl(new URL(r.location, u).toString());
  }
}

/** "*" = anything, "$" = end. Plain searching, because the pattern comes from a stranger's website. */
function robotsMatch(pattern: string, path: string): boolean {
  const toEnd = pattern.endsWith('$');
  const parts = (toEnd ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (const part of parts.slice(1)) {
    const i = path.indexOf(part, at);
    if (i < 0) return false;
    at = i + part.length;
  }
  if (!toEnd || at === path.length) return true;
  return (
    parts.length > 1 &&
    path.length - parts[parts.length - 1].length >=
      at - parts[parts.length - 1].length &&
    path.endsWith(parts[parts.length - 1])
  );
}

/** The robots.txt rules that apply to us ("FastQueLeadBot", else "*"): longest matching rule wins. */
export function robotsAllows(
  robots: string,
  path: string,
  agent = 'fastqueleadbot',
): boolean {
  const groups: Array<{
    agents: string[];
    rules: Array<{ allow: boolean; path: string }>;
  }> = [];
  let current: (typeof groups)[number] | null = null;
  let inAgents = false;
  for (const line of robots.split(/\r?\n/)) {
    const m = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'user-agent') {
      if (!inAgents || !current)
        groups.push((current = { agents: [], rules: [] }));
      current.agents.push(value.toLowerCase());
      inAgents = true;
    } else {
      inAgents = false;
      if (current && value)
        current.rules.push({ allow: key === 'allow', path: value });
    }
  }
  const mine = groups.filter((g) =>
    g.agents.some((a) => a !== '*' && agent.includes(a)),
  );
  const rules = (
    mine.length ? mine : groups.filter((g) => g.agents.includes('*'))
  ).flatMap((g) => g.rules);
  const hit = rules
    .filter((r) => robotsMatch(r.path, path))
    .sort(
      (a, b) =>
        b.path.length - a.path.length || Number(b.allow) - Number(a.allow),
    )[0];
  return hit ? hit.allow : true;
}
