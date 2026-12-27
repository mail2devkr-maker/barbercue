import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { Prisma, SaLead } from '@prisma/client';
import {
  CrmLeadSource,
  CrmMeetingMode,
  CrmMeetingStatus,
  LEAD_NEEDS,
  SALES_FACTORS,
  SALES_OUTCOMES,
  leadDistanceKm,
  type LeadNeed,
  type SalesBrief,
  type SalesControlInput,
  type SalesLanguage,
  type SalesOutcomeInput,
  type SalesSegment,
} from '@barbercue/shared';
import { CrmActivityService } from '../crm/crm-activity.service';
import type { CrmActor } from '../crm/crm-access.service';
import { notifyCrm } from '../crm/crm-events';
import { CrmLeadsService } from '../crm/crm-leads.service';
import { PrismaService } from '../prisma/prisma.service';
import { newMemory, type SalesMemory } from './engine/converse';
import { SaConfigService } from './sa-config.service';
import { SaLeadsService } from './sa-leads.service';
import { json, saFail, saNotFound } from './sa-support';

export interface Candidate {
  id: string;
  name: string;
  score: number;
  why: string[];
}
const OPEN: Prisma.EmployeeCrmLeadWhereInput = {
  status: {
    notIn: [
      'ONBOARDED',
      'LOST',
      'REJECTED',
      'DUPLICATE',
      'INVALID_CONTACT',
      'APPROVED',
    ],
  },
};

/** From a proven, agreed visit to a salesperson with a briefing, through the existing CRM. */
@Injectable()
export class SaHandoverService {
  private readonly logger = new Logger('SalesAgentHandover');
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: SaConfigService,
    private readonly leads: SaLeadsService,
    private readonly crmLeads: CrmLeadsService,
    private readonly crmActivity: CrmActivityService,
  ) {}

  /** The admin who last changed the agent's settings is the author of its CRM records. */
  private async admin(): Promise<CrmActor | null> {
    const id = (await this.config.state()).adminUserId;
    if (!id) return null;
    const role = await this.prisma.userRole.findFirst({
      where: {
        userId: id,
        salonId: null,
        role: { in: ['PLATFORM_ADMIN', 'CO_FOUNDER'] },
      },
    });
    return role
      ? {
          userId: id,
          kind: 'ADMIN',
          employeeProfileId: null,
          team: true,
          write: true,
          manage: true,
        }
      : null;
  }

  // ---------- Who goes ----------

  async candidates(lead: SaLead, at: Date | null): Promise<Candidate[]> {
    const { settings: s } = await this.config.state();
    const people = await this.prisma.employeeProfile.findMany({
      where: {
        user: {
          status: 'ACTIVE',
          deletedAt: null,
          roles: { some: { role: 'FIELD_EXECUTIVE' } },
        },
      },
      select: {
        id: true,
        fullName: true,
        territory: true,
        _count: { select: { crmLeads: { where: OPEN } } },
      },
      take: 500,
    });
    const busy = at
      ? new Set(
          (
            await this.prisma.crmMeeting.findMany({
              where: {
                status: 'SCHEDULED',
                startsAt: {
                  gt: new Date(at.getTime() - 90 * 60_000),
                  lt: new Date(at.getTime() + 90 * 60_000),
                },
              },
              select: { employeeProfileId: true },
            })
          ).map((m) => m.employeeProfileId),
        )
      : new Set<string>();
    // Live places are read only when an admin allowed it, only from a running shift, and never stored here.
    const places =
      s.assignment.useLiveLocation && lead.lat !== null && lead.lng !== null
        ? new Map(
            (
              await this.prisma.fieldTrackingSession.findMany({
                where: {
                  endedAt: null,
                  lastMocked: false,
                  lastPointAt: { gte: new Date(Date.now() - 30 * 60_000) },
                },
                select: {
                  employeeProfileId: true,
                  lastLat: true,
                  lastLng: true,
                },
              })
            ).map((x) => [x.employeeProfileId, x]),
          )
        : new Map<string, { lastLat: number | null; lastLng: number | null }>();
    const area = [lead.locality, lead.city]
      .filter((x): x is string => !!x)
      .map((x) => x.toLowerCase());
    const out: Candidate[] = [];
    for (const p of people) {
      const load = p._count.crmLeads;
      if (busy.has(p.id) || load >= s.assignment.maxOpenPerEmployee) continue;
      const why: string[] = [];
      let score = 0;
      const t = p.territory?.toLowerCase() ?? '';
      if (t && area.some((a) => t.includes(a) || a.includes(t))) {
        score +=
          lead.locality && t.includes(lead.locality.toLowerCase()) ? 50 : 35;
        why.push(`Works in ${p.territory}`);
      } else if (t && area.length) {
        score -= 20;
        why.push(`Usually works in ${p.territory}`);
      }
      const at0 = places.get(p.id);
      if (at0?.lastLat != null && at0.lastLng != null) {
        const km = leadDistanceKm(
          at0.lastLat,
          at0.lastLng,
          lead.lat!,
          lead.lng!,
        );
        if (km > s.assignment.maxKm) continue;
        score += Math.round(25 * (1 - km / s.assignment.maxKm));
        why.push(`${km.toFixed(1)} km away now`);
      }
      if (
        s.assignment.specialists[p.id]?.includes(lead.segment as SalesSegment)
      ) {
        score += 15;
        why.push('Knows this kind of salon');
      }
      score += Math.round(20 * (1 - load / s.assignment.maxOpenPerEmployee));
      why.push(
        `${load} open leads`,
        at ? 'Free at that time' : 'No time fixed yet',
      );
      out.push({ id: p.id, name: p.fullName, score, why });
    }
    return out.sort(
      (a, b) => b.score - a.score || a.name.localeCompare(b.name),
    );
  }

  // ---------- Ready ----------

  /** The only automatic way to a visit. All ten conditions are checked again here, from saved proof. */
  async ready(
    leadId: string,
  ): Promise<{ ready: boolean; assigned: boolean; missing: string[] }> {
    const lead = await this.leads.one(leadId);
    const gate = await this.leads.certify(lead);
    if (!gate.ready) {
      await this.toPerson(
        lead,
        'The owner agreed, but a condition for the visit is missing',
      );
      return { ready: false, assigned: false, missing: gate.missing };
    }
    const first = await this.prisma.saLead.updateMany({
      where: { id: leadId, readyAt: null },
      data: {
        status: 'SALES_READY',
        readyAt: new Date(),
        nextFollowUpAt: null,
        statusReason: null,
      },
    });
    if (first.count)
      await this.config.event(
        'SALES_READY',
        'All ten conditions for a visit hold',
        { leadId },
      );
    const { settings } = await this.config.state();
    if (lead.simulated) {
      await this.prisma.saLead.update({
        where: { id: leadId },
        data: { brief: json(await this.brief(lead)) },
      });
      return { ready: true, assigned: false, missing: [] };
    }
    if (!settings.features.assignment) {
      await this.waiting(lead, 'Sales-ready: please assign a salesperson');
      return { ready: true, assigned: false, missing: [] };
    }
    const best = (await this.candidates(lead, lead.meetingAt))[0];
    const assigned =
      !!best && (await this.assign(leadId, best.id, null, best.why));
    if (!assigned)
      await this.waiting(lead, 'Sales-ready, but nobody is free at that time');
    return { ready: true, assigned, missing: [] };
  }

  /** Creates or takes over the CRM lead, books the meeting and briefs the employee. False when it is already somebody's. */
  async assign(
    leadId: string,
    employeeId: string,
    by: CrmActor | null,
    why: string[] = [],
  ): Promise<boolean> {
    const a = by ?? (await this.admin());
    if (!a) return false;
    // Two workers can never both get the same lead: only one of them turns the empty field into a name.
    const claim = await this.prisma.saLead.updateMany({
      where: {
        id: leadId,
        simulated: false,
        ...(by ? {} : { assignedEmployeeId: null }),
      },
      data: {
        assignedEmployeeId: employeeId,
        assignedAt: new Date(),
        acceptedAt: null,
        humanControl: true,
        waitingForPerson: false,
        nextFollowUpAt: null,
      },
    });
    if (!claim.count) return false;
    const lead = await this.leads.one(leadId);
    try {
      const crmLeadId =
        lead.crmLeadId ?? (await this.crmLead(a, lead, employeeId));
      const crm = await this.prisma.employeeCrmLead.findUniqueOrThrow({
        where: { id: crmLeadId },
        select: { employeeProfileId: true },
      });
      if (lead.crmLeadId && crm.employeeProfileId !== employeeId)
        await this.crmLeads.assign(a, [crmLeadId], employeeId);
      const brief = await this.brief(lead);
      const future = lead.meetingAt && lead.meetingAt > new Date();
      let crmMeetingId = lead.crmMeetingId;
      if (future && !crmMeetingId)
        crmMeetingId = (
          await this.crmActivity.createMeeting(a, {
            leadId: crmLeadId,
            startsAt: lead.meetingAt!.toISOString(),
            mode: CrmMeetingMode.PHYSICAL,
            employeeId,
            location:
              (memoryOf(lead).address ?? lead.addressLine ?? '').slice(
                0,
                300,
              ) || null,
            purpose: 'FastQue demo (agreed with the AI Sales Agent)',
            agenda: [brief.approach, brief.expects].join(' ').slice(0, 1000),
          })
        ).id;
      else if (crmMeetingId)
        await this.crmActivity.updateMeeting(a, crmMeetingId, { employeeId });
      await this.prisma.saLead.update({
        where: { id: leadId },
        data: {
          crmLeadId,
          crmMeetingId,
          brief: json(brief),
          status: future ? 'MEETING_SCHEDULED' : 'WITH_PERSON',
          statusReason: null,
        },
      });
      await this.config.event(
        'ASSIGNED',
        by ? 'Assigned by a person' : 'Assigned automatically',
        { leadId, actorUserId: by?.userId ?? null, data: { employeeId, why } },
      );
      await this.tell(
        employeeId,
        `${lead.name}: ${future ? 'visit agreed' : 'new lead'}`,
        'Read the briefing before you go.',
        lead.id,
      );
      return true;
    } catch (e) {
      await this.prisma.saLead.updateMany({
        where: {
          id: leadId,
          assignedEmployeeId: employeeId,
          crmMeetingId: null,
        },
        data: {
          assignedEmployeeId: null,
          assignedAt: null,
          humanControl: false,
        },
      });
      if (by) throw e;
      this.logger.warn(
        `Lead ${leadId} could not be assigned: ${e instanceof Error ? e.message : 'error'}`,
      );
      return false;
    }
  }
  private async crmLead(
    a: CrmActor,
    lead: SaLead,
    employeeId: string,
  ): Promise<string> {
    const m = memoryOf(lead);
    try {
      const row = await this.crmLeads.create(a, {
        shopName: lead.name.slice(0, 160),
        ownerName: lead.ownerName,
        phone: lead.phone,
        whatsappPhone: lead.phone,
        email: lead.email,
        addressLine: (m.address ?? lead.addressLine)?.slice(0, 300) ?? null,
        locality: lead.locality,
        city: lead.city,
        latitude: lead.lat,
        longitude: lead.lng,
        source: CrmLeadSource.WHATSAPP,
        assignToEmployeeId: employeeId,
        notes:
          `FastQue AI Sales Agent: score ${lead.score}. ${lead.summary ?? ''}`.slice(
            0,
            2000,
          ),
        objections: m.objections.join(', ').slice(0, 1000) || null,
        existingSoftware: m.competitor,
      });
      return row.id;
    } catch (e) {
      const id =
        ((e as { details?: { leadId?: string } }).details ?? {}).leadId ??
        (
          (
            e as { getResponse?: () => { details?: { leadId?: string } } }
          ).getResponse?.()?.details ?? {}
        ).leadId;
      const taken = id
        ? await this.prisma.saLead.findUnique({
            where: { crmLeadId: id },
            select: { id: true },
          })
        : null;
      if (!id || taken) throw e;
      return id; // the salon is in the CRM already: use that record
    }
  }

  // ---------- A person is needed ----------

  async toPerson(lead: SaLead, reason: string) {
    await this.prisma.saLead.update({
      where: { id: lead.id },
      data: {
        waitingForPerson: true,
        humanControl: true,
        stage: 'HANDOVER',
        nextFollowUpAt: null,
      },
    });
    await this.config.event('HANDOVER', reason, { leadId: lead.id });
    if (!lead.simulated) await this.notify(lead, reason);
  }
  private async waiting(lead: SaLead, reason: string) {
    await this.prisma.saLead.update({
      where: { id: lead.id },
      data: { waitingForPerson: true },
    });
    await this.config.event('HANDOVER', reason, { leadId: lead.id });
    await this.notify(lead, reason);
  }
  /** The assigned employee, or the sales managers and the agent's admin. */
  async notify(lead: SaLead, reason: string) {
    if (lead.assignedEmployeeId)
      return this.tell(lead.assignedEmployeeId, lead.name, reason, lead.id);
    const managers = await this.prisma.userRole.findMany({
      where: { role: 'SALES_ADMIN', salonId: null, user: { status: 'ACTIVE' } },
      select: { userId: true },
      take: 10,
    });
    const ids = new Set(
      [
        ...managers.map((m) => m.userId),
        (await this.config.state()).adminUserId,
      ].filter((x): x is string => !!x),
    );
    for (const id of ids)
      await notifyCrm(
        this.prisma,
        id,
        'crm.lead_assigned',
        `AI Sales Agent: ${lead.name}`,
        reason,
        `/dashboard/admin/sales-agent?lead=${lead.id}`,
        `sales-agent:${lead.id}:${reason.slice(0, 40)}`,
      );
  }
  private async tell(
    employeeId: string,
    title: string,
    body: string,
    leadId: string,
  ) {
    const e = await this.prisma.employeeProfile.findUnique({
      where: { id: employeeId },
      select: { userId: true },
    });
    if (e)
      await notifyCrm(
        this.prisma,
        e.userId,
        'crm.lead_assigned',
        title,
        body,
        `/employee/sales-visits?lead=${leadId}`,
        `sales-agent:${leadId}:${body.slice(0, 40)}`,
      );
  }

  // ---------- Briefing ----------

  async brief(lead: SaLead): Promise<SalesBrief> {
    const m = memoryOf(lead);
    const { content: pb } = await this.config.playbook();
    const evidence = await this.leads.evidence(lead.id);
    const raised = await this.prisma.saObjection.findMany({
      where: { leadId: lead.id },
    });
    const quote = (f: string) => evidence.find((e) => e.factor === f)?.quote;
    const concern = (k: string) =>
      pb.objections.find((o) => o.key === k)?.concern ?? k;
    const needs = m.needs.filter((n) => LEAD_NEEDS[n].available);
    const show = (
      needs.length
        ? needs
        : (pb.segments[lead.segment as SalesSegment]?.focus ?? [])
    )
      .slice(0, 3)
      .map(
        (n: LeadNeed) =>
          `${LEAD_NEEDS[n].feature} (${LEAD_NEEDS[n].problem.toLowerCase()})`,
      );
    const open = raised.filter((o) => o.status === 'OPEN');
    const research = (lead.research ?? {}) as {
      facts?: Record<string, string | number | null>;
    };
    return {
      why: evidence.map(
        (e) =>
          `${SALES_FACTORS[e.factor].label}: "${e.quote}"${e.by === 'PERSON' ? ' (entered by a person)' : ''}`,
      ),
      expects: quote('demo')
        ? `Agreed to a visit: "${quote('demo')}"`
        : 'No visit agreed yet',
      concerns: raised.map(
        (o) =>
          `${concern(o.key)}: "${o.quote}"${o.status === 'RESOLVED' ? ' (seemed settled)' : ''}`,
      ),
      communicated: [
        ...m.priceTold.map((p) => `Price of ${p}`),
        ...m.offersTold.map((o) => `Offer ${o}`),
        ...m.explained.map((n) => LEAD_NEEDS[n].feature),
      ],
      show,
      mayAsk: [
        ...m.unresolved.map((u) => `Open question: ${u}`),
        ...(m.priceTold.length ? [] : ['Price and trial']),
      ],
      offers: pb.offers
        .filter(
          (o) =>
            new Date(o.validUntil) > new Date() &&
            (!o.segments.length ||
              o.segments.includes(lead.segment as SalesSegment)),
        )
        .map((o) => o.say.en),
      approach: open.length
        ? `Start with the open worry (${concern(open[0].key)}), then show ${show[0] ?? 'the queue and booking'} on the owner's own phone.`
        : `Start with ${needs[0] ? LEAD_NEEDS[needs[0]].problem.toLowerCase() : 'how a busy day looks today'}, then show ${show[0] ?? 'the queue and booking'} on the owner's own phone.`,
      target:
        'Register the salon during the visit, or fix the next step with a date.',
      unresolved: m.unresolved,
      competitor: m.competitor,
      language: lead.language as SalesLanguage,
      needs: m.needs,
      facts: {
        Address: m.address ?? lead.addressLine,
        City: lead.city,
        ...(research.facts ?? {}),
      },
    };
  }

  // ---------- Manager and employee actions ----------

  async control(id: string, x: SalesControlInput, a: CrmActor) {
    const lead = await this.leads.one(id);
    const event = (type: string, text: string, data?: unknown) =>
      this.config.event(type, text, {
        leadId: id,
        actorUserId: a.userId,
        data,
      });
    switch (x.action) {
      case 'pause':
        await this.prisma.saLead.update({
          where: { id },
          data: {
            humanControl: true,
            waitingForPerson: false,
            nextFollowUpAt: null,
          },
        });
        await event('PAUSED', 'A person took over the conversation');
        break;
      case 'resume':
        if (lead.assignedEmployeeId)
          throw saFail(
            'ASSIGNED',
            'A salesperson works with this lead.',
            HttpStatus.CONFLICT,
          );
        await this.prisma.saLead.update({
          where: { id },
          data: { humanControl: false, waitingForPerson: false },
        });
        await event('RESUMED', 'The agent may answer again');
        break;
      case 'optOut':
        await this.leads.optOut(lead, x.reason, a.userId);
        break;
      case 'assign':
        if (lead.status === 'OPTED_OUT')
          throw saFail(
            'OPTED_OUT',
            'This owner asked FastQue to stop.',
            HttpStatus.CONFLICT,
          );
        if (!(await this.assign(id, x.employeeId, a)))
          throw saFail(
            'ASSIGN',
            'This lead cannot be assigned.',
            HttpStatus.CONFLICT,
          );
        break;
      case 'override': {
        if (lead.status === 'OPTED_OUT')
          throw saFail(
            'OPTED_OUT',
            'This owner asked FastQue to stop.',
            HttpStatus.CONFLICT,
          );
        if (x.meetingAt && new Date(x.meetingAt) <= new Date())
          throw saFail('TIME', 'The meeting must be in the future.');
        if (x.meetingAt)
          await this.prisma.saLead.update({
            where: { id },
            data: { meetingAt: new Date(x.meetingAt) },
          });
        await this.leads.prove(
          id,
          x.factors.map((factor) => ({
            factor,
            quote: x.reason,
            by: 'PERSON' as const,
          })),
          { actorUserId: a.userId },
        );
        await event('OVERRIDE', `Confirmed by a manager: ${x.reason}`, {
          factors: x.factors,
        });
        break;
      }
      case 'status':
        if (lead.status === 'OPTED_OUT')
          throw saFail(
            'OPTED_OUT',
            'This owner asked FastQue to stop.',
            HttpStatus.CONFLICT,
          );
        if (
          x.status === 'ELIGIBLE' &&
          !(await this.leads.activeConsent(id, 'WHATSAPP'))
        )
          throw saFail(
            'CONSENT',
            'Record the permission first.',
            HttpStatus.CONFLICT,
          );
        await this.prisma.saLead.update({
          where: { id },
          data: {
            status: x.status,
            statusReason: x.reason,
            nextFollowUpAt: null,
          },
        });
        await event('STATUS', `Status set to ${x.status}: ${x.reason}`);
    }
    return this.leads.detail(id);
  }

  /** The employee's own list. The scope is their profile, never an id from the request. */
  async mine(a: CrmActor) {
    return this.prisma.saLead.findMany({
      where: {
        assignedEmployeeId: a.employeeProfileId!,
        simulated: false,
        status: { notIn: ['OPTED_OUT', 'DUPLICATE'] },
      },
      orderBy: [{ meetingAt: { sort: 'asc', nulls: 'last' } }],
      take: 100,
      select: {
        id: true,
        name: true,
        ownerName: true,
        phone: true,
        city: true,
        locality: true,
        addressLine: true,
        lat: true,
        lng: true,
        segment: true,
        language: true,
        status: true,
        score: true,
        band: true,
        meetingAt: true,
        acceptedAt: true,
        brief: true,
        outcome: true,
        crmLeadId: true,
        crmMeetingId: true,
        summary: true,
      },
    });
  }
  private async own(a: CrmActor, id: string) {
    const l = await this.prisma.saLead.findFirst({
      where: { id, assignedEmployeeId: a.employeeProfileId! },
    });
    if (!l) throw saNotFound('Lead');
    return l;
  }
  async conversation(a: CrmActor, id: string) {
    const l = await this.own(a, id);
    return this.prisma.saMessage.findMany({
      where: {
        leadId: l.id,
        status: { notIn: ['CANCELLED', 'BLOCKED', 'WAITING'] },
      },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: {
        id: true,
        direction: true,
        author: true,
        text: true,
        createdAt: true,
        status: true,
      },
    });
  }
  async accept(a: CrmActor, id: string) {
    const l = await this.own(a, id);
    if (!l.acceptedAt) {
      await this.prisma.saLead.update({
        where: { id },
        data: { acceptedAt: new Date() },
      });
      await this.config.event('ACCEPTED', 'The salesperson accepted the lead', {
        leadId: id,
        actorUserId: a.userId,
      });
    }
    return { ok: true };
  }
  async reschedule(a: CrmActor, id: string, at: Date) {
    const l = await this.own(a, id);
    if (at <= new Date()) throw saFail('TIME', 'Choose a time in the future.');
    if (l.crmMeetingId)
      await this.crmActivity.updateMeeting(a, l.crmMeetingId, {
        startsAt: at.toISOString(),
      });
    else if (l.crmLeadId) {
      const m = await this.crmActivity.createMeeting(a, {
        leadId: l.crmLeadId,
        startsAt: at.toISOString(),
        mode: CrmMeetingMode.PHYSICAL,
        purpose: 'FastQue demo',
      });
      await this.prisma.saLead.update({
        where: { id },
        data: { crmMeetingId: m.id },
      });
    }
    await this.prisma.saLead.update({
      where: { id },
      data: {
        meetingAt: at,
        status: 'MEETING_SCHEDULED',
        acceptedAt: l.acceptedAt ?? new Date(),
      },
    });
    await this.config.event('RESCHEDULED', 'The visit was moved', {
      leadId: id,
      actorUserId: a.userId,
      data: { at },
    });
    return { ok: true };
  }
  async escalate(a: CrmActor, id: string, note: string) {
    const l = await this.own(a, id);
    await this.prisma.saLead.update({
      where: { id },
      data: { waitingForPerson: true },
    });
    await this.config.event('ESCALATED', note, {
      leadId: id,
      actorUserId: a.userId,
    });
    await this.notify(
      { ...l, assignedEmployeeId: null },
      `Needs help: ${note}`.slice(0, 200),
    );
    return { ok: true };
  }
  /** What really happened. This, not the chat, is what later improvements learn from. */
  async outcome(a: CrmActor, id: string, o: SalesOutcomeInput) {
    const l = await this.own(a, id);
    const text = [SALES_OUTCOMES[o.outcome], o.rejectReason, o.notes]
      .filter(Boolean)
      .join('. ')
      .slice(0, 1000);
    if (o.nextMeetingAt && new Date(o.nextMeetingAt) <= new Date())
      throw saFail('TIME', 'The next meeting must be in the future.');
    if (l.crmMeetingId && o.outcome !== 'OWNER_UNAVAILABLE') {
      const m = await this.prisma.crmMeeting.findUnique({
        where: { id: l.crmMeetingId },
        select: { status: true },
      });
      if (m && m.status !== 'COMPLETED')
        await this.crmActivity.updateMeeting(a, l.crmMeetingId, {
          status: CrmMeetingStatus.COMPLETED,
          outcome: text,
        });
    }
    const status = {
      OWNER_REJECTED: 'REJECTED',
      ONBOARDING_COMPLETED: 'ONBOARDING',
      OWNER_UNAVAILABLE: 'OWNER_UNAVAILABLE',
      FOLLOW_UP: 'WITH_PERSON',
      DEMO_COMPLETED: 'WITH_PERSON',
      MEETING_COMPLETED: 'WITH_PERSON',
    }[o.outcome];
    await this.prisma.saLead.update({
      where: { id },
      data: {
        outcome: o.outcome,
        outcomeData: json({ ...o, at: new Date().toISOString() }),
        status,
        statusReason: o.rejectReason ?? null,
        crmMeetingId: o.nextMeetingAt ? null : l.crmMeetingId,
      },
    });
    if (o.outcome === 'OWNER_REJECTED' && l.crmLeadId)
      await this.crmLeads.update(a, l.crmLeadId, {
        status: 'LOST',
        lostReason: o.rejectReason,
      });
    await this.config.event('OUTCOME', text.slice(0, 500), {
      leadId: id,
      actorUserId: a.userId,
    });
    if (o.nextMeetingAt)
      await this.reschedule(a, id, new Date(o.nextMeetingAt));
    return { ok: true };
  }
}
export function memoryOf(
  lead: Pick<SaLead, 'memory' | 'addressLine'>,
): SalesMemory {
  const saved = (lead.memory ?? {}) as Partial<SalesMemory>;
  // A public listing's address is a guess: the owner is always asked, so it starts empty.
  return { ...newMemory(null), ...saved };
}
