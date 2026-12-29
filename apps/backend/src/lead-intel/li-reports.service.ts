import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  LEAD_BANDS,
  LEAD_EXPORT_MAX_ROWS,
  LEAD_INTENT_LEVELS,
  LEAD_MAP_MAX_POINTS,
  LEAD_NEEDS,
  LEAD_NEGATIVE_OUTCOMES,
  LEAD_OPEN_STATUSES,
  LEAD_OWNER_STATUSES,
  LEAD_POSITIVE_OUTCOMES,
  LEAD_RUN_SOURCES,
  LEAD_SOURCES,
  LEAD_STATUSES,
  leadPhone,
  type LeadListQuery,
  type LeadNeed,
  type LeadOutcome,
  type LeadRowDto,
  type LeadScoreWeights,
  type LeadSource,
} from '@barbercue/shared';
import { toXlsx } from '../commerce/commerce-ops.service';
import { csvCell } from '../owner-ops/revenue-report.service';
import { PrismaService } from '../prisma/prisma.service';
import { LiAgentService, sourceReady } from './li-agent.service';
import { LiConfigService } from './li-config.service';
import { LiInboundService } from './li-inbound.service';
import { deriveLead, scoreSelect } from './li-prospects.service';
import { leadFlag } from './li-support';
import { GooglePlacesCheck } from './sources/social.sources';

const rowSelect = {
  id: true,
  name: true,
  category: true,
  ownerName: true,
  ownerStatus: true,
  phone: true,
  email: true,
  city: true,
  locality: true,
  lat: true,
  lng: true,
  distanceKm: true,
  score: true,
  possibleMax: true,
  band: true,
  fit: true,
  dataConfidence: true,
  intentLevel: true,
  intentCategory: true,
  sources: true,
  lastSignalAt: true,
  needs: true,
  status: true,
  updatedAt: true,
  crmLeadId: true,
  addressLine: true,
  state: true,
  postalCode: true,
  website: true,
  matchedSalonId: true,
  rejectReason: true,
  firstSeenAt: true,
} satisfies Prisma.LiProspectSelect;
type Row = Prisma.LiProspectGetPayload<{ select: typeof rowSelect }>;

@Injectable()
export class LiReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: LiConfigService,
    private readonly inbound: LiInboundService,
    private readonly agent: LiAgentService,
  ) {}

  // ---------- Lead list ----------

  private async where(q: LeadListQuery): Promise<Prisma.LiProspectWhereInput> {
    const statuses = q.status?.split(',').filter((s) => s in LEAD_STATUSES);
    const and: Prisma.LiProspectWhereInput[] = [
      { status: { in: statuses?.length ? statuses : [...LEAD_OPEN_STATUSES] } },
      // Salons of the all-India list belong to Salon Calls, for admins and co-founders only.
      {
        OR: [{ requestListing: null }, { requestListing: { teamOnly: false } }],
      },
    ];
    if (q.q) {
      const contains = { contains: q.q, mode: 'insensitive' as const };
      const digits = q.q.replace(/\D/g, '');
      and.push({
        OR: [
          { name: contains },
          { ownerName: contains },
          { locality: contains },
          { addressLine: contains },
          ...(digits.length >= 5
            ? [{ phone: { contains: leadPhone(q.q)?.slice(3) ?? digits } }]
            : []),
        ],
      });
    }
    if (q.band) and.push({ band: q.band });
    if (q.source) and.push({ sources: { has: q.source } });
    if (q.ownerStatus) and.push({ ownerStatus: q.ownerStatus });
    if (q.intent) and.push({ intentLevel: q.intent });
    if (q.category) and.push({ category: q.category });
    if (q.city) and.push({ city: { equals: q.city, mode: 'insensitive' } });
    if (q.locality)
      and.push({ locality: { equals: q.locality, mode: 'insensitive' } });
    if (q.areaId) and.push({ areaId: q.areaId });
    if (q.hasPhone)
      and.push({ phone: q.hasPhone === 'true' ? { not: null } : null });
    if (q.minScore) and.push({ score: { gte: q.minScore } });
    if (q.minConfidence) and.push({ dataConfidence: { gte: q.minConfidence } });
    if (q.maxKm) and.push({ distanceKm: { lte: q.maxKm } });
    if (q.employeeId) {
      const mine = await this.prisma.employeeCrmLead.findMany({
        where: { employeeProfileId: q.employeeId },
        select: { id: true },
      });
      and.push({ crmLeadId: { in: mine.map((l) => l.id) } });
    }
    return { AND: and };
  }

  private order(
    sort: LeadListQuery['sort'],
  ): Prisma.LiProspectOrderByWithRelationInput[] {
    const last = { id: 'asc' as const };
    const nulls = 'last' as const;
    switch (sort) {
      case 'fit':
        return [{ fit: 'desc' }, last];
      case 'distance':
        return [{ distanceKm: { sort: 'asc', nulls } }, last];
      case 'recent':
        return [
          { lastSignalAt: { sort: 'desc', nulls } },
          { firstSeenAt: 'desc' },
          last,
        ];
      case 'updated':
        return [{ updatedAt: 'desc' }, last];
      case 'name':
        return [{ name: 'asc' }, last];
      case 'confidence':
        return [{ dataConfidence: 'desc' }, last];
      default:
        return [{ score: 'desc' }, { fit: 'desc' }, last];
    }
  }

  private async rows(rows: Row[]): Promise<Array<LeadRowDto & { row: Row }>> {
    const crm = new Map(
      (
        await this.prisma.employeeCrmLead.findMany({
          where: {
            id: {
              in: rows.map((r) => r.crmLeadId).filter((x): x is string => !!x),
            },
          },
          select: { id: true, employeeProfile: { select: { fullName: true } } },
        })
      ).map((l) => [l.id, l.employeeProfile.fullName]),
    );
    return rows.map((r) => ({
      row: r,
      id: r.id,
      name: r.name,
      category: r.category as LeadRowDto['category'],
      ownerName: r.ownerName,
      ownerStatus: r.ownerStatus as LeadRowDto['ownerStatus'],
      phone: r.phone,
      email: r.email,
      city: r.city,
      locality: r.locality,
      lat: r.lat,
      lng: r.lng,
      distanceKm: r.distanceKm,
      score: r.score,
      possibleMax: r.possibleMax,
      band: r.band as LeadRowDto['band'],
      fit: r.fit,
      dataConfidence: r.dataConfidence,
      intentLevel: r.intentLevel as LeadRowDto['intentLevel'],
      intentCategory: r.intentCategory as LeadRowDto['intentCategory'],
      sources: r.sources as LeadSource[],
      lastSignalAt: r.lastSignalAt?.toISOString() ?? null,
      needs: r.needs as LeadNeed[],
      assignedTo: r.crmLeadId ? (crm.get(r.crmLeadId) ?? null) : null,
      status: r.status as LeadRowDto['status'],
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async list(q: LeadListQuery) {
    const where = await this.where(q);
    const [total, rows] = await Promise.all([
      this.prisma.liProspect.count({ where }),
      this.prisma.liProspect.findMany({
        where,
        select: rowSelect,
        orderBy: this.order(q.sort),
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
    ]);
    return {
      items: (await this.rows(rows)).map(
        (r): LeadRowDto => ({ ...r, row: undefined }) as LeadRowDto,
      ),
      total,
      page: q.page,
      pageSize: q.limit,
    };
  }

  async map(q: LeadListQuery) {
    const where = {
      AND: [await this.where(q), { lat: { not: null }, lng: { not: null } }],
    };
    const [total, points] = await Promise.all([
      this.prisma.liProspect.count({ where }),
      this.prisma.liProspect.findMany({
        where,
        select: {
          id: true,
          name: true,
          lat: true,
          lng: true,
          band: true,
          score: true,
          fit: true,
          locality: true,
          city: true,
        },
        orderBy: this.order(q.sort),
        take: LEAD_MAP_MAX_POINTS,
      }),
    ]);
    return { points, total };
  }

  /** Areas and cities with the most and best leads. */
  async places(q: LeadListQuery) {
    const where = await this.where(q);
    const by = async (field: 'city' | 'locality') => {
      const g = await this.prisma.liProspect.groupBy({
        by: field === 'city' ? ['city'] : ['city', 'locality'],
        where,
        _count: { _all: true, phone: true },
        _avg: { score: true, fit: true },
        _max: { score: true },
      });
      return g
        .filter((x) => (x as Record<string, unknown>)[field])
        .map((x) => ({
          name: String((x as Record<string, unknown>)[field]),
          city: x.city,
          leads: x._count._all,
          withPhone: x._count.phone,
          averageScore: Math.round(x._avg.score ?? 0),
          averageFit: Math.round(x._avg.fit ?? 0),
          bestScore: x._max.score ?? 0,
        }))
        .sort((a, b) => b.leads - a.leads)
        .slice(0, 50);
    };
    const [cities, localities] = await Promise.all([
      by('city'),
      by('locality'),
    ]);
    return { cities, localities };
  }

  async export(q: LeadListQuery, format: 'csv' | 'xlsx', actorUserId: string) {
    const rows = await this.prisma.liProspect.findMany({
      where: await this.where(q),
      select: rowSelect,
      orderBy: this.order(q.sort),
      take: LEAD_EXPORT_MAX_ROWS,
    });
    const out = (await this.rows(rows)).map(({ row, ...r }) => ({
      Salon: r.name,
      Category: r.category,
      'Owner name': r.ownerName,
      'Owner status': LEAD_OWNER_STATUSES[r.ownerStatus],
      Phone: r.phone,
      Email: r.email,
      Address: row.addressLine,
      Area: r.locality,
      City: r.city,
      State: row.state,
      'PIN code': row.postalCode,
      Website: row.website,
      Latitude: r.lat,
      Longitude: r.lng,
      'Distance (km)': r.distanceKm,
      Score: r.score,
      Priority: LEAD_BANDS[r.band],
      'Contact fit': r.fit,
      'Data confidence': r.dataConfidence,
      Intent: LEAD_INTENT_LEVELS[r.intentLevel],
      'FastQue features': r.needs
        .filter((n) => LEAD_NEEDS[n].available)
        .map((n) => LEAD_NEEDS[n].feature)
        .join(', '),
      Sources: r.sources.map((s) => LEAD_SOURCES[s]?.label ?? s).join(', '),
      'Latest signal': r.lastSignalAt?.slice(0, 10) ?? null,
      'Assigned to': r.assignedTo,
      Status: LEAD_STATUSES[r.status],
      'First found': row.firstSeenAt.toISOString().slice(0, 10),
    }));
    // Who took how many contact details out of the system is always on record.
    await this.config.event(
      'EXPORT',
      `Exported ${out.length} leads as ${format}`,
      {
        actorUserId,
        data: {
          rows: out.length,
          format,
          filters: { ...q, q: q.q ? '(search text)' : undefined },
        },
      },
    );
    const name = `fastque-leads-${LiConfigService.day.indiaDay()}.${format}`;
    if (format === 'xlsx')
      return {
        body: toXlsx(out),
        name,
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      };
    const head = Object.keys(out[0] ?? { 'No leads': '' });
    const csv =
      '\uFEFF' +
      [
        head,
        ...out.map((r) => head.map((h) => (r as Record<string, unknown>)[h])),
      ]
        .map((r) => r.map((v) => csvCell((v ?? null) as never)).join(','))
        .join('\r\n') +
      '\r\n';
    return { body: Buffer.from(csv), name, type: 'text/csv; charset=utf-8' };
  }

  // ---------- Overview ----------

  async overview() {
    const { settings } = await this.config.state();
    const today = LiConfigService.day.indiaDayStart(
      LiConfigService.day.indiaDay(),
    );
    const p = this.prisma.liProspect;
    const open = { status: { in: [...LEAD_OPEN_STATUSES] } };
    const [
      total,
      newToday,
      hot,
      warm,
      verified,
      probable,
      explicit,
      inbound,
      merged,
      joined,
      salons,
      onboarded,
      qualified,
      phone,
      spend,
      duplicates,
      unlinked,
      cities,
      targets,
    ] = await Promise.all([
      p.count({ where: { status: { not: 'MERGED' } } }),
      p.count({ where: { ...open, firstSeenAt: { gte: today } } }),
      p.count({ where: { ...open, band: { in: ['VERY_HOT', 'HOT'] } } }),
      p.count({ where: { ...open, band: 'WARM' } }),
      p.count({ where: { ...open, ownerStatus: 'VERIFIED_OWNER' } }),
      p.count({
        where: {
          ...open,
          ownerStatus: { in: ['PROBABLE_OWNER', 'SELF_DECLARED_OWNER'] },
        },
      }),
      p.count({
        where: { ...open, intentLevel: { in: ['EXPLICIT', 'CONFIRMED'] } },
      }),
      this.prisma.liInbound.count({ where: { prospectId: { not: null } } }),
      p.count({ where: { status: 'MERGED' } }),
      this.prisma.$queryRaw<
        Array<{ n: bigint }>
      >`SELECT COALESCE(sum((counts->>'duplicates')::int), 0) AS n FROM li_run_tasks`,
      p.count({ where: { status: 'EXISTING_SALON' } }),
      p.count({ where: { status: 'ONBOARDED' } }),
      p.count({
        where: {
          status: { in: [...LEAD_OPEN_STATUSES, 'ONBOARDED'] },
          score: { gte: settings.minScore },
        },
      }),
      p.count({ where: { ...open, phone: { not: null } } }),
      this.prisma.liUsage.aggregate({ _sum: { costMicroUsd: true } }),
      this.prisma.liDuplicate.count({ where: { status: 'OPEN' } }),
      this.prisma.liSignal.count({
        where: { status: 'OPEN', prospectId: null },
      }),
      p.groupBy({
        by: ['city'],
        where: { ...open, city: { not: null } },
        _count: { _all: true, phone: true },
        orderBy: { _count: { id: 'desc' } },
        take: 8,
      }),
      p.groupBy({
        by: ['city'],
        where: {
          ...open,
          score: { gte: settings.minScore },
          firstSeenAt: { gte: today },
        },
        _count: { _all: true },
      }),
    ]);
    const model = await this.prisma.growthAiUsage.aggregate({
      _sum: { costMicroUsd: true },
      where: { feature: { startsWith: 'lead_' } },
    });
    const cost =
      Number(spend._sum.costMicroUsd ?? 0) +
      Number(model._sum.costMicroUsd ?? 0);
    return {
      totals: {
        discovered: total,
        newToday,
        hot,
        warm,
        verified,
        probable,
        explicit,
        inbound,
        duplicatesRemoved: merged + Number(joined[0]?.n ?? 0),
        existingSalons: salons,
        onboarded,
        qualified,
        withPhone: phone,
      },
      costUsd: cost / 1e6,
      costPerQualifiedUsd: qualified ? cost / 1e6 / qualified : null,
      todo: { duplicates, unlinkedPosts: unlinked },
      minScore: settings.minScore,
      dailyTargetPerCity: settings.dailyTargetPerCity,
      cities: cities.map((c) => ({
        city: c.city,
        leads: c._count._all,
        withPhone: c._count.phone,
        qualifiedToday:
          targets.find((t) => t.city === c.city)?._count._all ?? 0,
      })),
    };
  }

  // ---------- Sources and monitoring ----------

  async sources() {
    const { settings } = await this.config.state();
    const inbound = this.inbound.status();
    const places = new GooglePlacesCheck();
    return (Object.keys(LEAD_SOURCES) as LeadSource[]).map((s) => {
      const d = LEAD_SOURCES[s];
      const ready =
        s in inbound
          ? inbound[s as 'ENQUIRY'].on
          : s === 'GOOGLE_PLACES'
            ? places.configured()
            : (LEAD_RUN_SOURCES as readonly string[]).includes(s)
              ? sourceReady(
                  s as (typeof LEAD_RUN_SOURCES)[number],
                  this.agent.social,
                )
              : true;
      const setting = settings.sources[s as keyof typeof settings.sources];
      return {
        source: s,
        label: d.label,
        kind: d.kind,
        cost: d.cost,
        note: d.note,
        needs: d.needs,
        connected: ready,
        enabled: setting ? setting.enabled && ready : ready,
      };
    });
  }

  async monitoring() {
    const from = new Date(Date.now() - 30 * 86_400_000);
    const [running, last, next, runs, usage, ai, spend, state] =
      await Promise.all([
        this.prisma.liRun.findFirst({
          where: { status: 'RUNNING' },
          include: {
            tasks: {
              orderBy: { position: 'asc' },
              include: { area: { select: { name: true } } },
            },
          },
        }),
        this.prisma.liRun.findFirst({
          where: { status: 'COMPLETED' },
          orderBy: { finishedAt: 'desc' },
          select: { finishedAt: true },
        }),
        this.prisma.liArea.findFirst({
          where: { enabled: true, nextRunAt: { not: null } },
          orderBy: { nextRunAt: 'asc' },
          select: { name: true, nextRunAt: true },
        }),
        this.prisma.liRun.findMany({
          orderBy: { startedAt: 'desc' },
          take: 20,
          include: {
            tasks: {
              orderBy: { position: 'asc' },
              include: { area: { select: { name: true } } },
            },
          },
        }),
        this.prisma.liUsage.groupBy({
          by: ['source'],
          where: { createdAt: { gte: from } },
          _sum: { requests: true, bytes: true, costMicroUsd: true },
        }),
        this.prisma.growthAiUsage.aggregate({
          where: { createdAt: { gte: from }, feature: { startsWith: 'lead_' } },
          _sum: { inputTokens: true, outputTokens: true, costMicroUsd: true },
          _count: { _all: true },
        }),
        this.config.spending(),
        this.config.state(),
      ]);
    const problems = await this.prisma.liUsage.groupBy({
      by: ['source', 'rateLimited'],
      where: { createdAt: { gte: from }, ok: false },
      _count: { _all: true },
    });
    const found = await this.prisma.$queryRaw<
      Array<{
        source: string;
        found: bigint;
        created: bigint;
        rejected: bigint;
        duplicates: bigint;
      }>
    >`
      SELECT t.source, COALESCE(sum((t.counts->>'found')::int),0) AS found, COALESCE(sum((t.counts->>'created')::int),0) AS created, COALESCE(sum((t.counts->>'rejected')::int),0) AS rejected, COALESCE(sum((t.counts->>'duplicates')::int),0) AS duplicates
      FROM li_run_tasks t JOIN li_runs r ON r.id = t."runId" WHERE r."startedAt" >= ${from} AND t.source <> 'UPKEEP' GROUP BY t.source`;
    const names = [
      ...new Set([
        ...usage.map((u) => u.source),
        ...found.map((f) => f.source),
      ]),
    ];
    const count = (s: string, limited: boolean) =>
      problems.find((p) => p.source === s && p.rateLimited === limited)?._count
        ._all ?? 0;
    return {
      paused: state.paused,
      schedulerOn: leadFlag('LEAD_INTEL_SCHEDULER_ENABLED'),
      running,
      lastSuccessAt: last?.finishedAt ?? null,
      next:
        leadFlag('LEAD_INTEL_SCHEDULER_ENABLED') && !state.paused ? next : null,
      runs,
      sources: names.map((s) => {
        const u = usage.find((x) => x.source === s)?._sum;
        const f = found.find((x) => x.source === s);
        return {
          source: s,
          label: LEAD_SOURCES[s as LeadSource]?.label ?? s,
          found: Number(f?.found ?? 0),
          accepted: Number(f?.created ?? 0),
          rejected: Number(f?.rejected ?? 0),
          duplicates: Number(f?.duplicates ?? 0),
          requests: u?.requests ?? 0,
          megabytes: Math.round(Number(u?.bytes ?? 0) / 1e5) / 10,
          costUsd: Number(u?.costMicroUsd ?? 0) / 1e6,
          failures: count(s, false) + count(s, true),
          rateLimited: count(s, true),
        };
      }),
      ai: {
        calls: ai._count._all,
        inputTokens: ai._sum.inputTokens ?? 0,
        outputTokens: ai._sum.outputTokens ?? 0,
        costUsd: Number(ai._sum.costMicroUsd ?? 0) / 1e6,
      },
      spending: {
        todayUsd: spend.todayMicroUsd / 1e6,
        monthUsd: spend.monthMicroUsd / 1e6,
        dailyLimitUsd: state.settings.dailyBudgetUsd,
        monthlyLimitUsd: state.settings.monthlyBudgetUsd,
      },
    };
  }

  // ---------- Learning from results ----------

  /** Which phrases led to useful posts, leads and salons, and which mostly found the wrong people. */
  async keywords() {
    await this.config.ensureKeywords();
    const { settings } = await this.config.state();
    const [rows, stats] = await Promise.all([
      this.prisma.liKeyword.findMany({
        orderBy: [{ category: 'asc' }, { phrase: 'asc' }],
      }),
      this.prisma.$queryRaw<
        Array<{
          id: string;
          posts: bigint;
          dismissed: bigint;
          leads: bigint;
          qualified: bigint;
          onboarded: bigint;
        }>
      >`
        SELECT k AS id, count(*) AS posts, count(*) FILTER (WHERE s.status = 'DISMISSED') AS dismissed, count(DISTINCT p.id) AS leads,
          count(DISTINCT p.id) FILTER (WHERE p.score >= ${settings.minScore}) AS qualified, count(DISTINCT p.id) FILTER (WHERE p.status = 'ONBOARDED') AS onboarded
        FROM li_signals s CROSS JOIN LATERAL unnest(s."keywordIds") k LEFT JOIN li_prospects p ON p.id = s."prospectId" GROUP BY k`,
    ]);
    const by = new Map(stats.map((s) => [s.id, s]));
    return rows.map((k) => {
      const s = by.get(k.id);
      return {
        id: k.id,
        phrase: k.phrase,
        category: k.category,
        language: k.language,
        status: k.status,
        origin: k.origin,
        reason: k.reason,
        lastSearchedAt: k.lastSearchedAt,
        posts: Number(s?.posts ?? 0),
        dismissed: Number(s?.dismissed ?? 0),
        leads: Number(s?.leads ?? 0),
        qualified: Number(s?.qualified ?? 0),
        onboarded: Number(s?.onboarded ?? 0),
      };
    });
  }

  private async rated(weights: LeadScoreWeights) {
    const f = await this.prisma.liFeedback.findMany({
      orderBy: { createdAt: 'desc' },
      take: 5000,
      distinct: ['prospectId'],
      select: { outcome: true, prospectId: true },
    });
    const rows = await this.prisma.liProspect.findMany({
      where: { id: { in: f.map((x) => x.prospectId) } },
      select: scoreSelect,
    });
    const out = new Map(f.map((x) => [x.prospectId, x.outcome]));
    // The outcome itself must not help the score that is being tested on it.
    return rows.map((r) => ({
      outcome: out.get(r.id)!,
      score: deriveLead({ ...r, feedback: [] }, weights).score,
    }));
  }
  async evaluate(weights: LeadScoreWeights) {
    return LiConfigService.separation(await this.rated(weights));
  }

  async quality() {
    const [rows, models] = await Promise.all([
      this.prisma.liFeedback.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5000,
        distinct: ['prospectId'],
        select: {
          outcome: true,
          score: true,
          ownerStatus: true,
          prospect: {
            select: { sources: true, city: true, intentLevel: true },
          },
        },
      }),
      this.config.scoreModels(),
    ]);
    const good = (o: string) =>
      LEAD_POSITIVE_OUTCOMES.includes(o as LeadOutcome);
    const bad = (o: string) =>
      LEAD_NEGATIVE_OUTCOMES.includes(o as LeadOutcome);
    const group = (key: (r: (typeof rows)[number]) => string[]) => {
      const m = new Map<
        string,
        { total: number; useful: number; notUseful: number }
      >();
      for (const r of rows)
        for (const k of key(r)) {
          const g = m.get(k) ?? { total: 0, useful: 0, notUseful: 0 };
          g.total += 1;
          if (good(r.outcome)) g.useful += 1;
          if (bad(r.outcome)) g.notUseful += 1;
          m.set(k, g);
        }
      return [...m]
        .map(([name, g]) => ({ name, ...g }))
        .sort((a, b) => b.total - a.total);
    };
    const owners = rows.filter((r) =>
      ['VERIFIED_OWNER', 'SELF_DECLARED_OWNER', 'PROBABLE_OWNER'].includes(
        r.ownerStatus,
      ),
    );
    const share = (n: number, of: number) =>
      of ? Math.round((n / of) * 100) : null;
    return {
      outcomes: rows.length,
      usefulPercent: share(
        rows.filter((r) => good(r.outcome)).length,
        rows.length,
      ),
      ownerCorrectPercent: share(
        owners.filter((r) => r.outcome !== 'NOT_SALON_OWNER').length,
        owners.length,
      ),
      contactCorrectPercent: share(
        rows.filter(
          (r) => !['INCORRECT_CONTACT', 'INVALID_BUSINESS'].includes(r.outcome),
        ).length,
        rows.length,
      ),
      onboardedPercent: share(
        rows.filter((r) => r.outcome === 'ONBOARDED').length,
        rows.length,
      ),
      byOutcome: group((r) => [r.outcome]),
      bySource: group((r) =>
        r.prospect.sources.map(
          (s) => LEAD_SOURCES[s as LeadSource]?.label ?? s,
        ),
      ),
      byCity: group((r) => [r.prospect.city ?? 'Not known']),
      byIntent: group((r) => [
        LEAD_INTENT_LEVELS[
          r.prospect.intentLevel as keyof typeof LEAD_INTENT_LEVELS
        ],
      ]),
      models,
    };
  }

  duplicates() {
    const side = {
      select: {
        id: true,
        name: true,
        phone: true,
        addressLine: true,
        locality: true,
        city: true,
        sources: true,
        status: true,
        score: true,
      },
    };
    return this.prisma.liDuplicate.findMany({
      where: { status: 'OPEN' },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 100,
      include: { a: side, b: side },
    });
  }
  history() {
    return this.prisma.liEvent.findMany({
      where: {
        type: {
          in: [
            'SETTINGS',
            'AREA',
            'KEYWORD',
            'PAUSED',
            'RESUMED',
            'RUN',
            'EXPORT',
            'ERASED',
            'SCORING',
            'IMPORT',
            'PLACES_CHECK',
          ],
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }
}
