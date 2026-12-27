import { HttpStatus, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { Prisma, SaCampaign, SaLead } from '@prisma/client';
import type {
  SalesCampaignInput,
  SalesLanguage,
  SalesSettings,
  SalesTemplateInput,
} from '@barbercue/shared';
import { DbDeadlineSchedulerService } from '../common/db-deadline-scheduler/db-deadline-scheduler.service';
import type { CrmActor } from '../crm/crm-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { unsafeClaims } from './engine/guard';
import { SaChannelsService } from './sa-channels.service';
import { SaConfigService } from './sa-config.service';
import { SaJobsService } from './sa-jobs.service';
import { SaLeadsService } from './sa-leads.service';
import { SaOutboxService } from './sa-outbox.service';
import { META_LANGUAGE, fillTemplate, templatePayload } from './sa-render';
import {
  isMobile,
  nextOpen,
  saFail,
  saNotFound,
  salesOn,
  sha256,
} from './sa-support';

const HOUR = 3600_000;

/** Campaigns, templates, first messages, follow-ups and the hourly round. */
@Injectable()
export class SaCampaignsService implements OnModuleInit {
  private readonly logger = new Logger('SalesAgentCampaigns');
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: SaConfigService,
    private readonly jobs: SaJobsService,
    private readonly leads: SaLeadsService,
    private readonly outbox: SaOutboxService,
    private readonly channels: SaChannelsService,
    private readonly scheduler: DbDeadlineSchedulerService,
  ) {}

  onModuleInit() {
    this.jobs.on('ROUND', () => this.round());
    if (!salesOn()) return;
    // The first round of a fresh start is planned a moment later, when the database is awake anyway.
    const t = setTimeout(
      () => void this.planRound().catch(() => undefined),
      15_000,
    );
    t.unref();
    this.scheduler.onSignal((why) => {
      if (why === 'reconcile') void this.planRound().catch(() => undefined);
    });
  }

  // ---------- The hourly round ----------

  /** Hourly in working hours while a campaign runs, otherwise once a day: an idle database can sleep. */
  async planRound(now = new Date()) {
    const { settings: s, mode, stopped } = await this.config.state();
    const busy =
      !stopped &&
      mode !== 'SIMULATION' &&
      (await this.prisma.saCampaign.count({ where: { status: 'RUNNING' } })) >
        0;
    const soon = new Date(Math.floor(now.getTime() / HOUR + 1) * HOUR);
    const at = busy
      ? (nextOpen(soon, s.startHour, s.endHour) ?? soon)
      : (nextOpen(
          new Date(now.getTime() + 24 * HOUR),
          s.startHour,
          s.startHour + 1,
        ) ?? new Date(now.getTime() + 24 * HOUR));
    await this.jobs.add({
      kind: 'ROUND',
      key: `round:${at.toISOString().slice(0, 13)}`,
      payload: {},
      order: 'round',
      runAt: at,
    });
  }
  async round(now = new Date()) {
    const steps: Array<[string, () => Promise<unknown>]> = [
      ['pickup', () => this.leads.pickup(now)],
      ['onboarding', () => this.leads.syncOnboarding(now)],
      [
        'templates',
        () =>
          this.channels.whatsappProblem()
            ? Promise.resolve()
            : this.syncTemplates(),
      ],
      ['campaigns', () => this.watch(now)],
      ['first messages', () => this.firstMessages(now)],
      ['follow-ups', () => this.followUps(now)],
      ['purge', () => this.leads.purge(now)],
    ];
    for (const [name, run] of steps)
      await run().catch((e: unknown) =>
        this.logger.error(
          `Round step "${name}" failed: ${e instanceof Error ? e.message : 'error'}`,
        ),
      );
    await this.planRound(now);
  }

  // ---------- Campaigns ----------

  list = () =>
    this.prisma.saCampaign.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { _count: { select: { leads: true } } },
    });
  async figures(id: string) {
    const c = await this.one(id);
    const sent = (where: Prisma.SaMessageWhereInput = {}) =>
      this.prisma.saMessage.count({
        where: {
          campaignId: id,
          purpose: { in: ['FIRST', 'FOLLOW_UP'] },
          sentAt: { not: null },
          ...where,
        },
      });
    const lead = (where: Prisma.SaLeadWhereInput) =>
      this.prisma.saLead.count({
        where: { campaignId: id, simulated: false, ...where },
      });
    const [
      messages,
      delivered,
      read,
      failed,
      contacted,
      replied,
      interested,
      qualified,
      visits,
      onboarded,
      optedOut,
      spent,
    ] = await Promise.all([
      sent(),
      sent({ status: { in: ['DELIVERED', 'READ'] } }),
      sent({ status: 'READ' }),
      sent({ status: 'FAILED' }),
      lead({ attempts: { gt: 0 } }),
      lead({ attempts: { gt: 0 }, lastInboundAt: { not: null } }),
      lead({ evidence: { some: { factor: 'interest' } } }),
      lead({ readyAt: { not: null } }),
      lead({ crmMeetingId: { not: null } }),
      lead({ onboardedAt: { not: null } }),
      lead({ status: 'OPTED_OUT' }),
      this.config.spent({ campaignId: id }),
    ]);
    const total = Number(
      (
        await this.prisma.saUsage.aggregate({
          _sum: { costMicroUsd: true },
          where: { campaignId: id },
        })
      )._sum.costMicroUsd ?? 0,
    );
    const variants = await this.prisma.saLead.groupBy({
      by: ['variant'],
      where: {
        campaignId: id,
        simulated: false,
        variant: { not: null },
        attempts: { gt: 0 },
      },
      _count: true,
    });
    const byVariant = await Promise.all(
      variants.map(async (v) => ({
        template: v.variant!,
        contacted: v._count,
        replied: await lead({
          variant: v.variant,
          lastInboundAt: { not: null },
        }),
        interested: await lead({
          variant: v.variant,
          evidence: { some: { factor: 'interest' } },
        }),
      })),
    );
    return {
      campaign: c,
      messages,
      delivered,
      read,
      failed,
      contacted,
      replied,
      interested,
      qualified,
      visits,
      onboarded,
      optedOut,
      costMicroUsd: total,
      monthMicroUsd: spent.month,
      byVariant,
    };
  }
  private async one(id: string) {
    const c = await this.prisma.saCampaign.findUnique({ where: { id } });
    if (!c) throw saNotFound('Campaign');
    return c;
  }
  async save(id: string | null, c: SalesCampaignInput, a: CrmActor) {
    const { settings: s } = await this.config.state();
    if (c.channel !== 'WHATSAPP' && c.channel !== 'EMAIL')
      throw saFail(
        'CHANNEL',
        'Campaigns use WhatsApp or email today. Calls and SMS need their own legal clearance first.',
      );
    if (c.budgetUsd > s.monthlyBudgetUsd * 12)
      throw saFail(
        'BUDGET',
        'The campaign budget is far above the monthly limit.',
      );
    const data = {
      ...c,
      startsAt: new Date(c.startsAt),
      endsAt: new Date(c.endsAt),
    };
    if (id) {
      const r = await this.prisma.saCampaign.updateMany({
        where: { id, status: 'DRAFT' },
        data,
      });
      if (!r.count)
        throw saFail(
          'CAMPAIGN_LOCKED',
          'Only a draft can be changed.',
          HttpStatus.CONFLICT,
        );
    } else
      id = (
        await this.prisma.saCampaign.create({
          data: { ...data, createdByUserId: a.userId },
        })
      ).id;
    await this.config.event('CAMPAIGN', `Campaign "${c.name}" saved`, {
      actorUserId: a.userId,
      data: { id },
    });
    return this.preview(id);
  }
  private filter(c: SaCampaign): Prisma.SaLeadWhereInput {
    const some = (v: string[]) => ({ in: v, mode: 'insensitive' as const });
    return {
      simulated: false,
      status: 'ELIGIBLE',
      attempts: 0,
      campaignId: null,
      humanControl: false,
      language: c.language,
      ...(c.cities.length ? { city: some(c.cities) } : {}),
      ...(c.localities.length ? { locality: some(c.localities) } : {}),
      ...(c.categories.length ? { category: { in: c.categories } } : {}),
      consents: {
        some: {
          channel: c.channel,
          withdrawnAt: null,
          expiresAt: { gt: new Date() },
        },
      },
    };
  }
  /** Who would get what. Works in simulation too, and sends nothing. */
  async preview(id: string) {
    const c = await this.one(id);
    const where = this.filter(c);
    const [reach, withoutPermission, rows, templates] = await Promise.all([
      this.prisma.saLead.count({ where }),
      this.prisma.saLead.count({
        where: { ...where, status: 'CONSENT_REQUIRED', consents: undefined },
      }),
      this.prisma.saLead.findMany({
        where,
        orderBy: [{ sourceScore: 'desc' }, { id: 'asc' }],
        take: 5,
      }),
      this.prisma.saTemplate.findMany({
        where: {
          name: { in: [...c.templates, ...c.followUpTemplates] },
          language: c.language,
        },
      }),
    ]);
    const body = (name: string) => templates.find((t) => t.name === name)?.body;
    const examples = rows.map((l) => ({
      lead: l.name,
      city: l.city,
      text: fillTemplate(body(c.templates[0]) ?? '(template missing)', {
        salon: l.name,
        city: l.city,
      }),
    }));
    const problems = [...c.templates, ...c.followUpTemplates].flatMap((n) => {
      const t = templates.find((x) => x.name === n);
      return !t
        ? [`Template "${n}" does not exist in this language`]
        : c.channel === 'WHATSAPP' && t.status !== 'APPROVED'
          ? [`Meta has not approved "${n}" yet`]
          : t.category !== 'MARKETING'
            ? [`"${n}" is not a marketing template`]
            : [];
    });
    return { campaign: c, reach, withoutPermission, examples, problems };
  }
  async act(
    id: string,
    action: 'approve' | 'pause' | 'resume' | 'finish',
    a: CrmActor,
  ) {
    const c = await this.one(id);
    const go = async (
      from: string[],
      to: string,
      extra: Prisma.SaCampaignUpdateManyMutationInput = {},
    ) => {
      const r = await this.prisma.saCampaign.updateMany({
        where: { id, status: { in: from } },
        data: { status: to, statusReason: null, ...extra },
      });
      if (!r.count)
        throw saFail(
          'CAMPAIGN_STATE',
          `This campaign is ${c.status.toLowerCase()}.`,
          HttpStatus.CONFLICT,
        );
      await this.config.event('CAMPAIGN', `Campaign "${c.name}": ${action}`, {
        actorUserId: a.userId,
        data: { id },
      });
    };
    if (action === 'approve' || action === 'resume') {
      const { problems } = await this.preview(id);
      if (problems.length)
        throw saFail(
          'CAMPAIGN_PROBLEMS',
          `${problems.join('. ')}.`,
          HttpStatus.CONFLICT,
          { problems },
        );
      if (c.endsAt <= new Date())
        throw saFail(
          'CAMPAIGN_OVER',
          'The end date has passed.',
          HttpStatus.CONFLICT,
        );
      if (action === 'approve')
        await go(['DRAFT'], 'RUNNING', {
          approvedByUserId: a.userId,
          approvedAt: new Date(),
        });
      else await go(['PAUSED'], 'RUNNING');
      await this.firstMessages();
      await this.planRound();
    } else {
      await go(
        action === 'pause' ? ['RUNNING'] : ['DRAFT', 'RUNNING', 'PAUSED'],
        action === 'pause' ? 'PAUSED' : 'FINISHED',
        { statusReason: action === 'pause' ? 'Paused by a person' : null },
      );
      await this.prisma.saMessage.updateMany({
        where: {
          campaignId: id,
          status: { in: ['QUEUED', 'WAITING'] },
          purpose: { in: ['FIRST', 'FOLLOW_UP'] },
        },
        data: { status: 'CANCELLED', error: 'Campaign stopped' },
      });
    }
    return this.figures(id);
  }

  /** Pauses a campaign that costs too much or annoys people, before Meta or the budget does. */
  async watch(now = new Date()) {
    const { settings: s, mode } = await this.config.state();
    await this.prisma.saCampaign.updateMany({
      where: { status: { in: ['RUNNING', 'PAUSED'] }, endsAt: { lte: now } },
      data: { status: 'FINISHED', statusReason: 'End date reached' },
    });
    const running = await this.prisma.saCampaign.findMany({
      where: { status: 'RUNNING' },
    });
    if (!running.length) return;
    const bad =
      mode !== 'SIMULATION' && !this.channels.whatsappProblem()
        ? (
            await this.channels
              .wa!.phone(this.channels.creds())
              .catch(() => null)
          )?.quality === 'RED'
        : false;
    for (const c of running) {
      const f = await this.figures(c.id);
      const why =
        bad && c.channel === 'WHATSAPP'
          ? 'Meta rates the sales number as low quality'
          : f.costMicroUsd >= c.budgetUsd * 1e6 && f.messages > 0
            ? 'The budget is used'
            : f.contacted >= 40 && f.optedOut / f.contacted > 0.05
              ? 'More than 5% of the owners asked us to stop'
              : f.messages >= 40 && f.failed / f.messages > 0.2
                ? 'More than 20% of the messages failed'
                : s.maxCostPerQualifiedUsd > 0 &&
                    f.costMicroUsd >
                      s.maxCostPerQualifiedUsd * 1e6 * Math.max(1, f.qualified)
                  ? 'The cost per sales-ready lead is above the limit'
                  : s.maxCostPerOnboardingUsd > 0 &&
                      f.costMicroUsd >
                        s.maxCostPerOnboardingUsd *
                          1e6 *
                          Math.max(1, f.onboarded)
                    ? 'The cost per onboarded salon is above the limit'
                    : null;
      if (!why) continue;
      await this.prisma.saCampaign.updateMany({
        where: { id: c.id, status: 'RUNNING' },
        data: { status: 'PAUSED', statusReason: why },
      });
      await this.prisma.saMessage.updateMany({
        where: {
          campaignId: c.id,
          status: { in: ['QUEUED', 'WAITING'] },
          purpose: { in: ['FIRST', 'FOLLOW_UP'] },
        },
        data: { status: 'CANCELLED', error: why },
      });
      await this.config.event(
        'CAMPAIGN_PAUSED',
        `"${c.name}" paused by itself: ${why}`,
        { data: { id: c.id } },
      );
    }
  }

  // ---------- Messages ----------

  private pick(names: string[], leadId: string, s: SalesSettings) {
    // The same lead always gets the same version, so a test compares like with like.
    return s.features.abTesting && names.length > 1
      ? names[parseInt(sha256(leadId).slice(0, 8), 16) % names.length]
      : names[0];
  }
  private async outreach(
    lead: SaLead,
    c: SaCampaign,
    name: string,
    purpose: 'FIRST' | 'FOLLOW_UP',
  ): Promise<boolean> {
    const t = await this.prisma.saTemplate.findUnique({
      where: { name_language: { name, language: c.language } },
    });
    if (!t || unsafeClaims(t.body).length) return false;
    const v = { salon: lead.name, city: lead.city };
    await this.outbox.queue(lead, {
      channel: c.channel as never,
      purpose,
      text: fillTemplate(t.body, v),
      payload:
        c.channel === 'WHATSAPP'
          ? templatePayload(t.name, c.language as SalesLanguage, t.body, v)
          : null,
      kind: 'template',
      template: t.name,
      campaignId: c.id,
      act: purpose,
    });
    return true;
  }
  async firstMessages(now = new Date()): Promise<number> {
    const { settings: s, mode, stopped } = await this.config.state();
    if (stopped || mode === 'SIMULATION' || !s.features.master) return 0;
    let n = 0;
    for (const c of await this.prisma.saCampaign.findMany({
      where: { status: 'RUNNING', startsAt: { lte: now }, endsAt: { gt: now } },
    })) {
      const waiting = await this.prisma.saMessage.count({
        where: {
          campaignId: c.id,
          status: { in: ['QUEUED', 'WAITING'] },
          purpose: 'FIRST',
        },
      });
      const room = Math.min(c.dailyLimit, s.dailyFirstMessages) - waiting;
      if (room <= 0) continue;
      const rows = await this.prisma.saLead.findMany({
        where: {
          ...this.filter(c),
          ...(s.pausedCities.length
            ? { NOT: { city: { in: s.pausedCities, mode: 'insensitive' } } }
            : {}),
        },
        orderBy: [{ sourceScore: 'desc' }, { id: 'asc' }],
        take: room,
      });
      for (const l of rows) {
        if (!isMobile(l.phone) && c.channel === 'WHATSAPP') continue;
        const template = this.pick(c.templates, l.id, s);
        // Taking the lead is one atomic step: two campaigns or two servers cannot both write to it.
        const mine = await this.prisma.saLead.updateMany({
          where: {
            id: l.id,
            campaignId: null,
            attempts: 0,
            status: 'ELIGIBLE',
          },
          data: { campaignId: c.id, variant: template },
        });
        if (
          mine.count &&
          (await this.outreach(
            { ...l, campaignId: c.id },
            c,
            template,
            'FIRST',
          ))
        )
          n++;
      }
    }
    return n;
  }
  async followUps(now = new Date()): Promise<number> {
    const { settings: s, mode, stopped } = await this.config.state();
    if (
      stopped ||
      mode === 'SIMULATION' ||
      !s.features.master ||
      !s.features.followUps
    )
      return 0;
    const rows = await this.prisma.saLead.findMany({
      where: {
        simulated: false,
        humanControl: false,
        nextFollowUpAt: { lte: now },
        status: { in: ['ELIGIBLE', 'IN_CONVERSATION', 'OWNER_UNAVAILABLE'] },
        attempts: { lt: s.maxAttempts },
      },
      include: { campaign: true },
      orderBy: { nextFollowUpAt: 'asc' },
      take: 200,
    });
    let n = 0;
    for (const { campaign: c, ...l } of rows) {
      const mine = await this.prisma.saLead.updateMany({
        where: { id: l.id, nextFollowUpAt: l.nextFollowUpAt },
        data: { nextFollowUpAt: null },
      });
      if (!mine.count || c?.status !== 'RUNNING' || !c.followUpTemplates.length)
        continue;
      const name =
        c.followUpTemplates[
          Math.min(Math.max(0, l.attempts - 1), c.followUpTemplates.length - 1)
        ];
      if (await this.outreach(l, c, name, 'FOLLOW_UP')) n++;
    }
    return n;
  }

  // ---------- Templates ----------

  templates = () =>
    this.prisma.saTemplate.findMany({
      orderBy: [{ name: 'asc' }, { language: 'asc' }],
    });
  async addTemplate(t: SalesTemplateInput, actorUserId: string) {
    const bad = unsafeClaims(t.body);
    if (bad.length)
      throw saFail('TEMPLATE', `This text contains ${bad.join(', ')}.`);
    if (!/fastque/i.test(t.body))
      throw saFail('TEMPLATE', 'Say that the message is from FastQue.');
    if (/\{\{[3-9]\d*\}\}/.test(t.body))
      throw saFail('TEMPLATE', 'Use only {{1}} (salon name) and {{2}} (city).');
    try {
      const row = await this.prisma.saTemplate.create({
        data: { ...t, category: 'MARKETING' },
      });
      await this.config.event(
        'TEMPLATE',
        `Template "${t.name}" (${t.language}) added`,
        { actorUserId },
      );
      return row;
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002')
        throw saFail(
          'TEMPLATE_EXISTS',
          'This template exists already.',
          HttpStatus.CONFLICT,
        );
      throw e;
    }
  }
  /** Meta decides. The text itself is submitted in WhatsApp Manager; here only its state is read. */
  async syncTemplates() {
    const problem = this.channels.whatsappProblem();
    if (problem) throw saFail('WHATSAPP', `${problem}.`, HttpStatus.CONFLICT);
    const remote = await this.channels.wa!.templates(this.channels.creds());
    const own = await this.templates();
    for (const t of own) {
      const r = remote.find(
        (x) =>
          x.name === t.name &&
          x.language === META_LANGUAGE[t.language as SalesLanguage],
      );
      await this.prisma.saTemplate.update({
        where: { id: t.id },
        data: {
          status: r?.status ?? 'NOT_SUBMITTED',
          category: r?.category ?? 'MARKETING',
          checkedAt: new Date(),
        },
      });
    }
    return this.templates();
  }
}
