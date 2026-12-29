import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type {
  AppPhoneInput,
  AppPhonesDto,
  SearchEngine,
  SearchVisitInput,
  SearchVisitsDto,
  WebVitalsBatchInput,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';

// Deliberately conservative. We only reject obvious automated agents; a normal privacy-focused
// browser still counts. This is not identity verification and must never be presented as one.
const BOT_USER_AGENT =
  /bot|crawler|spider|crawling|headlesschrome|lighthouse|google-inspectiontool|facebookexternalhit|slurp|bingpreview|uptimerobot|monitor/i;

const DAY_MS = 86_400_000;
/** The day in India, as a date without a time. */
const istDay = (now: Date) => new Date(new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10));
/** Pages of the team and of shop owners are not visits from a search. */
const NOT_PUBLIC = /^\/(dashboard|employee|admin|owner|account|login|forgot-password|reset-password)(\/|$)/;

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

  /** Adds one to today's count (day in India) for this page and search engine. */
  async recordSearchVisit(input: SearchVisitInput, userAgent?: string, now = new Date()): Promise<boolean> {
    if (!userAgent || BOT_USER_AGENT.test(userAgent)) return false;
    const path = normaliseVitalPath(input.path);
    if (NOT_PUBLIC.test(path)) return false;
    const key = { day: istDay(now), engine: input.engine, path };
    await this.prisma.searchVisit.upsert({
      where: { day_engine_path: key },
      create: { ...key, visits: 1 },
      update: { visits: { increment: 1 } },
    });
    return true;
  }

  /** Visits from search engines for the admin panel. Google ads are counted apart from Google. */
  async searchVisitsReport(days: number, now = new Date()): Promise<SearchVisitsDto> {
    const d = Math.min(Math.max(Math.trunc(days) || 28, 1), 90);
    const today = istDay(now);
    const from = new Date(today.getTime() - (d - 1) * DAY_MS);
    const weekFrom = new Date(today.getTime() - 6 * DAY_MS);
    const where = { day: { gte: from } };
    const [byDay, byEngine, pages, first] = await Promise.all([
      this.prisma.searchVisit.groupBy({ by: ['day'], where, _sum: { visits: true }, orderBy: { day: 'asc' } }),
      this.prisma.searchVisit.groupBy({ by: ['engine'], where, _sum: { visits: true }, orderBy: { _sum: { visits: 'desc' } } }),
      this.prisma.searchVisit.groupBy({
        by: ['path'],
        where,
        _sum: { visits: true },
        orderBy: [{ _sum: { visits: 'desc' } }, { path: 'asc' }],
        take: 15,
      }),
      this.prisma.searchVisit.aggregate({ _min: { day: true } }),
    ]);
    const text = (x: Date) => x.toISOString().slice(0, 10);
    const count = new Map(byDay.map((x) => [text(x.day), x._sum.visits ?? 0]));
    const list = Array.from({ length: d }, (_, i) => {
      const day = text(new Date(from.getTime() + i * DAY_MS));
      return { day, visits: count.get(day) ?? 0 };
    });
    const sum = (rows: typeof list) => rows.reduce((n, x) => n + x.visits, 0);
    return {
      days: d,
      today: count.get(text(today)) ?? 0,
      week: sum(list.filter((x) => x.day >= text(weekFrom))),
      total: sum(list),
      since: first._min.day ? text(first._min.day) : null,
      byDay: list,
      byEngine: byEngine.map((x) => ({ engine: x.engine as SearchEngine, visits: x._sum.visits ?? 0 })),
      pages: pages.map((x) => ({ path: x.path, visits: x._sum.visits ?? 0 })),
    };
  }

  async recordAppPhone({ platform }: AppPhoneInput, now = new Date()): Promise<void> {
    const key = { day: istDay(now), platform };
    await this.prisma.appPhone.upsert({
      where: { day_platform: key },
      create: { ...key, phones: 1 },
      update: { phones: { increment: 1 } },
    });
  }

  /** On how many phones the app was opened, for the admin panel. At most two rows for each day. */
  async appPhonesReport(now = new Date()): Promise<AppPhonesDto> {
    const rows = await this.prisma.appPhone.findMany({ orderBy: { day: 'asc' } });
    const today = istDay(now).getTime();
    const count = (from: number, to: number, platform?: string) =>
      rows
        .filter((r) => r.day.getTime() >= from && r.day.getTime() <= to && (!platform || r.platform === platform))
        .reduce((n, r) => n + r.phones, 0);
    return {
      since: rows[0]?.day.toISOString().slice(0, 10) ?? null,
      android: count(0, today, 'android'),
      ios: count(0, today, 'ios'),
      today: count(today, today),
      week: count(today - 6 * DAY_MS, today),
      byDay: Array.from({ length: 28 }, (_, i) => {
        const day = today - (27 - i) * DAY_MS;
        return { day: new Date(day).toISOString().slice(0, 10), android: count(day, day, 'android'), ios: count(day, day, 'ios') };
      }),
    };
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
