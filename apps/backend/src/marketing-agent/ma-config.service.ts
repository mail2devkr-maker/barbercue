import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  MKT_DEFAULT_SETTINGS,
  mktBrandSchema,
  mktSettingsSchema,
  type MktBrand,
  type MktClaimContext,
  type MktFeature,
  type MktMode,
  type MktSettings,
} from '@barbercue/shared';
import { indiaDay, indiaDayStart } from '../growth/growth-support';
import { PrismaService } from '../prisma/prisma.service';
import { BRAND_SEED } from './engine/cast';
import { json, maConflict, maFail, marketingLive } from './ma-support';

export interface MaState {
  settings: MktSettings;
  mode: MktMode;
  stopped: boolean;
  stoppedReason: string | null;
}
export interface SpendWish {
  kind: 'MODEL' | 'IMAGE' | 'VIDEO' | 'VOICE' | 'AD';
  provider: string;
  model?: string;
  costMicroUsd: number;
  units: number;
  contentId?: string | null;
}
export class BudgetError extends Error {}

/** Settings, mode, the stop button, brand kit, history and money. Read fresh every time: a switch works at once. */
@Injectable()
export class MaConfigService {
  constructor(private readonly prisma: PrismaService) {}

  async state(): Promise<MaState> {
    const row = await this.prisma.mkConfig.findUnique({ where: { id: 1 } });
    const saved = (row?.settings ?? {}) as Partial<MktSettings>;
    const d = MKT_DEFAULT_SETTINGS;
    const parsed = mktSettingsSchema.safeParse({
      ...d,
      ...saved,
      features: { ...d.features, ...saved.features },
      mix: { ...d.mix, ...saved.mix },
      postHour: { ...d.postHour, ...saved.postHour },
      prices: { ...d.prices, ...saved.prices },
    });
    // Unreadable settings fail closed: nothing runs until an admin saves them again.
    const settings = parsed.success
      ? parsed.data
      : { ...d, features: { ...d.features, master: false } };
    return {
      settings,
      mode: marketingLive()
        ? ((row?.mode ?? 'SIMULATION') as MktMode)
        : 'SIMULATION',
      stopped: row?.stopped ?? false,
      stoppedReason: row?.stoppedReason ?? null,
    };
  }
  /** Why this may not run now, or null. Every service, job and retry asks here right before it acts. */
  async blocked(...features: MktFeature[]): Promise<string | null> {
    const s = await this.state();
    if (s.stopped) return 'The marketing agent is stopped';
    const off = (['master', ...features] as MktFeature[]).find(
      (f) => !s.settings.features[f],
    );
    return off ? `Switched off in the settings: ${off}` : null;
  }
  async assertOn(...features: MktFeature[]) {
    const why = await this.blocked(...features);
    if (why) throw maConflict(`${why}.`);
  }

  event(
    type: string,
    summary: string,
    o: {
      refId?: string | null;
      data?: unknown;
      actorUserId?: string | null;
      tx?: Prisma.TransactionClient;
    } = {},
  ) {
    return (o.tx ?? this.prisma).mkEvent.create({
      data: {
        type,
        summary: summary.slice(0, 500),
        refId: o.refId ?? null,
        data: o.data === undefined ? undefined : json(o.data),
        actorUserId: o.actorUserId ?? null,
      },
    });
  }
  private write(
    data: Partial<{
      settings: MktSettings;
      brand: MktBrand;
      mode: MktMode;
      stopped: boolean;
      stoppedReason: string | null;
      updatedByUserId: string;
    }>,
  ) {
    const { settings, brand, ...rest } = data;
    const d = { ...rest, ...(brand ? { brand: json(brand) } : {}) };
    return this.prisma.mkConfig.upsert({
      where: { id: 1 },
      create: { id: 1, settings: json(settings ?? MKT_DEFAULT_SETTINGS), ...d },
      update: { ...d, ...(settings ? { settings: json(settings) } : {}) },
    });
  }
  async save(
    settings: MktSettings,
    actorUserId: string,
    why = 'Settings changed',
  ) {
    const before = (await this.state()).settings;
    const changed: Record<string, unknown> = {};
    for (const k of Object.keys(settings) as Array<keyof MktSettings>)
      if (JSON.stringify(settings[k]) !== JSON.stringify(before[k]))
        changed[k] = { from: before[k], to: settings[k] };
    await this.write({ settings, updatedByUserId: actorUserId });
    await this.event(
      'SETTINGS',
      `${why}: ${Object.keys(changed).join(', ') || 'nothing'}`,
      { actorUserId, data: changed },
    );
    return this.state();
  }

  async brand(): Promise<MktBrand> {
    const row = await this.prisma.mkConfig.findUnique({
      where: { id: 1 },
      select: { brand: true },
    });
    const parsed = mktBrandSchema.safeParse(row?.brand);
    return parsed.success ? parsed.data : BRAND_SEED;
  }
  async saveBrand(brand: MktBrand, actorUserId: string) {
    await this.write({ brand, updatedByUserId: actorUserId });
    await this.event('BRAND', 'Brand Kit changed', {
      actorUserId,
      data: {
        facts: brand.facts.length,
        offers: brand.offers.length,
        whatsapp: !!brand.whatsapp,
      },
    });
    return this.brand();
  }
  /** What a script may claim: approved facts, prices of the live plans, offers that are still valid. */
  async claims(brand?: MktBrand): Promise<MktClaimContext> {
    const b = brand ?? (await this.brand());
    const plans = await this.prisma.plan.findMany({
      where: { isActive: true, priceMonthly: { gt: 0 } },
      select: { priceMonthly: true },
    });
    const now = Date.now();
    return {
      prices: plans.map((p) => Number(p.priceMonthly)),
      offers: b.offers.filter((o) => new Date(o.validUntil).getTime() > now),
      sources: b.facts.map((f) => f.key),
      competitors: b.competitors,
      publicPeople: b.publicPeople,
    };
  }

  async goLive(
    platforms: Array<{ label: string; on: boolean; problem: string | null }>,
  ): Promise<Array<{ key: string; ok: boolean; text: string }>> {
    const { settings: s } = await this.state();
    const ready = platforms.filter((p) => p.on && !p.problem);
    const [passed, brand] = await Promise.all([
      this.prisma.mkContent.count({ where: { state: 'APPROVED' } }),
      this.prisma.mkConfig.findUnique({
        where: { id: 1 },
        select: { brand: true },
      }),
    ]);
    return [
      {
        key: 'server',
        ok: marketingLive(),
        text: 'Live publishing is allowed on the server (MARKETING_AGENT_LIVE_ENABLED)',
      },
      {
        key: 'platform',
        ok: ready.length > 0,
        text: ready.length
          ? `Connected: ${ready.map((p) => p.label).join(', ')}`
          : 'At least one platform is switched on and connected',
      },
      {
        key: 'brand',
        ok: !!brand?.brand,
        text: 'A person has checked and saved the Brand Kit',
      },
      {
        key: 'content',
        ok: passed > 0,
        text: 'At least one video passed the review and was approved by a person',
      },
      {
        key: 'approval',
        ok: s.features.humanApproval || s.features.autonomous,
        text: 'It is clear who approves before publication',
      },
    ];
  }
  async setMode(
    mode: MktMode,
    actorUserId: string,
    checks: Array<{ ok: boolean; text: string }>,
  ) {
    const missing = checks.filter((c) => !c.ok);
    if (mode === 'LIVE' && missing.length)
      throw maFail(
        'NOT_READY',
        `Not yet: ${missing.map((m) => m.text).join('; ')}.`,
        HttpStatus.CONFLICT,
        { missing },
      );
    await this.write({ mode, updatedByUserId: actorUserId });
    await this.event(
      'MODE',
      mode === 'LIVE' ? 'Live publishing switched on' : 'Back to draft mode',
      { actorUserId },
    );
    return this.state();
  }
  /** The red button: nothing starts any more. Planned posts wait; what was being rendered or published is broken off. */
  async stop(stopped: boolean, reason: string | null, actorUserId: string) {
    await this.write({ stopped, stoppedReason: stopped ? reason : null });
    await this.event(
      stopped ? 'STOPPED' : 'STARTED',
      stopped
        ? `Marketing agent stopped${reason ? `: ${reason}` : ''}`
        : 'Marketing agent started again',
      { actorUserId },
    );
    return this.state();
  }

  // ---------- Money ----------

  async spent(
    where: Prisma.MkUsageWhereInput = {},
    now = new Date(),
    tx: Prisma.TransactionClient = this.prisma,
  ) {
    const day = indiaDay(now);
    const sum = async (from: Date) => {
      const r = await tx.mkUsage.aggregate({
        _sum: {
          costMicroUsd: true,
          units: true,
          inputTokens: true,
          outputTokens: true,
        },
        where: { ...where, createdAt: { gte: from } },
      });
      return {
        micro: Number(r._sum.costMicroUsd ?? 0),
        units: r._sum.units ?? 0,
        tokens: (r._sum.inputTokens ?? 0) + (r._sum.outputTokens ?? 0),
      };
    };
    const today = await sum(indiaDayStart(day));
    return { today, month: await sum(indiaDayStart(`${day.slice(0, 7)}-01`)) };
  }
  /** Sets the money aside before a paid call, one at a time, so two jobs cannot both spend the last dollar. */
  async reserve(w: SpendWish): Promise<string> {
    const { settings: s } = await this.state();
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('mk_usage_reserve'))`;
      const all = await this.spent({ kind: { not: 'AD' } }, new Date(), tx);
      if (all.today.micro + w.costMicroUsd > s.dailyBudgetUsd * 1e6)
        throw new BudgetError(
          `Today's limit of US$${s.dailyBudgetUsd} is reached`,
        );
      if (all.month.micro + w.costMicroUsd > s.monthlyBudgetUsd * 1e6)
        throw new BudgetError(
          `This month's limit of US$${s.monthlyBudgetUsd} is reached`,
        );
      const mine = (await this.spent({ kind: w.kind }, new Date(), tx)).today;
      if (w.kind === 'IMAGE' && mine.units + w.units > s.dailyImages)
        throw new BudgetError(
          `Today's limit of ${s.dailyImages} AI pictures is reached`,
        );
      if (w.kind === 'VIDEO' && mine.units + w.units > s.dailyVideoSeconds)
        throw new BudgetError(
          `Today's limit of ${s.dailyVideoSeconds} seconds of AI video is reached`,
        );
      if (
        w.kind === 'VOICE' &&
        mine.micro + w.costMicroUsd > s.dailyNarrationUsd * 1e6
      )
        throw new BudgetError(
          `Today's voice limit of US$${s.dailyNarrationUsd} is reached`,
        );
      if (w.kind === 'MODEL' && mine.tokens >= s.dailyModelTokens)
        throw new BudgetError(
          "Today's limit for the language model is reached",
        );
      return (
        await tx.mkUsage.create({
          data: {
            kind: w.kind,
            provider: w.provider,
            model: w.model,
            contentId: w.contentId ?? null,
            units: w.units,
            costMicroUsd: BigInt(Math.ceil(w.costMicroUsd)),
            reserved: true,
          },
        })
      ).id;
    });
  }
  /** Replaces the reservation by what it really cost. A failed call that was not charged costs nothing. */
  settle(
    id: string,
    r: {
      ok: boolean;
      error?: string;
      costMicroUsd?: number;
      units?: number;
      actual?: boolean;
      inputTokens?: number;
      outputTokens?: number;
    },
  ) {
    return this.prisma.mkUsage.update({
      where: { id },
      data: {
        reserved: false,
        ok: r.ok,
        error: r.error?.slice(0, 160),
        actual: r.actual ?? false,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        units: r.units,
        ...(r.costMicroUsd === undefined
          ? {}
          : { costMicroUsd: BigInt(Math.ceil(r.costMicroUsd)) }),
      },
    });
  }
}
