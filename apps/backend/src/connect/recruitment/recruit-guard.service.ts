import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { ConnectConversation, ConnectMessage } from '@prisma/client';
import {
  RECRUIT_RISK_WARNING,
  screenRecruitMessage,
  type RecruitRiskFlag,
} from '@barbercue/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { ConnectViewer } from '../connect-access.service';
import { ConnectConfigService, connectError } from '../connect-config';

export interface RecruitSendCheck {
  flags: RecruitRiskFlag[];
  matches: string[];
  /** Safety notes shown with the message to the recipient. */
  warnings: string[];
}

/** Professional id of a recruitment conversation (the customer side). */
export const proOf = (c: Pick<ConnectConversation, 'customerId'>) =>
  c.customerId;

/**
 * Message-time rules for recruitment conversations, used by ConnectMessagesService.send:
 * blocks between the salon and the professional, bulk-spam refusal, and rule-based screening
 * for advance-payment demands, phishing and harassment. A match is delivered with a visible
 * safety note and queued for a person in the moderation queue; it is never silently dropped.
 */
@Injectable()
export class ConnectRecruitGuard {
  private readonly logger = new Logger(ConnectRecruitGuard.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConnectConfigService,
  ) {}

  async isBlocked(salonId: string, professionalId: string) {
    const rows = await this.prisma.connectRecruitBlock.findMany({
      where: { salonId, professionalId },
      select: { blockedBySide: true },
    });
    return {
      byPro: rows.some((r) => r.blockedBySide === 'PROFESSIONAL'),
      bySalon: rows.some((r) => r.blockedBySide === 'SALON'),
    };
  }

  async beforeSend(
    v: ConnectViewer,
    body: string | null,
  ): Promise<RecruitSendCheck> {
    const salonId = v.conv.salonId!;
    const b = await this.isBlocked(salonId, proOf(v.conv));
    if (b.byPro || b.bySalon)
      throw connectError(
        'CONNECT_BLOCKED',
        v.side === 'CUSTOMER'
          ? b.byPro
            ? 'You blocked this salon. Unblock it to send messages.'
            : 'This salon is not accepting messages from you.'
          : b.bySalon
            ? 'You blocked this professional. Unblock them to send messages.'
            : 'This professional is not accepting messages from your salon.',
        HttpStatus.FORBIDDEN,
      );
    if (body && body.length >= 20) {
      const cfg = await this.config.get();
      // The same text from the same person to many conversations within an hour is bulk spam.
      const same = await this.prisma.connectMessage.findMany({
        where: {
          senderUserId: v.userId,
          body,
          createdAt: { gte: new Date(Date.now() - 3_600_000) },
          conversation: { kind: 'RECRUITMENT' },
        },
        select: { conversationId: true },
        distinct: ['conversationId'],
        take: cfg.recruitment.bulkSpamThreshold + 1,
      });
      const others = same.filter((m) => m.conversationId !== v.conv.id);
      if (others.length >= cfg.recruitment.bulkSpamThreshold)
        throw connectError(
          'CONNECT_BULK_SPAM',
          'The same message was already sent to many people. Write to each person individually.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
    }
    const r = screenRecruitMessage(body);
    return {
      ...r,
      warnings: r.flags.map((f) => RECRUIT_RISK_WARNING[f]),
    };
  }

  /** After the message committed: queue risky messages for moderation. Never throws. */
  async afterSend(
    conv: ConnectConversation,
    msg: ConnectMessage,
    check: RecruitSendCheck,
  ): Promise<void> {
    if (!check.flags.length) return;
    try {
      await this.prisma.connectReport.create({
        data: {
          conversationId: conv.id,
          messageId: msg.id,
          // Not a person: the rule screen. Admins see it in the same moderation queue.
          reporterUserId: 'SYSTEM_RULES',
          reason: `AUTO_${check.flags[0]}`.slice(0, 40),
          details:
            `Rule match (${check.flags.join(', ')}): ${check.matches.join(' | ')}`.slice(
              0,
              1000,
            ),
        },
      });
      await this.prisma.connectAnalyticsEvent.create({
        data: {
          salonId: conv.salonId,
          conversationId: conv.id,
          type: 'REC_RISK_FLAG',
          actorUserId: msg.senderUserId,
          meta: { flags: check.flags },
        },
      });
    } catch (err) {
      this.logger.warn(
        `Recruitment moderation queue failed: ${err instanceof Error ? err.message : 'unknown'}`,
      );
    }
  }
}
