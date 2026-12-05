import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { WebVitalsBatchInput } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';

// Deliberately conservative. We only reject obvious automated agents; a normal privacy-focused
// browser still counts. This is not identity verification and must never be presented as one.
const BOT_USER_AGENT =
  /bot|crawler|spider|crawling|headlesschrome|lighthouse|google-inspectiontool|facebookexternalhit|slurp|bingpreview|uptimerobot|monitor/i;

@Injectable()
export class SiteMetricsService {
  constructor(private readonly prisma: PrismaService) {}

  async recordUniqueVisitor(visitorId: string, userAgent?: string): Promise<boolean> {
    if (!userAgent || BOT_USER_AGENT.test(userAgent)) return false;

    const visitorKey = createHash('sha256').update(visitorId).digest('hex');
    const result = await this.prisma.siteVisitor.createMany({
      data: [{ visitorKey }],
      skipDuplicates: true,
    });
    return result.count === 1;
  }

  /** Stores anonymous speed samples; bots are ignored like for the visitor count. */
  async recordVitals(input: WebVitalsBatchInput, userAgent?: string): Promise<number> {
    if (!userAgent || BOT_USER_AGENT.test(userAgent)) return 0;
    const result = await this.prisma.webVitalSample.createMany({
      data: input.samples.map((s) => ({
        metric: s.metric,
        value: s.value,
        rating: s.rating,
        path: normaliseVitalPath(s.path),
        device: s.device ?? null,
        connection: s.connection ? s.connection.slice(0, 12) : null,
      })),
    });
    return result.count;
  }

  /**
   * Real-user speed for the admin panel, last `days` days: p75 and good/poor split per metric,
   * slowest pages by LCP p75, and LCP p75 by network and device. Values are ms (CLS x1000).
   */
  async vitalsReport(days: number) {
    const d = Math.min(Math.max(Math.trunc(days) || 7, 1), 90);
    const since = new Date(Date.now() - d * 86_400_000);
    const metrics = await this.prisma.$queryRaw<
      Array<{ metric: string; samples: number; p75: number | null; good: number; poor: number }>
    >`
      SELECT metric, COUNT(*)::int AS samples,
             percentile_cont(0.75) WITHIN GROUP (ORDER BY value) AS p75,
             COUNT(*) FILTER (WHERE rating = 'good')::int AS good,
             COUNT(*) FILTER (WHERE rating = 'poor')::int AS poor
      FROM web_vital_samples WHERE "createdAt" >= ${since}
      GROUP BY metric ORDER BY metric`;
    const pages = await this.prisma.$queryRaw<Array<{ path: string; samples: number; p75: number }>>`
      SELECT path, COUNT(*)::int AS samples,
             percentile_cont(0.75) WITHIN GROUP (ORDER BY value) AS p75
      FROM web_vital_samples WHERE metric = 'LCP' AND "createdAt" >= ${since}
      GROUP BY path HAVING COUNT(*) >= 3 ORDER BY p75 DESC LIMIT 10`;
    const networks = await this.prisma.$queryRaw<Array<{ connection: string; samples: number; p75: number }>>`
      SELECT COALESCE(connection, 'unknown') AS connection, COUNT(*)::int AS samples,
             percentile_cont(0.75) WITHIN GROUP (ORDER BY value) AS p75
      FROM web_vital_samples WHERE metric = 'LCP' AND "createdAt" >= ${since}
      GROUP BY 1 ORDER BY 2 DESC`;
    const devices = await this.prisma.$queryRaw<Array<{ device: string; samples: number; p75: number }>>`
      SELECT COALESCE(device, 'unknown') AS device, COUNT(*)::int AS samples,
             percentile_cont(0.75) WITHIN GROUP (ORDER BY value) AS p75
      FROM web_vital_samples WHERE metric = 'LCP' AND "createdAt" >= ${since}
      GROUP BY 1 ORDER BY 2 DESC`;
    const round = (v: number | null) => (v === null ? null : Math.round(Number(v)));
    return {
      days: d,
      metrics: metrics.map((m) => ({ ...m, p75: round(m.p75) })),
      slowestPages: pages.map((p) => ({ ...p, p75: round(p.p75) as number })),
      byNetwork: networks.map((n) => ({ ...n, p75: round(n.p75) as number })),
      byDevice: devices.map((n) => ({ ...n, p75: round(n.p75) as number })),
    };
  }
}

const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUID_SEGMENT = /^c[a-z0-9]{20,}$/i;
const NUMBER_SEGMENT = /^\d{3,}$/;

/**
 * Path without query/hash, with ids replaced by ":id" so no booking, token or person id is ever
 * stored and pages group together (e.g. /dashboard/salons/:id/queue).
 */
export function normaliseVitalPath(raw: string): string {
  const path = raw.split(/[?#]/)[0] || '/';
  const parts = path.split('/').map((seg) =>
    UUID_SEGMENT.test(seg) || CUID_SEGMENT.test(seg) || NUMBER_SEGMENT.test(seg) || seg.length > 60 ? ':id' : seg,
  );
  const out = parts.join('/') || '/';
  return (out.startsWith('/') ? out : `/${out}`).slice(0, 200);
}
