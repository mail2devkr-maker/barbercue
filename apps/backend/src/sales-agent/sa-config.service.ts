import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  SALES_DEFAULT_SETTINGS,
  SUBSCRIPTION_TRIAL_DAYS,
  salesPlaybookSchema,
  salesSettingsSchema,
  type SalesMode,
  type SalesPlaybook,
  type SalesSettings,
} from '@barbercue/shared';
import type { CrmActor } from '../crm/crm-access.service';
import { indiaDay, indiaDayStart } from '../growth/growth-support';
import { PrismaService } from '../prisma/prisma.service';
import { PLAYBOOK_SEED } from './engine/playbook-seed';
import type { Evaluation } from './engine/simulate';
import { json, saFail, salesLive } from './sa-support';

export interface SaState {
  settings: SalesSettings;
  mode: SalesMode;
  stopped: boolean;
  stoppedReason: string | null;
  adminUserId: string | null;
}
export interface Spend {
  today: number;
  month: number;
}

/** Settings, mode, the stop button, history, prices and spending. Always read fresh: a switch works at once. */
@Injectable()
export class SaConfigService {
  constructor(private readonly prisma: PrismaService) {}

  async state(): Promise<SaState> {
    const row = await this.prisma.saConfig.findUnique({ where: { id: 1 } });
    const saved = (row?.settings ?? {}) as Partial<SalesSettings>;
    const parsed = salesSettingsSchema.safeParse({
      ...SALES_DEFAULT_SETTINGS,
      ...saved,
      features: { ...SALES_DEFAULT_SETTINGS.features, ...saved.features },
      channels: { ...SALES_DEFAULT_SETTINGS.channels, ...saved.channels },
      assignment: { ...SALES_DEFAULT_SETTINGS.assignment, ...saved.assignment },
    });
    // Unreadable settings must fail closed: nothing runs until an admin saves them again.
    const settings = parsed.success
      ? parsed.data
      : {
          ...SALES_DEFAULT_SETTINGS,
          features: { ...SALES_DEFAULT_SETTINGS.features, master: false },
        };
    // Switching the server flag off is enough to be back in simulation.
    const wanted = salesLive()
      ? ((row?.mode ?? 'SIMULATION') as SalesMode)
      : 'SIMULATION';
    // "Fully autonomous campaigns" switched off: outreach needs a person's approval again, at once.
    const mode =
      wanted === 'AUTONOMOUS' && !settings.features.autonomous
        ? 'APPROVAL'
        : wanted;
    return {
      settings,
      mode,
      stopped: row?.stopped ?? false,
      stoppedReason: row?.stoppedReason ?? null,
      adminUserId: row?.updatedByUserId ?? null,
    };
  }

  event(
    type: string,
    summary: string,
    o: {
      leadId?: string | null;
      data?: unknown;
      actorUserId?: string | null;
      tx?: Prisma.TransactionClient;
    } = {},
  ) {
    return (o.tx ?? this.prisma).saEvent.create({
      data: {
        type,
        summary: summary.slice(0, 500),
        leadId: o.leadId ?? null,
        data: o.data === undefined ? undefined : json(o.data),
        actorUserId: o.actorUserId ?? null,
      },
    });
  }

  private write(
    actorUserId: string,
    data: Omit<Prisma.SaConfigUncheckedUpdateInput, 'settings'> & {
      settings?: SalesSettings;
    },
  ) {
    const settings =
      data.settings === undefined ? undefined : json(data.settings);
    return this.prisma.saConfig.upsert({
      where: { id: 1 },
      create: {
        ...(data as Prisma.SaConfigUncheckedCreateInput),
        id: 1,
        settings: settings ?? json(SALES_DEFAULT_SETTINGS),
        updatedByUserId: actorUserId,
      },
      update: {
        ...data,
        ...(settings === undefined ? { settings: undefined } : { settings }),
        updatedByUserId: actorUserId,
      },
    });
  }

  async save(settings: SalesSettings, actorUserId: string) {
    const before = (await this.state()).settings;
    const changed: Record<string, unknown> = {};
    for (const k of Object.keys(settings) as Array<keyof SalesSettings>)
      if (JSON.stringify(settings[k]) !== JSON.stringify(before[k]))
        changed[k] = { from: before[k], to: settings[k] };
    await this.write(actorUserId, { settings });
    await this.event(
      'SETTINGS',
      `Settings changed: ${Object.keys(changed).join(', ') || 'nothing'}`,
      { actorUserId, data: changed },
    );
    return this.state();
  }

  /** Everything that must be true before a real owner can be written to. */
  async goLive(
    whatsappReady: string | null,
  ): Promise<Array<{ key: string; ok: boolean; text: string }>> {
    const { settings: s } = await this.state();
    const pb = await this.prisma.saPlaybook.findFirst({
      where: { status: 'PUBLISHED' },
    });
    const ev = pb?.evaluation as unknown as Evaluation | null;
    return [
      {
        key: 'server',
        ok: salesLive(),
        text: 'Live use is allowed on the server (SALES_AGENT_LIVE_ENABLED)',
      },
      {
        key: 'whatsapp',
        ok: whatsappReady === null,
        text: `The sales WhatsApp number is connected (${whatsappReady?.match(/\((.+)\)/)?.[1] ?? 'SALES_WA_*'})`,
      },
      {
        key: 'stopList',
        ok: (process.env.CONTACT_LEDGER_HASH_KEY ?? '').length >= 16,
        text: 'The do-not-contact list works (CONTACT_LEDGER_HASH_KEY)',
      },
      {
        key: 'playbook',
        ok: !!pb && ev?.passedGate === true,
        text: 'A published playbook passed the practice test (200 or more conversations)',
      },
      {
        key: 'price',
        ok: s.whatsappMarketingUsd !== null,
        text: 'The price Meta charges per marketing message is entered, so limits can work',
      },
      {
        key: 'budget',
        ok: s.dailyBudgetUsd > 0 && s.monthlyBudgetUsd > 0,
        text: 'Daily and monthly spending limits are set',
      },
    ];
  }

  async setMode(mode: SalesMode, a: CrmActor, whatsappReady: string | null) {
    const { settings } = await this.state();
    if (mode !== 'SIMULATION') {
      const missing = (await this.goLive(whatsappReady)).filter((c) => !c.ok);
      if (missing.length)
        throw saFail(
          'NOT_READY',
          `Not yet: ${missing.map((m) => m.text).join('; ')}.`,
          HttpStatus.CONFLICT,
          { missing },
        );
      if (mode === 'AUTONOMOUS' && !settings.features.autonomous)
        throw saFail(
          'NOT_READY',
          'Switch on "Fully autonomous campaigns" first.',
          HttpStatus.CONFLICT,
        );
    }
    await this.write(a.userId, { mode });
    await this.event('MODE', `Mode set to ${mode.toLowerCase()}`, {
      actorUserId: a.userId,
    });
    return this.state();
  }

  /** The red button. Everything waiting to go out is cancelled, not just delayed. */
  async stop(stopped: boolean, reason: string | null, actorUserId: string) {
    // A sales manager may stop the agent, but must not become the admin in whose name it books visits.
    const data = { stopped, stoppedReason: stopped ? reason : null };
    await this.prisma.saConfig.upsert({
      where: { id: 1 },
      create: { id: 1, settings: json(SALES_DEFAULT_SETTINGS), ...data },
      update: data,
    });
    let cancelled = 0;
    if (stopped)
      cancelled = (
        await this.prisma.saMessage.updateMany({
          where: { status: { in: ['QUEUED', 'WAITING'] }, direction: 'OUT' },
          data: { status: 'CANCELLED', error: 'Stopped by an admin' },
        })
      ).count;
    await this.event(
      stopped ? 'STOPPED' : 'STARTED',
      stopped
        ? `Agent stopped, ${cancelled} waiting messages cancelled`
        : 'Agent started again',
      { actorUserId },
    );
    return this.state();
  }

  // ---------- Facts the agent may state ----------

  async plans(): Promise<
    Array<{ name: string; rupees: number; days: number }>
  > {
    const rows = await this.prisma.plan.findMany({
      where: { isActive: true, priceMonthly: { gt: 0 } },
      orderBy: { priceMonthly: 'asc' },
      take: 3,
    });
    return rows.map((p) => ({
      name: p.name,
      rupees: Number(p.priceMonthly),
      days: 30,
    }));
  }
  readonly trialDays = SUBSCRIPTION_TRIAL_DAYS;

  /** The published playbook; before the first release the agent practises with the starting one. */
  async playbook(): Promise<{ version: number; content: SalesPlaybook }> {
    const row = await this.prisma.saPlaybook.findFirst({
      where: { status: 'PUBLISHED' },
    });
    const parsed = row ? salesPlaybookSchema.safeParse(row.content) : null;
    return row && parsed?.success
      ? { version: row.version, content: parsed.data }
      : { version: 0, content: PLAYBOOK_SEED };
  }

  // ---------- Money ----------

  /** Actual and estimated cost together, in millionths of a US dollar: limits use the higher truth. */
  async spent(
    where: Prisma.SaUsageWhereInput = {},
    now = new Date(),
  ): Promise<Spend> {
    const day = indiaDay(now);
    const sum = async (from: Date) =>
      Number(
        (
          await this.prisma.saUsage.aggregate({
            _sum: { costMicroUsd: true },
            where: { ...where, createdAt: { gte: from } },
          })
        )._sum.costMicroUsd ?? 0,
      );
    const [today, month] = await Promise.all([
      sum(indiaDayStart(day)),
      sum(indiaDayStart(`${day.slice(0, 7)}-01`)),
    ]);
    return { today, month };
  }
  async budgetProblem(
    costMicroUsd: number,
    s: SalesSettings,
  ): Promise<string | null> {
    const x = await this.spent();
    if (x.today + costMicroUsd > s.dailyBudgetUsd * 1e6)
      return `Today's spending limit (US$${s.dailyBudgetUsd}) is reached`;
    if (x.month + costMicroUsd > s.monthlyBudgetUsd * 1e6)
      return `This month's spending limit (US$${s.monthlyBudgetUsd}) is reached`;
    return null;
  }
}
