import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  Prisma,
  type LiInbound,
  type LiProspect,
  type SaLead,
} from '@prisma/client';
import {
  LEAD_CONSENT_VERSION,
  LEAD_NEEDS,
  SALES_CLOSED,
  certifySales,
  leadPhone,
  scoreSales,
  type LeadBusinessCategory,
  type LeadNeed,
  type SalesChannel,
  type SalesConsentInput,
  type SalesEvidence,
  type SalesFactor,
  type SalesLeadQuery,
  type SalesSegment,
  type SalesStatus,
} from '@barbercue/shared';
import { suppressionHash } from '../concierge/concierge-support';
import type { CrmActor } from '../crm/crm-access.service';
import { indiaDay, indiaDayStart } from '../growth/growth-support';
import {
  canSuppress,
  suppressionHash as leadHash,
} from '../lead-intel/li-support';
import { PrismaService } from '../prisma/prisma.service';
import { SaConfigService } from './sa-config.service';
import {
  clean,
  isMobile,
  json,
  publicSite,
  saFail,
  saNotFound,
  sha256,
} from './sa-support';
import { randomBytes } from 'crypto';

/** CRM leads nobody is working on any more. */
const CRM_DONE = [
  'LOST',
  'REJECTED',
  'DUPLICATE',
  'INVALID_CONTACT',
  'ONBOARDED',
  'APPROVED',
];
type Db = Prisma.TransactionClient | PrismaService;
export const segmentOf = (p: {
  category: string;
  branches: number | null;
  reviewCount?: number | null;
}): SalesSegment => {
  if ((p.branches ?? 1) > 1) return 'MULTI_BRANCH';
  const by: Partial<Record<LeadBusinessCategory, SalesSegment>> = {
    SPA: 'SPA',
    BARBER: 'SMALL_BARBER',
    BEAUTY_SALON: 'PARLOUR',
    NAIL_SALON: 'PARLOUR',
    MAKEUP_ARTIST: 'PARLOUR',
  };
  return (
    by[p.category as LeadBusinessCategory] ??
    ((p.reviewCount ?? 0) >= 200 ? 'PREMIUM' : 'MEDIUM')
  );
};

/** Leads of the sales agent: taking them over from Lead Intelligence, permission, stop requests, points. */
@Injectable()
export class SaLeadsService {
  private readonly logger = new Logger('SalesAgentLeads');
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: SaConfigService,
  ) {}

  // ---------- Checks ----------

  async suppressed(phone: string | null): Promise<boolean> {
    if (!phone) return false;
    const h = suppressionHash(phone);
    if (
      h &&
      (await this.prisma.contactSuppression.findUnique({
        where: { phoneHash: h },
      }))
    )
      return true;
    return (
      canSuppress() &&
      !!(await this.prisma.liSuppression.findUnique({
        where: { keyHash: leadHash('phone', phone) },
      }))
    );
  }
  /** A salon on FastQue with this number, on the shop or on its owner's account. */
  async salonByPhone(phone: string | null) {
    if (!phone) return null;
    const ten = phone.slice(-10);
    const rows = await this.prisma.salon.findMany({
      where: {
        deletedAt: null,
        OR: [{ phone: { endsWith: ten } }, { owner: { phone } }],
      },
      select: { id: true, status: true, ownerUserId: true },
      take: 5,
    });
    return rows.find((r) => r.status === 'ACTIVE') ?? rows[0] ?? null;
  }
  crmByPhone(phone: string | null) {
    if (!phone) return Promise.resolve(null);
    const ten = phone.slice(-10);
    return this.prisma.employeeCrmLead.findFirst({
      where: {
        OR: [
          { phone: { endsWith: ten } },
          { alternatePhone: { endsWith: ten } },
          { whatsappPhone: { endsWith: ten } },
        ],
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        status: true,
        employeeProfileId: true,
        onboardedSalonId: true,
      },
    });
  }
  activeConsent(
    leadId: string,
    channel: SalesChannel,
    now = new Date(),
    db: Db = this.prisma,
  ) {
    return db.saConsent.findFirst({
      where: {
        leadId,
        channel,
        withdrawnAt: null,
        expiresAt: { gt: now },
        capturedAt: { lte: now },
      },
      orderBy: { capturedAt: 'desc' },
    });
  }

  // ---------- Taking over from Lead Intelligence ----------

  /** Reads qualified prospects once. Running it again changes nothing for a prospect already taken. */
  async pickup(
    now = new Date(),
    byHand = false,
  ): Promise<Record<string, number>> {
    const { settings: s, stopped } = await this.config.state();
    const out: Record<string, number> = {};
    if (
      stopped ||
      !s.features.master ||
      !s.features.leadIntegration ||
      (!byHand && !s.features.autoPickup)
    )
      return out;
    const today = await this.prisma.saLead.count({
      where: {
        simulated: false,
        prospectId: { not: null },
        createdAt: { gte: indiaDayStart(indiaDay(now)) },
      },
    });
    const room = s.dailyNewLeads - today;
    if (room <= 0) return out;
    const rows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT p."id" FROM "li_prospects" p
      WHERE p."status" IN ('NEW', 'REVIEWED', 'IN_CRM') AND p."category" NOT IN ('SUPPLIER', 'OTHER') AND p."operatingStatus" <> 'CLOSED'
        AND (p."score" >= ${s.minLeadScore} OR EXISTS (SELECT 1 FROM "li_inbound" i WHERE i."prospectId" = p."id"))
        AND NOT EXISTS (SELECT 1 FROM "sa_leads" l WHERE l."prospectId" = p."id")
        AND NOT EXISTS (SELECT 1 FROM "sr_listings" r WHERE r."prospectId" = p."id" AND r."teamOnly")
      ORDER BY p."score" DESC, p."fit" DESC, p."id" LIMIT ${room}`);
    for (const { id } of rows) {
      const status = await this.take(id, now).catch((e: unknown) => {
        this.logger.warn(
          `Prospect ${id} not taken: ${e instanceof Error ? e.name : 'error'}`,
        );
        return 'FAILED';
      });
      out[status] = (out[status] ?? 0) + 1;
    }
    if (rows.length)
      await this.config.event(
        'PICKUP',
        `Took ${rows.length} leads from Lead Intelligence`,
        { data: out },
      );
    return out;
  }

  private async take(prospectId: string, now: Date): Promise<string> {
    const p = await this.prisma.liProspect.findUniqueOrThrow({
      where: { id: prospectId },
      include: { inbound: { orderBy: { consentAt: 'desc' }, take: 5 } },
    });
    const own = this.ownRequest(p.inbound, p.phone);
    const phone = own?.phone ?? leadPhone(p.phone);
    const [salon, crm, stop, twin] = await Promise.all([
      this.salonByPhone(phone),
      p.crmLeadId
        ? this.prisma.employeeCrmLead.findUnique({
            where: { id: p.crmLeadId },
            select: {
              id: true,
              status: true,
              employeeProfileId: true,
              onboardedSalonId: true,
            },
          })
        : this.crmByPhone(phone),
      this.suppressed(phone),
      phone
        ? this.prisma.saLead.findFirst({
            where: { phone, simulated: false, status: { not: 'DUPLICATE' } },
            select: { id: true },
          })
        : null,
    ]);
    const { settings: s } = await this.config.state();
    const until = own ? addMonths(own.at, s.consentMonths) : null;
    const permitted = !!until && until > now;
    let status: SalesStatus = permitted ? 'ELIGIBLE' : 'CONSENT_REQUIRED';
    let reason: string | null = permitted
      ? null
      : 'No proof that this salon agreed to be contacted';
    let person = false;
    const set = (st: SalesStatus, why: string) => {
      status = st;
      reason = why;
    };
    // The strongest reason wins; a stop request beats everything.
    if (!isMobile(phone)) set('INVALID_CONTACT', 'No Indian mobile number');
    if (crm && !CRM_DONE.includes(crm.status)) {
      set('WITH_PERSON', 'A salesperson already works with this salon');
      person = true;
    }
    if (crm?.status === 'LOST') set('REJECTED', 'Said no to sales before');
    if (
      crm?.onboardedSalonId ||
      crm?.status === 'ONBOARDED' ||
      salon ||
      p.matchedSalonId ||
      p.status === 'ONBOARDED'
    )
      set('ALREADY_ONBOARDED', 'Already on FastQue');
    if (stop) set('OPTED_OUT', 'On the do-not-contact list');
    if (twin) set('DUPLICATE', 'Another lead has the same number');
    const free =
      !twin &&
      crm &&
      !(await this.prisma.saLead.findUnique({
        where: { crmLeadId: crm.id },
        select: { id: true },
      }));
    const { score } = p;
    const lead = await this.prisma.saLead.create({
      data: {
        prospectId: p.id,
        crmLeadId: free ? crm.id : null,
        salonId: salon?.id ?? p.matchedSalonId,
        name: p.name,
        ownerName: own?.ownerName ?? p.ownerName,
        phone,
        email: p.email,
        category: p.category,
        segment: segmentOf(p),
        city: p.city,
        locality: p.locality,
        addressLine: p.addressLine,
        lat: p.lat,
        lng: p.lng,
        source: p.sources[0] ?? 'MANUAL',
        sourceScore: score,
        language: await this.languageFor(p.city),
        status,
        statusReason: reason,
        humanControl: person,
        assignedEmployeeId: person ? crm!.employeeProfileId : null,
        assignedAt: person ? now : null,
        research: s.features.research ? json(this.research(p)) : {},
      },
    });
    if (own && permitted)
      await this.prisma.saConsent.createMany({
        data: [
          {
            leadId: lead.id,
            channel: 'WHATSAPP',
            method: 'ENQUIRY',
            wording: own.text,
            version: own.version,
            capturedAt: own.at,
            expiresAt: until,
          },
        ],
        skipDuplicates: true,
      });
    await this.config.event(
      'TAKEN',
      `Taken from Lead Intelligence: ${status}`,
      { leadId: lead.id },
    );
    return status;
  }
  /**
   * Only FastQue's own enquiry form counts as permission: its text says FastQue may contact the owner on
   * that number. Ad forms with other wording, public listings and imported lists never do.
   */
  private ownRequest(rows: LiInbound[], known: string | null) {
    for (const i of rows) {
      const f = (i.fields ?? {}) as Record<string, unknown>;
      const phone = leadPhone(typeof f.phone === 'string' ? f.phone : known);
      if (
        i.source === 'ENQUIRY' &&
        i.consentVersion >= LEAD_CONSENT_VERSION &&
        isMobile(phone)
      )
        return {
          phone,
          at: i.consentAt,
          text: i.consentText,
          version: i.consentVersion,
          ownerName:
            typeof f.ownerName === 'string' ? clean(f.ownerName, 120) : null,
        };
    }
    return null;
  }
  private async languageFor(city: string | null) {
    const { content } = await this.config.playbook();
    return (
      content.regions.find((r) => r.city.toLowerCase() === city?.toLowerCase())
        ?.language ?? 'hinglish'
    );
  }
  /** Facts with their source, and just as important: what nobody knows yet. */
  private research(p: LiProspect) {
    const facts: Record<string, string | number | boolean> = {};
    const unknown: string[] = [];
    const put = (
      label: string,
      v: string | number | boolean | null | undefined,
    ) =>
      v === null || v === undefined || v === ''
        ? unknown.push(label)
        : (facts[label] = v);
    put('Rating', p.rating);
    put('Reviews', p.reviewCount);
    put('Branches', p.branches);
    put('Online booking', p.onlineBooking);
    put('Software today', p.existingSoftware);
    put('Website', p.website);
    put('Open since', p.openedOn?.toISOString().slice(0, 10));
    put('Decision-maker', p.ownerName);
    const needs = p.needs.filter((n): n is LeadNeed => n in LEAD_NEEDS);
    return {
      facts,
      unknown,
      sources: p.sources,
      seenNeeds: needs,
      offer: needs
        .filter((n) => LEAD_NEEDS[n].available)
        .map((n) => LEAD_NEEDS[n].feature),
      notAvailable: needs
        .filter((n) => !LEAD_NEEDS[n].available)
        .map((n) => LEAD_NEEDS[n].problem),
      at: new Date().toISOString(),
    };
  }

  /** Someone who wrote to the sales number first. Their message opens the usual 24-hour window. */
  async fromMessage(phone: string, name: string | null): Promise<SaLead> {
    const found = await this.prisma.saLead.findFirst({
      where: { phone, simulated: false, status: { not: 'DUPLICATE' } },
    });
    if (found) return found;
    const [salon, crm, stop] = await Promise.all([
      this.salonByPhone(phone),
      this.crmByPhone(phone),
      this.suppressed(phone),
    ]);
    const open = crm && !CRM_DONE.includes(crm.status);
    const taken =
      crm &&
      (await this.prisma.saLead.findUnique({
        where: { crmLeadId: crm.id },
        select: { id: true },
      }));
    const status: SalesStatus = stop
      ? 'OPTED_OUT'
      : salon
        ? 'ALREADY_ONBOARDED'
        : open
          ? 'WITH_PERSON'
          : 'IN_CONVERSATION';
    try {
      return await this.prisma.saLead.create({
        data: {
          name: clean(name, 200) ?? 'Salon (wrote on WhatsApp)',
          phone,
          category: 'UNISEX_SALON',
          segment: 'SMALL_BARBER',
          source: 'WHATSAPP',
          status,
          salonId: salon?.id,
          crmLeadId: taken ? null : crm?.id,
          humanControl: !!open,
          assignedEmployeeId: open ? crm.employeeProfileId : null,
        },
      });
    } catch (e) {
      const again =
        (e as { code?: string }).code === 'P2002'
          ? await this.prisma.saLead.findFirst({
              where: { phone, simulated: false, status: { not: 'DUPLICATE' } },
            })
          : null;
      if (again) return again;
      throw e;
    }
  }

  // ---------- Permission ----------

  async addConsent(id: string, c: SalesConsentInput, a: CrmActor) {
    const lead = await this.one(id);
    const at = new Date(c.capturedAt);
    const { settings: s } = await this.config.state();
    if (at > new Date())
      throw saFail(
        'CONSENT',
        'The date of the permission cannot be in the future.',
      );
    if (lead.status === 'OPTED_OUT' || (await this.suppressed(lead.phone)))
      throw saFail(
        'OPTED_OUT',
        'This owner asked FastQue to stop. They have to write to us first.',
        HttpStatus.CONFLICT,
      );
    if (!isMobile(lead.phone) && c.channel !== 'EMAIL')
      throw saFail('CONTACT', 'This lead has no Indian mobile number.');
    await this.prisma.$transaction(async (tx) => {
      await tx.saConsent.createMany({
        data: [
          {
            leadId: id,
            channel: c.channel,
            method: c.method,
            wording: c.wording,
            capturedAt: at,
            expiresAt: addMonths(at, s.consentMonths),
            recordedByUserId: a.userId,
          },
        ],
        skipDuplicates: true,
      });
      if (lead.status === 'CONSENT_REQUIRED')
        await tx.saLead.update({
          where: { id },
          data: { status: 'ELIGIBLE', statusReason: null },
        });
      await this.config.event(
        'CONSENT',
        `Permission recorded for ${c.channel} (${c.method.toLowerCase()})`,
        { leadId: id, actorUserId: a.userId, tx },
      );
    });
    return this.detail(id);
  }

  /** Works in every mode, also while the agent is stopped. All leads with this number are closed. */
  async optOut(lead: SaLead, reason: string, actorUserId: string | null) {
    await this.prisma.$transaction(async (tx) => {
      const ids =
        lead.phone && !lead.simulated
          ? (
              await tx.saLead.findMany({
                where: { phone: lead.phone, simulated: false },
                select: { id: true },
              })
            ).map((l) => l.id)
          : [lead.id];
      await tx.saLead.updateMany({
        where: { id: { in: ids } },
        data: {
          status: 'OPTED_OUT',
          statusReason: reason.slice(0, 300),
          nextFollowUpAt: null,
          waitingForPerson: false,
          joinTokenHash: null,
        },
      });
      await tx.saConsent.updateMany({
        where: { leadId: { in: ids }, withdrawnAt: null },
        data: { withdrawnAt: new Date() },
      });
      await tx.saMessage.updateMany({
        where: {
          leadId: { in: ids },
          direction: 'OUT',
          status: { in: ['QUEUED', 'WAITING'] },
        },
        data: { status: 'CANCELLED', error: 'The owner asked us to stop' },
      });
      if (lead.phone && !lead.simulated) {
        const h = suppressionHash(lead.phone);
        // The platform list also stops the calling agent and every other FastQue campaign.
        if (h)
          await tx.contactSuppression.createMany({
            data: [
              { phoneHash: h, reason: 'OPT_OUT', createdByUserId: actorUserId },
            ],
            skipDuplicates: true,
          });
      }
      await this.config.event('OPT_OUT', 'The owner asked us to stop', {
        leadId: lead.id,
        actorUserId,
        tx,
      });
    });
  }

  // ---------- Points ----------

  async evidence(
    leadId: string,
    db: Db = this.prisma,
  ): Promise<SalesEvidence[]> {
    return (await db.saEvidence.findMany({ where: { leadId } })).map((e) => ({
      factor: e.factor as SalesFactor,
      quote: e.quote,
      by: e.by as SalesEvidence['by'],
    }));
  }
  /** The first proof of a kind stays. The score is always worked out again from the proofs. */
  async prove(
    leadId: string,
    proofs: SalesEvidence[],
    o: { messageId?: string; actorUserId?: string } = {},
  ) {
    if (proofs.length)
      await this.prisma.saEvidence.createMany({
        data: proofs.map((p) => ({
          leadId,
          factor: p.factor,
          quote: p.quote.slice(0, 500),
          by: p.by,
          messageId: o.messageId,
          actorUserId: o.actorUserId,
        })),
        skipDuplicates: true,
      });
    const { settings } = await this.config.state();
    const r = scoreSales(await this.evidence(leadId), settings.weights);
    await this.prisma.saLead.update({
      where: { id: leadId },
      data: { score: r.score, band: r.band },
    });
    if (r.score >= 70)
      await this.prisma.saLead.updateMany({
        where: { id: leadId, qualifiedAt: null },
        data: { qualifiedAt: new Date() },
      });
    return r;
  }
  async certify(lead: SaLead, now = new Date()) {
    const [evidence, consent, salon, crm] = await Promise.all([
      this.evidence(lead.id),
      this.activeConsent(lead.id, 'WHATSAPP', now),
      lead.simulated ? null : this.salonByPhone(lead.phone),
      lead.simulated ? null : this.crmByPhone(lead.phone),
    ]);
    const wrote =
      !!lead.lastInboundAt &&
      now.getTime() - lead.lastInboundAt.getTime() < 86_400_000;
    const crmOpen =
      !!crm && crm.id !== lead.crmLeadId && !CRM_DONE.includes(crm.status);
    const stopped =
      lead.status === 'OPTED_OUT' ||
      (!lead.simulated && (await this.suppressed(lead.phone)));
    return certifySales({
      evidence,
      objectionsCaptured: true,
      meetingAt: lead.meetingAt?.toISOString() ?? null,
      permission: !stopped && (!!consent || wrote),
      free: !lead.assignedEmployeeId && !salon && !crmOpen,
      now,
    });
  }

  // ---------- Reading ----------

  async one(id: string): Promise<SaLead> {
    const l = await this.prisma.saLead.findUnique({ where: { id } });
    if (!l) throw saNotFound('Lead');
    return l;
  }
  where(q: SalesLeadQuery): Prisma.SaLeadWhereInput {
    const like = (v: string) => ({ contains: v, mode: 'insensitive' as const });
    return {
      simulated: q.simulated === 'true',
      ...(q.q
        ? {
            OR: [
              { name: like(q.q) },
              { ownerName: like(q.q) },
              { phone: { contains: q.q.replace(/\D/g, '') || '#' } },
            ],
          }
        : {}),
      ...(q.city ? { city: like(q.city) } : {}),
      ...(q.locality ? { locality: like(q.locality) } : {}),
      category: q.category,
      status: q.status,
      band: q.band,
      assignedEmployeeId: q.employeeId,
      campaignId: q.campaignId,
      source: q.source,
      ...(q.minScore !== undefined ? { score: { gte: q.minScore } } : {}),
      ...(q.channel ? { messages: { some: { channel: q.channel } } } : {}),
      ...(q.due
        ? { nextFollowUpAt: { lte: new Date(Date.now() + 86_400_000) } }
        : {}),
      ...(q.interested ? { evidence: { some: { factor: 'interest' } } } : {}),
      ...(q.waiting ? { waitingForPerson: true } : {}),
    };
  }
  async list(q: SalesLeadQuery) {
    const where = this.where(q);
    const orderBy: Prisma.SaLeadOrderByWithRelationInput[] = {
      recent: [{ updatedAt: 'desc' as const }],
      score: [{ score: 'desc' as const }],
      followUp: [
        { nextFollowUpAt: { sort: 'asc' as const, nulls: 'last' as const } },
      ],
      name: [{ name: 'asc' as const }],
    }[q.sort];
    const [total, rows] = await Promise.all([
      this.prisma.saLead.count({ where }),
      this.prisma.saLead.findMany({
        where,
        orderBy: [...orderBy, { id: 'asc' }],
        skip: (q.page - 1) * q.limit,
        take: q.limit,
        include: {
          messages: {
            where: { status: { not: 'CANCELLED' } },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { text: true, direction: true, createdAt: true },
          },
        },
      }),
    ]);
    const names = await this.employeeNames(
      rows.map((r) => r.assignedEmployeeId),
    );
    return {
      total,
      page: q.page,
      limit: q.limit,
      rows: rows.map((r) => ({
        ...r,
        // Not needed in a list, and personal.
        messages: undefined,
        memory: undefined,
        research: undefined,
        brief: undefined,
        joinTokenHash: undefined,
        employee: names.get(r.assignedEmployeeId ?? '') ?? null,
        last: r.messages[0] ?? null,
      })),
    };
  }
  async employeeNames(ids: Array<string | null>) {
    const want = [...new Set(ids.filter((x): x is string => !!x))];
    if (!want.length) return new Map<string, string>();
    return new Map(
      (
        await this.prisma.employeeProfile.findMany({
          where: { id: { in: want } },
          select: { id: true, fullName: true },
        })
      ).map((e) => [e.id, e.fullName]),
    );
  }
  async detail(id: string) {
    const lead = await this.prisma.saLead.findUnique({
      where: { id },
      include: {
        consents: { orderBy: { capturedAt: 'desc' } },
        objections: { orderBy: { createdAt: 'asc' } },
        messages: { orderBy: { createdAt: 'desc' }, take: 200 },
        campaign: { select: { id: true, name: true } },
      },
    });
    if (!lead) throw saNotFound('Lead');
    const { settings } = await this.config.state();
    const [evidence, gate, events, names, usage] = await Promise.all([
      this.evidence(id),
      this.certify(lead),
      this.prisma.saEvent.findMany({
        where: { leadId: id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.employeeNames([lead.assignedEmployeeId]),
      this.prisma.saUsage.aggregate({
        _sum: { costMicroUsd: true },
        where: { leadId: id },
      }),
    ]);
    const { joinTokenHash, ...rest } = lead;
    return {
      ...rest,
      messages: lead.messages.reverse(),
      score: scoreSales(evidence, settings.weights),
      gate,
      events,
      employee: names.get(lead.assignedEmployeeId ?? '') ?? null,
      joinSent: !!joinTokenHash,
      costMicroUsd: Number(usage._sum.costMicroUsd ?? 0),
    };
  }

  // ---------- Joining alone ----------

  /** A personal link. Only its hash is stored; a new link makes the old one useless. */
  async joinLink(lead: SaLead): Promise<string> {
    const token = randomBytes(24).toString('base64url');
    await this.prisma.saLead.update({
      where: { id: lead.id },
      data: {
        joinTokenHash: sha256(token),
        joinExpiresAt: new Date(Date.now() + 14 * 86_400_000),
      },
    });
    await this.config.event('JOIN_LINK', 'Registration link made', {
      leadId: lead.id,
    });
    return `${publicSite()}/join-salon/${token}`;
  }
  private async byToken(token: string) {
    const l = /^[\w-]{20,60}$/.test(token)
      ? await this.prisma.saLead.findUnique({
          where: { joinTokenHash: sha256(token) },
        })
      : null;
    if (!l || !l.joinExpiresAt || l.joinExpiresAt < new Date() || l.simulated)
      throw saNotFound('Link');
    return l;
  }
  async openJoin(token: string) {
    const l = await this.byToken(token);
    if (!l.joinOpenedAt)
      await this.prisma.saLead.update({
        where: { id: l.id },
        data: { joinOpenedAt: new Date() },
      });
    // Whoever holds the link sees only the shop's own public name and city: no phone, no owner name.
    return { salon: l.name, city: l.city };
  }
  async claimJoin(token: string, userId: string) {
    const l = await this.byToken(token);
    if (l.registeredUserId && l.registeredUserId !== userId)
      throw saNotFound('Link');
    if (!l.registeredUserId) {
      await this.prisma.saLead.update({
        where: { id: l.id },
        data: {
          registeredUserId: userId,
          ...(SALES_CLOSED.includes(l.status as SalesStatus)
            ? {}
            : { status: 'ONBOARDING' }),
          nextFollowUpAt: null,
        },
      });
      await this.config.event(
        'REGISTERED',
        'The owner opened a FastQue account with the link',
        { leadId: l.id, actorUserId: userId },
      );
    }
    return { ok: true };
  }
  /** Follows real records only: shop approved = converted, first booking or queue entry = active. */
  async syncOnboarding(now = new Date()) {
    const rows = await this.prisma.saLead.findMany({
      where: {
        simulated: false,
        activatedAt: null,
        status: {
          notIn: [
            'OPTED_OUT',
            'DUPLICATE',
            'ALREADY_ONBOARDED',
            'INVALID_CONTACT',
          ],
        },
        OR: [
          { registeredUserId: { not: null } },
          { crmLeadId: { not: null } },
          {
            status: {
              in: [
                'IN_CONVERSATION',
                'SALES_READY',
                'MEETING_SCHEDULED',
                'ONBOARDING',
                'CONVERTED',
                'WITH_PERSON',
              ],
            },
          },
        ],
      },
      orderBy: { updatedAt: 'desc' },
      take: 300,
    });
    let changed = 0;
    for (const l of rows) {
      const crm = l.crmLeadId
        ? await this.prisma.employeeCrmLead.findUnique({
            where: { id: l.crmLeadId },
            select: { onboardedSalonId: true },
          })
        : null;
      const id = l.salonId ?? crm?.onboardedSalonId;
      const select = { id: true, status: true } as const;
      const salon = id
        ? await this.prisma.salon.findFirst({
            where: { id, deletedAt: null },
            select,
          })
        : ((l.registeredUserId
            ? await this.prisma.salon.findFirst({
                where: { ownerUserId: l.registeredUserId, deletedAt: null },
                orderBy: { createdAt: 'desc' },
                select,
              })
            : null) ?? (await this.salonByPhone(l.phone)));
      if (!salon) continue;
      const live = salon.status === 'ACTIVE';
      const used =
        live &&
        ((await this.prisma.booking.findFirst({
          where: { salonId: salon.id },
          select: { id: true },
        })) ??
          (await this.prisma.queueEntry.findFirst({
            where: { salonId: salon.id },
            select: { id: true },
          })));
      const status: SalesStatus = used
        ? 'ACTIVATED'
        : live
          ? 'CONVERTED'
          : 'ONBOARDING';
      if (status === l.status && l.salonId === salon.id) continue;
      await this.prisma.saLead.update({
        where: { id: l.id },
        data: {
          salonId: salon.id,
          status,
          nextFollowUpAt: null,
          ...(live && !l.onboardedAt ? { onboardedAt: now } : {}),
          ...(used ? { activatedAt: now } : {}),
        },
      });
      await this.config.event(
        status,
        {
          ACTIVATED: 'First booking or queue entry',
          CONVERTED: 'The shop is live on FastQue',
          ONBOARDING: 'The shop is registered and waits for approval',
        }[status],
        { leadId: l.id },
      );
      changed++;
    }
    return changed;
  }

  /** Forgets old chats and closed leads. Stop requests stay on the platform list as a keyed hash. */
  async purge(now = new Date()) {
    const { settings: s } = await this.config.state();
    const old = new Date(now.getTime() - s.retentionDays * 86_400_000);
    const leads = await this.prisma.saLead.deleteMany({
      where: {
        updatedAt: { lt: old },
        status: {
          in: [
            'CONSENT_REQUIRED',
            'REJECTED',
            'OPTED_OUT',
            'INVALID_CONTACT',
            'DUPLICATE',
            'ALREADY_ONBOARDED',
            'LOST',
          ],
        },
      },
    });
    const messages = await this.prisma.saMessage.deleteMany({
      where: { createdAt: { lt: old } },
    });
    const sims = await this.prisma.saLead.deleteMany({
      where: {
        simulated: true,
        updatedAt: { lt: new Date(now.getTime() - 30 * 86_400_000) },
      },
    });
    await this.prisma.saJob.deleteMany({
      where: {
        status: 'DONE',
        doneAt: { lt: new Date(now.getTime() - 30 * 86_400_000) },
      },
    });
    return {
      leads: leads.count,
      messages: messages.count,
      simulated: sims.count,
    };
  }
}
export function addMonths(d: Date, n: number) {
  const x = new Date(d);
  x.setUTCMonth(x.getUTCMonth() + n);
  return x;
}
