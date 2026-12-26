import type { PrismaService } from '../prisma/prisma.service';
import { raiseTipAlert } from './tip-audit.service';

const LARGE_PAISE = 200_000;
const BURST = 10;

/**
 * Signs worth a look after a tip is paid. They never block or delay a tip: a person at FastQue
 * decides. Only counts and ids are written down, no payment details.
 */
export async function flagUnusualTip(db: PrismaService, orderId: string): Promise<void> {
  const o = await db.tipOrder.findUnique({ where: { id: orderId }, include: { allocations: { include: { destination: { select: { activatedAt: true, version: true } } } } } });
  if (!o) return;
  const hour = new Date(Date.now() - 3_600_000);
  const day = new Date(Date.now() - 86_400_000);
  for (const a of o.allocations) {
    const base = { salonId: o.salonId, staffId: a.staffId, orderId, allocationId: a.id };
    const activated = a.destination.activatedAt;
    if (a.amountPaise >= LARGE_PAISE && a.destination.version > 1 && activated && activated > day)
      await raiseTipAlert(db, { ...base, key: `new-account:${a.id}`, kind: 'LARGE_AFTER_CHANGE', detail: 'A large tip arrived within a day of new payment details.' });
    const n = await db.tipAllocation.count({ where: { staffId: a.staffId, confirmedAt: { gt: hour } } });
    if (n >= BURST) await raiseTipAlert(db, { ...base, key: `burst:${a.staffId}:${hour.toISOString().slice(0, 13)}`, kind: 'MANY_TIPS', detail: `${n} tips for one person within an hour.` });
  }
  if (o.customerId) {
    const n = await db.tipOrder.count({ where: { customerId: o.customerId, confirmedAt: { gt: day } } });
    if (n >= BURST) await raiseTipAlert(db, { key: `payer:${o.customerId}:${day.toISOString().slice(0, 10)}`, kind: 'MANY_FROM_ONE', salonId: o.salonId, orderId, detail: `${n} tips from one customer within a day.` });
  }
}
