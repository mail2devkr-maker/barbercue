import { HttpStatus, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { QueueEntryStatus, type QueueFeedbackDto, type QueueFeedbackInput } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/exceptions/app.exception';

type Row = { id: string; queueEntryId: string; rating: number; comment: string | null; createdAt: Date };

/**
 * Feedback for a Live Queue visit. Review cannot hold it (bookingId + customerId are required
 * there), so this is its own table, one row per queue entry. Only a COMPLETED entry can be rated,
 * by its own customer (signed in) or by the holder of its guest capability token (QR guest, no
 * account). The token is checked exactly like QueueService.getGuestEntry: SHA-256 digest match
 * and not expired.
 */
@Injectable()
export class QueueFeedbackService {
  constructor(private readonly prisma: PrismaService) {}

  private notFound(): AppException {
    return new AppException('QUEUE_ENTRY_NOT_FOUND', 'Live Queue ticket not found.', HttpStatus.NOT_FOUND);
  }

  private guestHash(token: string): string {
    if (!/^[a-zA-Z0-9_-]{43}$/.test(token)) throw this.notFound();
    return createHash('sha256').update(token).digest('hex');
  }

  private async resolveEntry(entryId: string, who: { customerId?: string; guestToken?: string }) {
    const where = who.guestToken !== undefined
      ? { id: entryId, guestAccessHash: this.guestHash(who.guestToken), guestAccessExpiresAt: { gt: new Date() } }
      : { id: entryId, customerId: who.customerId ?? '__none__' };
    const entry = await this.prisma.queueEntry.findFirst({
      where,
      select: { id: true, salonId: true, customerId: true, status: true },
    });
    if (!entry) throw this.notFound();
    return entry;
  }

  private toDto(r: Row): QueueFeedbackDto {
    return { id: r.id, queueEntryId: r.queueEntryId, rating: r.rating, comment: r.comment, createdAt: r.createdAt.toISOString() };
  }

  /** The signed-in customer's most recent COMPLETED visit (last 48h) that has no feedback yet;
   * after completion `mine/active` is empty, so this is how the web/app knows to ask. */
  async pendingForCustomer(customerId: string): Promise<{ id: string; salonId: string; tokenNumber: number } | null> {
    return this.prisma.queueEntry.findFirst({
      where: {
        customerId,
        status: QueueEntryStatus.COMPLETED,
        updatedAt: { gt: new Date(Date.now() - 48 * 60 * 60_000) },
        queueFeedback: null,
      },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, salonId: true, tokenNumber: true },
    });
  }

  async get(entryId: string, who: { customerId?: string; guestToken?: string }): Promise<QueueFeedbackDto | null> {
    const entry = await this.resolveEntry(entryId, who);
    const row = await this.prisma.queueFeedback.findUnique({ where: { queueEntryId: entry.id } });
    return row ? this.toDto(row) : null;
  }

  async submit(
    entryId: string,
    who: { customerId?: string; guestToken?: string },
    input: QueueFeedbackInput,
  ): Promise<QueueFeedbackDto> {
    const entry = await this.resolveEntry(entryId, who);
    if (entry.status !== QueueEntryStatus.COMPLETED) {
      throw new AppException('QUEUE_FEEDBACK_NOT_COMPLETED', 'You can give feedback once your service is completed.', HttpStatus.CONFLICT);
    }
    try {
      const row = await this.prisma.queueFeedback.create({
        data: {
          queueEntryId: entry.id,
          salonId: entry.salonId,
          customerId: entry.customerId,
          rating: input.rating,
          comment: input.comment ? input.comment : null,
        },
      });
      return this.toDto(row);
    } catch (e) {
      // Unique(queueEntryId): a double-tap or a second device must not create a second row.
      if ((e as { code?: string }).code === 'P2002') {
        throw new AppException('QUEUE_FEEDBACK_EXISTS', 'You have already given feedback for this visit.', HttpStatus.CONFLICT);
      }
      throw e;
    }
  }
}
