import { Controller, Get, NotFoundException, Req } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { isIP } from 'node:net';
import type { Request } from 'express';
import { Public } from '../auth/decorators/public.decorator';

/**
 * TEMPORARY H2 diagnostic (security review 30 Nov): shows the CALLER only what the backend sees
 * about the caller's own request path (proxy hops), so `trust proxy` can be set to the exact hop
 * count instead of a guess. Nothing is logged or stored. Off (404) unless
 * REQUEST_SHAPE_DIAG=on. Private/internal addresses are reported only as a class, never in full.
 * Remove once H2 is fixed.
 */
export function classifyAddress(raw: string | undefined): string {
  const ip = (raw ?? '').trim().replace(/^::ffff:/i, '');
  if (!ip) return 'none';
  const v = isIP(ip);
  if (!v) return 'not-an-ip';
  if (ip === '127.0.0.1' || ip === '::1') return 'loopback';
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private-v4';
    if (a === 100 && b >= 64 && b <= 127) return 'cgnat-v4';
    if (a === 169 && b === 254) return 'link-local-v4';
    return `public:${ip}`;
  }
  const lower = ip.toLowerCase();
  if (lower.startsWith('fd') || lower.startsWith('fc')) return 'private-v6';
  if (lower.startsWith('fe80')) return 'link-local-v6';
  return `public:${ip}`;
}

@Controller('health/request-shape')
export class RequestShapeController {
  @Public()
  @SkipThrottle()
  @Get()
  shape(@Req() req: Request) {
    if (process.env.REQUEST_SHAPE_DIAG !== 'on') throw new NotFoundException();
    const h = req.headers;
    const xff = typeof h['x-forwarded-for'] === 'string' ? h['x-forwarded-for'].split(',').map((s) => s.trim()) : [];
    return {
      xffCount: xff.length,
      xff: xff.map(classifyAddress),
      xRealIp: classifyAddress(typeof h['x-real-ip'] === 'string' ? h['x-real-ip'] : undefined),
      socket: classifyAddress(req.socket.remoteAddress),
      reqIp: classifyAddress(req.ip),
      trustProxySetting: String(req.app.get('trust proxy')),
      forwardedHeaders: Object.keys(h).filter((k) => /^(x-forwarded-|forwarded$|x-real-ip$|cf-|x-envoy-|x-railway-|fly-)/.test(k)).sort(),
      xForwardedHost: h['x-forwarded-host'] ?? null,
    };
  }
}
