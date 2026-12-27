import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { Tx } from '../pay/payables/payable';

export interface TipAuditEntry {
  actorUserId: string | null;
  action: string;
  salonId?: string | null;
  staffId?: string | null;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface TipAlertEntry {
  /** One alert per key, however often the problem is seen. */
  key: string;
  kind: string;
  detail: string;
  salonId?: string | null;
  staffId?: string | null;
  orderId?: string | null;
  allocationId?: string | null;
}

export async function raiseTipAlert(db: Tx | PrismaService, a: TipAlertEntry): Promise<void> {
  // createMany + skipDuplicates: a repeat never aborts the caller's transaction.
  await db.tipAlert.createMany({
    data: [{ ...a, key: a.key.slice(0, 140), kind: a.kind.slice(0, 40), detail: a.detail.slice(0, 300) }],
    skipDuplicates: true,
  });
}

/** Append-only trail (a database trigger refuses changes) and the list of things to look at. */
@Injectable()
export class TipAuditService {
  private readonly logger = new Logger(TipAuditService.name);
  constructor(private readonly prisma: PrismaService) {}

  async log(db: Tx | null, e: TipAuditEntry): Promise<void> {
    await (db ?? this.prisma).tipAuditEvent.create({
      data: {
        actorUserId: e.actorUserId,
        action: e.action.slice(0, 60),
        salonId: e.salonId ?? null,
        staffId: e.staffId ?? null,
        entityId: e.entityId ?? null,
        metadata: (e.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  }

  async alert(db: Tx | null, a: TipAlertEntry): Promise<void> {
    await raiseTipAlert(db ?? this.prisma, a);
    this.logger.warn(`Tip alert ${a.kind} (${a.orderId ?? a.allocationId ?? a.staffId ?? '-'})`);
  }
}
