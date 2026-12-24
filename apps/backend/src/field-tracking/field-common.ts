import { HttpStatus, Injectable, type CanActivate } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import {
  FieldErrorCode,
  type FieldEmployeeRef,
  type FieldEventType,
  type FieldFlagType,
  type FieldSeverity,
  type FieldWorkHours,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';

export type Db = Prisma.TransactionClient | PrismaClient;

/** Master switch, off by default: only FIELD_TRACKING_ENABLED=true makes any route answer or any job run. */
export const fieldTrackingEnabled = (): boolean =>
  process.env.FIELD_TRACKING_ENABLED === 'true';

@Injectable()
export class FieldFeatureGuard implements CanActivate {
  canActivate(): boolean {
    if (fieldTrackingEnabled()) return true;
    throw new AppException(
      FieldErrorCode.DISABLED,
      'Field tracking is not switched on.',
      HttpStatus.NOT_FOUND,
    );
  }
}

export const employeeSelect = {
  id: true,
  fullName: true,
  employeeCode: true,
  territory: true,
} satisfies Prisma.EmployeeProfileSelect;

export const toEmployee = (
  e: Prisma.EmployeeProfileGetPayload<{ select: typeof employeeSelect }>,
): FieldEmployeeRef => ({
  id: e.id,
  name: e.fullName,
  code: e.employeeCode,
  territory: e.territory,
});

export function hoursOf(json: unknown): FieldWorkHours | null {
  const h = json as FieldWorkHours | null;
  return h && typeof h === 'object' && h.start && h.end && Array.isArray(h.days)
    ? { start: h.start, end: h.end, days: h.days }
    : null;
}

export async function logEvent(
  db: Db,
  employeeProfileId: string,
  type: FieldEventType,
  occurredAt: Date,
  sessionId: string | null,
  detail?: string,
): Promise<void> {
  await db.fieldTrackingEvent.createMany({
    data: {
      employeeProfileId,
      type,
      occurredAt,
      sessionId,
      detail: detail?.slice(0, 300) ?? null,
    },
    skipDuplicates: true,
  });
}

/** Raises something for a manager to look at. The same finding (same key) is raised once. */
export async function raiseFlag(
  db: Db,
  flag: {
    employeeProfileId: string;
    type: FieldFlagType;
    severity: FieldSeverity;
    occurredAt: Date;
    detail: string;
    key: string;
    sessionId?: string | null;
    visitId?: string | null;
  },
): Promise<void> {
  const { key, detail, ...rest } = flag;
  await db.fieldTrackingFlag.createMany({
    data: {
      ...rest,
      detail: detail.slice(0, 500),
      dedupeKey: `${flag.type}:${key}`.slice(0, 160),
    },
    skipDuplicates: true,
  });
}

/** Longest a phone may hold data before sending it. */
export const MAX_LATE_MS = 72 * 3_600_000;
/** A phone clock this far off is worth a look. */
const CLOCK_FLAG_MS = 5 * 60_000;

/**
 * Difference between server and phone clock, in whole minutes (so a repeated upload maps to the same
 * times). Small differences are treated as none.
 */
export function clockOffset(
  now: Date,
  sentAt: string,
): { ms: number; suspicious: boolean } {
  const diff = now.getTime() - new Date(sentAt).getTime();
  return Math.abs(diff) < 2 * 60_000
    ? { ms: 0, suspicious: false }
    : {
        ms: Math.round(diff / 60_000) * 60_000,
        suspicious: Math.abs(diff) >= CLOCK_FLAG_MS,
      };
}

export async function flagClock(
  db: Db,
  employeeProfileId: string,
  now: Date,
  offsetMs: number,
): Promise<void> {
  await raiseFlag(db, {
    employeeProfileId,
    type: 'CLOCK_MISMATCH',
    severity: 'MEDIUM',
    occurredAt: now,
    detail: `The phone's clock was ${Math.abs(Math.round(offsetMs / 60_000))} minutes ${offsetMs > 0 ? 'behind' : 'ahead'}. FastQue corrected the times using its own clock.`,
    key: `${employeeProfileId}:${now.toISOString().slice(0, 10)}`,
  });
}

/** Degrees around a point that certainly contain `metres` in every direction. */
export function boxAround(lat: number, lng: number, metres: number) {
  const dLat = metres / 110_000;
  const dLng = dLat / Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  return {
    lat: { gte: lat - dLat, lte: lat + dLat },
    lng: { gte: lng - dLng, lte: lng + dLng },
  };
}
