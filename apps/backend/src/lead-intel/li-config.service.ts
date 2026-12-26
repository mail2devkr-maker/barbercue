import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  LEAD_DEFAULT_SETTINGS,
  LEAD_DEFAULT_WEIGHTS,
  LEAD_KEYWORD_SEEDS,
  LEAD_NEGATIVE_OUTCOMES,
  LEAD_POSITIVE_OUTCOMES,
  leadPhraseLanguage,
  leadSettingsSchema,
  leadWeightsSchema,
  nextLeadRunAt,
  normalizeLeadText,
  type LeadAreaInput,
  type LeadFrequency,
  type LeadKeywordCategory,
  type LeadKeywordRef,
  type LeadOutcome,
  type LeadScoreWeights,
  type LeadSettings,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { addDays, indiaDay, indiaDayStart } from '../growth/growth-support';
import { leadAgentGate, liFail } from './li-support';

type Json = Prisma.InputJsonValue;
/** Fewest outcomes of each kind before two scoring versions can be compared at all. */
export const MIN_OUTCOMES_EACH = 10;

/** Settings, areas, keywords, scoring versions, history and spending limits. */
@Injectable()
export class LiConfigService {
  constructor(private readonly prisma: PrismaService) {}

  event(
    type: string,
    summary: string,
    o: {
      prospectId?: string | null;
      data?: Record<string, unknown>;
      actorUserId?: string | null;
      tx?: Prisma.TransactionClient;
    } = {},
  ) {
    // Summaries and data hold ids and field names only, never contact details.
    return (o.tx ?? this.prisma).liEvent.create({
      data: {
        type,
        summary: summary.slice(0, 500),
        prospectId: o.prospectId ?? null,
        data: o.data as Json | undefined,
        actorUserId: o.actorUserId ?? null,
      },
    });
  }

  // ---------- Settings ----------

  async state(): Promise<{
    settings: LeadSettings;
    paused: boolean;
    pausedReason: string | null;
  }> {
    const row = await this.prisma.liConfig.findUnique({ where: { id: 1 } });
    const saved = (row?.settings ?? {}) as Partial<LeadSettings>;
    // New settings added by a later release get their default; nothing paid is on by default.
    const parsed = leadSettingsSchema.safeParse({
      ...LEAD_DEFAULT_SETTINGS,
      ...saved,
      sources: { ...LEAD_DEFAULT_SETTINGS.sources, ...saved.sources },
    });
    return {
      settings: parsed.success ? parsed.data : LEAD_DEFAULT_SETTINGS,
      paused: row?.paused ?? false,
      pausedReason: row?.pausedReason ?? null,
    };
  }

  async saveSettings(settings: LeadSettings, actorUserId: string) {
    if (settings.dailyBudgetUsd > settings.monthlyBudgetUsd)
      throw liFail(
        'BUDGET',
        'The daily limit cannot be higher than the monthly limit.',
      );
    const before = (await this.state()).settings;
    await this.prisma.liConfig.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        settings: settings,
        updatedByUserId: actorUserId,
      },
      update: {
        settings: settings,
        updatedByUserId: actorUserId,
      },
    });
    const changed = (Object.keys(settings) as Array<keyof LeadSettings>).filter(
      (k) => JSON.stringify(settings[k]) !== JSON.stringify(before[k]),
    );
    await this.event(
      'SETTINGS',
      `Settings changed: ${changed.join(', ') || 'nothing'}`,
      {
        actorUserId,
        data: Object.fromEntries(
          changed.map((k) => [k, { from: before[k], to: settings[k] }]),
        ),
      },
    );
    return this.state();
  }

  async pause(paused: boolean, reason: string | null, actorUserId: string) {
    const settings = (await this.state()).settings as unknown as Json;
    await this.prisma.liConfig.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        settings,
        paused,
        pausedReason: paused ? reason : null,
        updatedByUserId: actorUserId,
      },
      update: {
        paused,
        pausedReason: paused ? reason : null,
        updatedByUserId: actorUserId,
      },
    });
    await this.event(
      paused ? 'PAUSED' : 'RESUMED',
      paused ? 'Agent paused' : 'Agent resumed',
      { actorUserId },
    );
    leadAgentGate.arm();
    return this.state();
  }

  // ---------- Areas ----------

  areas() {
    return this.prisma.liArea.findMany({
      orderBy: [{ enabled: 'desc' }, { priority: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { prospects: true } } },
    });
  }

  async saveArea(id: string | null, a: LeadAreaInput, actorUserId: string) {
    const data = {
      ...a,
      district: a.district || null,
      nextRunAt: a.enabled
        ? nextLeadRunAt(a.frequency, a.hourIst, new Date())
        : null,
    };
    try {
      const row = id
        ? await this.prisma.liArea.update({
            where: { id },
            data: {
              ...data,
              ...((await this.moved(id, a)) ? { sourceState: {} } : {}),
            },
          })
        : await this.prisma.liArea.create({ data });
      await this.event('AREA', `${id ? 'Changed' : 'Added'} area ${row.name}`, {
        actorUserId,
        data: { areaId: row.id },
      });
      leadAgentGate.arm(row.nextRunAt ?? undefined);
      return row;
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw liFail(
          'AREA_EXISTS',
          'An area with this name already exists.',
          HttpStatus.CONFLICT,
        );
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2025'
      )
        throw liFail('NOT_FOUND', 'Area not found.', HttpStatus.NOT_FOUND);
      throw e;
    }
  }
  /** A moved or resized area has to be read again from the start. */
  private async moved(id: string, a: LeadAreaInput) {
    const b = await this.prisma.liArea.findUnique({
      where: { id },
      select: { lat: true, lng: true, radiusKm: true },
    });
    return (
      !!b && (b.lat !== a.lat || b.lng !== a.lng || b.radiusKm !== a.radiusKm)
    );
  }

  /** Next start for enabled areas that have none yet (fresh install, or the scheduler was off). */
  async planAreas(now = new Date()) {
    for (const a of await this.prisma.liArea.findMany({
      where: { enabled: true, nextRunAt: null, frequency: { not: 'MANUAL' } },
    }))
      await this.prisma.liArea.update({
        where: { id: a.id },
        data: {
          nextRunAt: nextLeadRunAt(
            a.frequency as LeadFrequency,
            a.hourIst,
            now,
          ),
        },
      });
  }

  // ---------- Keywords ----------

  /** Copies the starting library in once. Later releases never bring back what an admin removed. */
  async ensureKeywords() {
    if (await this.prisma.liKeyword.findFirst({ select: { id: true } })) return;
    await this.prisma.liKeyword.createMany({
      data: LEAD_KEYWORD_SEEDS.map((k) => ({
        ...k,
        phraseKey: normalizeLeadText(k.phrase).slice(0, 160),
      })),
      skipDuplicates: true,
    });
  }

  async activeKeywords(): Promise<LeadKeywordRef[]> {
    await this.ensureKeywords();
    const rows = await this.prisma.liKeyword.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, phrase: true, category: true },
    });
    return rows.map((r) => ({
      ...r,
      category: r.category as LeadKeywordCategory,
    }));
  }

  async addKeywords(
    phrases: string[],
    category: LeadKeywordCategory,
    actorUserId: string,
  ) {
    await this.ensureKeywords();
    const rows = phrases
      .map((p) => ({
        phrase: p.toLowerCase(),
        phraseKey: normalizeLeadText(p).slice(0, 160),
        category,
        language: leadPhraseLanguage(p.toLowerCase()),
        origin: 'ADMIN',
        updatedByUserId: actorUserId,
      }))
      .filter((r) => r.phraseKey);
    const r = await this.prisma.liKeyword.createMany({
      data: rows,
      skipDuplicates: true,
    });
    await this.event('KEYWORD', `Added ${r.count} keywords`, {
      actorUserId,
      data: { category },
    });
    return { added: r.count, skipped: phrases.length - r.count };
  }

  async setKeyword(id: string, status: string, actorUserId: string) {
    const r = await this.prisma.liKeyword.updateMany({
      where: { id },
      data: { status, updatedByUserId: actorUserId },
    });
    if (!r.count)
      throw liFail('NOT_FOUND', 'Keyword not found.', HttpStatus.NOT_FOUND);
    await this.event('KEYWORD', `Keyword set to ${status.toLowerCase()}`, {
      actorUserId,
      data: { keywordId: id, status },
    });
    return { ok: true };
  }

  // ---------- Spending ----------

  private async spent(from: Date) {
    const [own, model] = await Promise.all([
      this.prisma.liUsage.aggregate({
        _sum: { costMicroUsd: true },
        where: { createdAt: { gte: from } },
      }),
      this.prisma.growthAiUsage.aggregate({
        _sum: { costMicroUsd: true },
        where: { createdAt: { gte: from }, feature: { startsWith: 'lead_' } },
      }),
    ]);
    return (
      Number(own._sum.costMicroUsd ?? 0) + Number(model._sum.costMicroUsd ?? 0)
    );
  }
  async spending() {
    const day = indiaDay();
    const [today, month] = await Promise.all([
      this.spent(indiaDayStart(day)),
      this.spent(indiaDayStart(`${day.slice(0, 7)}-01`)),
    ]);
    return { todayMicroUsd: today, monthMicroUsd: month };
  }
  /** Why a call that costs money may not be made now, or null. */
  async budgetProblem(costMicroUsd: number): Promise<string | null> {
    if (costMicroUsd <= 0) return null;
    const { settings } = await this.state();
    const s = await this.spending();
    if (s.todayMicroUsd + costMicroUsd > settings.dailyBudgetUsd * 1e6)
      return `Today's spending limit (US$${settings.dailyBudgetUsd}) does not allow this.`;
    if (s.monthMicroUsd + costMicroUsd > settings.monthlyBudgetUsd * 1e6)
      return `This month's spending limit (US$${settings.monthlyBudgetUsd}) does not allow this.`;
    return null;
  }
  /** Requests this source may still make today. */
  async requestsLeft(
    source: keyof LeadSettings['sources'],
    settings: LeadSettings,
  ): Promise<number> {
    const used = await this.prisma.liUsage.aggregate({
      _sum: { requests: true },
      where: { source, createdAt: { gte: indiaDayStart(indiaDay()) } },
    });
    return Math.max(
      0,
      settings.sources[source].dailyRequests - (used._sum.requests ?? 0),
    );
  }
  usage(
    source: string,
    m: { requests: number; bytes: number },
    o: {
      runId?: string | null;
      costMicroUsd?: number;
      ok?: boolean;
      rateLimited?: boolean;
    } = {},
  ) {
    if (!m.requests) return Promise.resolve(null);
    return this.prisma.liUsage.create({
      data: {
        source,
        requests: m.requests,
        bytes: BigInt(m.bytes),
        runId: o.runId ?? null,
        costMicroUsd: BigInt(o.costMicroUsd ?? 0),
        ok: o.ok ?? true,
        rateLimited: o.rateLimited ?? false,
      },
    });
  }

  // ---------- Scoring versions ----------

  async activeWeights(): Promise<{
    version: number;
    weights: LeadScoreWeights;
  }> {
    const row = await this.prisma.liScoreModel.findFirst({
      where: { status: 'ACTIVE' },
    });
    const w = leadWeightsSchema.safeParse(row?.weights);
    return {
      version: row?.version ?? 1,
      weights: w.success ? w.data : LEAD_DEFAULT_WEIGHTS,
    };
  }
  scoreModels() {
    return this.prisma.liScoreModel.findMany({
      orderBy: { version: 'desc' },
      take: 20,
    });
  }

  /**
   * How often a lead sales found useful scored above one they did not (0.5 = no better than chance).
   * Scores are recomputed by `score` for the version under test.
   */
  static separation(rows: Array<{ outcome: string; score: number }>): {
    positives: number;
    negatives: number;
    auc: number | null;
  } {
    const pos = rows.filter((r) =>
      LEAD_POSITIVE_OUTCOMES.includes(r.outcome as LeadOutcome),
    );
    const neg = rows.filter((r) =>
      LEAD_NEGATIVE_OUTCOMES.includes(r.outcome as LeadOutcome),
    );
    if (pos.length < MIN_OUTCOMES_EACH || neg.length < MIN_OUTCOMES_EACH)
      return { positives: pos.length, negatives: neg.length, auc: null };
    let wins = 0;
    for (const p of pos)
      for (const n of neg)
        wins += p.score > n.score ? 1 : p.score === n.score ? 0.5 : 0;
    return {
      positives: pos.length,
      negatives: neg.length,
      auc: Math.round((wins / (pos.length * neg.length)) * 1000) / 1000,
    };
  }

  // ---------- Retention ----------

  async purge(now = new Date()): Promise<Record<string, number>> {
    const { settings } = await this.state();
    const old = new Date(
      now.getTime() - settings.rejectedRetentionDays * 86_400_000,
    );
    const signals = await this.prisma.liSignal.deleteMany({
      where: { expiresAt: { lte: now } },
    });
    const evidence = await this.prisma.liEvidence.deleteMany({
      where: { expiresAt: { lte: now } },
    });
    // Rejected leads are forgotten, unless a sales lead or an enquiry still refers to them.
    const rejected = await this.prisma.liProspect.deleteMany({
      where: {
        status: 'REJECTED',
        updatedAt: { lte: old },
        crmLeadId: null,
        inbound: { none: {} },
      },
    });
    const usage = await this.prisma.liUsage.deleteMany({
      where: { createdAt: { lte: new Date(now.getTime() - 400 * 86_400_000) } },
    });
    const runs = await this.prisma.liRun.deleteMany({
      where: {
        finishedAt: { lte: new Date(now.getTime() - 180 * 86_400_000) },
      },
    });
    return {
      signals: signals.count,
      evidence: evidence.count,
      rejected: rejected.count,
      usage: usage.count,
      runs: runs.count,
    };
  }

  static readonly day = { indiaDay, indiaDayStart, addDays };
}
