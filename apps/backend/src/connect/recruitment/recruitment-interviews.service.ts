import { HttpStatus, Injectable } from '@nestjs/common';
import type { ConnectInterview } from '@prisma/client';
import type { RecruitInterviewMode, RecruitSide } from '@barbercue/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { ConnectViewer } from '../connect-access.service';
import { connectError, connectNotFound } from '../connect-config';
import { ConnectRecruitGuard, proOf } from './recruit-guard.service';
import { ConnectRecruitmentService } from './recruitment.service';

const MODE_LABEL: Record<RecruitInterviewMode, string> = {
  IN_PERSON: 'In person',
  PHONE: 'Phone call',
  VIDEO: 'Video call',
};

/** True only when a secure video integration is configured. None is integrated today. */
export function videoInterviewsAvailable(): boolean {
  return false;
}

function when(d: Date): string {
  return d.toLocaleString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * Interviews inside a recruitment conversation: propose, counter-propose (reschedule), confirm
 * by the other side, cancel, complete, and a reminder before the start. Each proposal is a
 * numbered version; only the side that did not propose the current version can confirm it.
 */
@Injectable()
export class ConnectRecruitmentInterviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: ConnectRecruitmentService,
    private readonly guard: ConnectRecruitGuard,
  ) {}

  private check(input: {
    mode: RecruitInterviewMode;
    startsAt: string;
    location?: string;
  }) {
    if (input.mode === 'VIDEO' && !videoInterviewsAvailable())
      throw connectError(
        'RECRUIT_VIDEO_UNAVAILABLE',
        'Video interviews need a supported video integration, and none is set up. Choose in person or phone.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    const at = new Date(input.startsAt);
    if (at.getTime() <= Date.now() + 5 * 60_000)
      throw connectError(
        'RECRUIT_INTERVIEW_PAST',
        'Pick a time at least a few minutes from now.',
      );
    if (input.mode === 'IN_PERSON' && !input.location?.trim())
      throw connectError(
        'RECRUIT_LOCATION_REQUIRED',
        'Add where the interview will be held.',
      );
    return at;
  }

  dto(
    i: ConnectInterview & {
      proposals?: {
        version: number;
        proposedBySide: string;
        startsAt: Date;
        mode: string;
        durationMinutes: number;
        location: string | null;
        note: string | null;
        createdAt: Date;
      }[];
    },
    side: RecruitSide,
  ) {
    const live = i.status === 'PROPOSED' || i.status === 'CONFIRMED';
    return {
      id: i.id,
      conversationId: i.conversationId,
      status: i.status,
      version: i.currentVersion,
      proposedBy: i.proposedBySide,
      mode: i.mode,
      modeLabel: MODE_LABEL[i.mode as RecruitInterviewMode] ?? i.mode,
      startsAt: i.startsAt.toISOString(),
      durationMinutes: i.durationMinutes,
      location: i.location,
      cancelReason: i.cancelReason,
      proposals: (i.proposals ?? []).map((p) => ({
        ...p,
        startsAt: p.startsAt.toISOString(),
        createdAt: p.createdAt.toISOString(),
      })),
      can: {
        confirm: i.status === 'PROPOSED' && i.proposedBySide !== side,
        reschedule: live,
        cancel: live,
        complete:
          side === 'SALON' &&
          i.status === 'CONFIRMED' &&
          i.startsAt <= new Date(),
      },
    };
  }

  async list(v: ConnectViewer) {
    const rows = await this.prisma.connectInterview.findMany({
      where: { conversationId: v.conv.id },
      orderBy: { createdAt: 'desc' },
      include: { proposals: { orderBy: { version: 'asc' } } },
    });
    return rows.map((r) => this.dto(r, this.core.side(v)));
  }

  async one(v: ConnectViewer, id: string) {
    const i = await this.prisma.connectInterview.findFirst({
      where: { id, conversationId: v.conv.id },
      include: { proposals: { orderBy: { version: 'asc' } } },
    });
    if (!i) throw connectNotFound();
    return this.dto(i, this.core.side(v));
  }

  async propose(
    v: ConnectViewer,
    input: {
      mode: RecruitInterviewMode;
      startsAt: string;
      durationMinutes: number;
      location?: string;
      note?: string;
      applicationId?: string;
    },
  ) {
    const at = this.check(input);
    const side = this.core.side(v);
    const salonId = v.conv.salonId!;
    const proId = proOf(v.conv);
    const b = await this.guard.isBlocked(salonId, proId);
    if (b.byPro || b.bySalon)
      throw connectError(
        'RECRUIT_BLOCKED',
        'This conversation is blocked.',
        HttpStatus.FORBIDDEN,
      );
    const live = await this.prisma.connectInterview.findFirst({
      where: {
        conversationId: v.conv.id,
        status: { in: ['PROPOSED', 'CONFIRMED'] },
      },
    });
    if (live)
      throw connectError(
        'RECRUIT_INTERVIEW_EXISTS',
        'There is already an interview in this conversation. Reschedule it instead.',
        HttpStatus.CONFLICT,
      );
    if (input.applicationId) {
      const a = await this.prisma.connectJobApplication.findFirst({
        where: { id: input.applicationId, salonId, professionalId: proId },
      });
      if (!a) throw connectNotFound();
    }
    const i = await this.prisma.$transaction(async (tx) => {
      const created = await tx.connectInterview.create({
        data: {
          conversationId: v.conv.id,
          salonId,
          professionalId: proId,
          applicationId: input.applicationId ?? null,
          proposedBySide: side,
          mode: input.mode,
          startsAt: at,
          durationMinutes: input.durationMinutes,
          location: input.location ?? null,
        },
      });
      await tx.connectInterviewProposal.create({
        data: {
          interviewId: created.id,
          version: 1,
          proposedBySide: side,
          proposedById: v.userId,
          mode: input.mode,
          startsAt: at,
          durationMinutes: input.durationMinutes,
          location: input.location ?? null,
          note: input.note ?? null,
        },
      });
      return created;
    });
    if (side === 'SALON')
      await this.prisma.connectJobApplication.updateMany({
        where: {
          salonId,
          professionalId: proId,
          status: { in: ['APPLIED', 'ACKNOWLEDGED', 'SHORTLISTED'] },
        },
        data: { status: 'INTERVIEW' },
      });
    await this.core.system(
      v.conv,
      `Interview proposed: ${MODE_LABEL[input.mode]}, ${when(at)}${input.location ? ` at ${input.location}` : ''}.`,
      { type: 'INTERVIEW', id: i.id, systemType: 'INTERVIEW_INVITE' },
      side === 'SALON' ? 'CUSTOMER' : 'SALON',
    );
    await this.core.event(salonId, 'REC_INTERVIEW_PROPOSED', {
      conversationId: v.conv.id,
      actorUserId: v.userId,
      meta: { interviewId: i.id },
    });
    await this.core.audit(
      salonId,
      v.conv.id,
      v.userId,
      'REC_INTERVIEW_PROPOSED',
      { interviewId: i.id },
    );
    this.core.signal();
    return this.one(v, i.id);
  }

  async reschedule(
    v: ConnectViewer,
    id: string,
    input: {
      mode: RecruitInterviewMode;
      startsAt: string;
      durationMinutes: number;
      location?: string;
      note?: string;
    },
  ) {
    const at = this.check(input);
    const side = this.core.side(v);
    const version = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM connect_interviews WHERE id = ${id}::uuid AND "conversationId" = ${v.conv.id}::uuid FOR UPDATE`;
      const i = await tx.connectInterview.findFirst({
        where: { id, conversationId: v.conv.id },
      });
      if (!i) throw connectNotFound();
      if (i.status !== 'PROPOSED' && i.status !== 'CONFIRMED')
        throw connectError(
          'RECRUIT_INTERVIEW_CLOSED',
          `This interview is ${i.status.toLowerCase()}.`,
          HttpStatus.CONFLICT,
        );
      const next = i.currentVersion + 1;
      await tx.connectInterview.update({
        where: { id },
        data: {
          status: 'PROPOSED',
          currentVersion: next,
          proposedBySide: side,
          mode: input.mode,
          startsAt: at,
          durationMinutes: input.durationMinutes,
          location: input.location ?? null,
          reminderSentAt: null,
        },
      });
      await tx.connectInterviewProposal.create({
        data: {
          interviewId: id,
          version: next,
          proposedBySide: side,
          proposedById: v.userId,
          mode: input.mode,
          startsAt: at,
          durationMinutes: input.durationMinutes,
          location: input.location ?? null,
          note: input.note ?? null,
        },
      });
      return next;
    });
    await this.core.system(
      v.conv,
      `${side === 'SALON' ? 'The salon' : 'The professional'} proposed a new time (version ${version}): ${MODE_LABEL[input.mode]}, ${when(at)}.`,
      { type: 'INTERVIEW', id, systemType: 'INTERVIEW_INVITE' },
      side === 'SALON' ? 'CUSTOMER' : 'SALON',
    );
    await this.core.audit(
      v.conv.salonId,
      v.conv.id,
      v.userId,
      'REC_INTERVIEW_RESCHEDULED',
      { interviewId: id, version },
    );
    this.core.signal();
    return this.one(v, id);
  }

  async decide(
    v: ConnectViewer,
    id: string,
    input: {
      action: 'CONFIRM' | 'CANCEL' | 'COMPLETE';
      version?: number;
      reason?: string;
    },
  ) {
    const side = this.core.side(v);
    const i = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM connect_interviews WHERE id = ${id}::uuid AND "conversationId" = ${v.conv.id}::uuid FOR UPDATE`;
      const cur = await tx.connectInterview.findFirst({
        where: { id, conversationId: v.conv.id },
      });
      if (!cur) throw connectNotFound();
      const can = this.dto(cur, side).can;
      const deny = (m: string) =>
        connectError('RECRUIT_INTERVIEW_STATE', m, HttpStatus.CONFLICT);
      if (input.action === 'CONFIRM') {
        if (!can.confirm)
          throw deny(
            cur.proposedBySide === side
              ? 'Waiting for the other side to confirm your proposal.'
              : `This interview is ${cur.status.toLowerCase()}.`,
          );
        if (input.version !== cur.currentVersion)
          throw deny('The time changed. Review the latest proposal first.');
        if (cur.startsAt <= new Date())
          throw deny('That time has passed. Propose a new time.');
        return tx.connectInterview.update({
          where: { id },
          data: { status: 'CONFIRMED' },
        });
      }
      if (input.action === 'CANCEL') {
        if (!can.cancel)
          throw deny(`This interview is ${cur.status.toLowerCase()}.`);
        return tx.connectInterview.update({
          where: { id },
          data: {
            status: 'CANCELLED',
            cancelledAt: new Date(),
            cancelReason: input.reason ?? null,
          },
        });
      }
      if (!can.complete)
        throw deny(
          'The salon can mark a confirmed interview complete after it starts.',
        );
      return tx.connectInterview.update({
        where: { id },
        data: { status: 'COMPLETED' },
      });
    });
    const text =
      input.action === 'CONFIRM'
        ? `Interview confirmed: ${MODE_LABEL[i.mode as RecruitInterviewMode]}, ${when(i.startsAt)}${i.location ? ` at ${i.location}` : ''}.`
        : input.action === 'CANCEL'
          ? `Interview cancelled by ${side === 'SALON' ? 'the salon' : 'the professional'}.${input.reason ? ` Reason: ${input.reason}` : ''}`
          : 'Interview marked as completed.';
    await this.core.system(
      v.conv,
      text,
      {
        type: 'INTERVIEW',
        id,
        systemType:
          input.action === 'CONFIRM'
            ? 'INTERVIEW_CONFIRMED'
            : input.action === 'CANCEL'
              ? 'CANCELLATION'
              : undefined,
      },
      input.action === 'COMPLETE'
        ? 'NONE'
        : side === 'SALON'
          ? 'CUSTOMER'
          : 'SALON',
    );
    if (input.action === 'CONFIRM')
      await this.core.event(i.salonId, 'REC_INTERVIEW_CONFIRMED', {
        conversationId: v.conv.id,
        actorUserId: v.userId,
        meta: { interviewId: id },
      });
    await this.core.audit(
      i.salonId,
      v.conv.id,
      v.userId,
      `REC_INTERVIEW_${input.action}`,
      { interviewId: id },
    );
    this.core.signal();
    return this.one(v, id);
  }
}
