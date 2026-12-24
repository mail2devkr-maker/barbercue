import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  FIELD_CONFIG_ROLES,
  FIELD_FLAG_LABELS,
  FIELD_MAX_RANGE_DAYS,
  FIELD_NOTICE_VERSION,
  FieldErrorCode,
  Role,
  SalonStatus,
  UserStatus,
  fieldDateKey,
  fieldDayStart,
  fieldWorkWindow,
  type AuthenticatedUser,
  type FieldAdminMetaDto,
  type FieldAlertDto,
  type FieldEnrollmentInput,
  type FieldEventType,
  type FieldExportQuery,
  type FieldFilters,
  type FieldFlagDto,
  type FieldFlagQuery,
  type FieldFlagReview,
  type FieldFlagStatus,
  type FieldFlagType,
  type FieldLiveDto,
  type FieldMotion,
  type FieldOverviewDto,
  type FieldPerformanceRow,
  type FieldReportPeriod,
  type FieldReportQuery,
  type FieldRouteDto,
  type FieldSettings,
  type FieldSeverity,
  type FieldVisitDto,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { toXlsx } from '../commerce/commerce-ops.service';
import { PrismaService } from '../prisma/prisma.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import { employeeSelect, hoursOf, toEmployee } from './field-common';
import { FieldLiveService } from './field-live.service';
import { FieldOcrService } from './field-ocr.service';
import { FieldSessionsService } from './field-sessions.service';
import { FieldSettingsService } from './field-settings.service';
import { liveStatus } from './field-status';

const DAY = 86_400_000;
const LIST_LIMIT = 1000;
const ALERT_TYPES: FieldEventType[] = [
  'INTERRUPTED',
  'RESUMED',
  'PERMISSION_REVOKED',
  'PERMISSION_REDUCED',
  'GPS_DISABLED',
];

const visitInclude = {
  employeeProfile: { select: employeeSelect },
  visit: {
    select: {
      shopName: true,
      leadId: true,
      lead: { select: { status: true } },
    },
  },
} satisfies Prisma.FieldVisitCaptureInclude;
type VisitRow = Prisma.FieldVisitCaptureGetPayload<{
  include: typeof visitInclude;
}>;

/** What makes two visits "the same salon": the registered salon, the lead, or (for unknown shops) the spot (~100 m). */
const placeKey = (v: {
  salonId: string | null;
  lat: number;
  lng: number;
  visit: { leadId: string | null };
}) => v.salonId ?? v.visit.leadId ?? `${v.lat.toFixed(3)},${v.lng.toFixed(3)}`;

const stayMinutes = (v: { arrivedAt: Date | null; departedAt: Date | null }) =>
  v.arrivedAt && v.departedAt
    ? (v.departedAt.getTime() - v.arrivedAt.getTime()) / 60_000
    : null;

/** Start of the day, week (Monday) or month an Indian date falls in. */
export function periodKey(day: string, period: FieldReportPeriod): string {
  if (period === 'daily') return day;
  if (period === 'monthly') return day.slice(0, 7);
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Field Intelligence for admins. Every read goes through `access`; precise routes and photos are also audited. */
@Injectable()
export class FieldAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: FieldSettingsService,
    private readonly sessions: FieldSessionsService,
    private readonly live: FieldLiveService,
    private readonly ocr: FieldOcrService,
    private readonly storage: PrivateObjectStorageService,
  ) {}

  /** Roles are re-read from the database: the token only says what they were at sign-in. */
  async access(user: AuthenticatedUser): Promise<{ canConfigure: boolean }> {
    const roles = (
      await this.prisma.userRole.findMany({
        where: { userId: user.id, salonId: null },
        select: { role: true },
      })
    )
      .map((r) => r.role)
      .filter((r) => user.roles.includes(r));
    const canConfigure = FIELD_CONFIG_ROLES.some((r) => roles.includes(r));
    if (
      !canConfigure &&
      !(
        roles.includes(Role.SALES_ADMIN) &&
        (await this.settings.get()).salesManagersCanView
      )
    )
      throw new AppException(
        FieldErrorCode.FORBIDDEN,
        'You do not have access to Field Intelligence.',
        HttpStatus.FORBIDDEN,
      );
    return { canConfigure };
  }

  async configure(user: AuthenticatedUser): Promise<void> {
    if (!(await this.access(user)).canConfigure)
      throw new AppException(
        FieldErrorCode.FORBIDDEN,
        'Only admins and co-founders can change this.',
        HttpStatus.FORBIDDEN,
      );
  }

  private notFound(what: string) {
    return new AppException(
      FieldErrorCode.NOT_FOUND,
      `${what} not found.`,
      HttpStatus.NOT_FOUND,
    );
  }

  private range(f: { from?: string; to?: string }, defaultDays = 7) {
    const to = f.to ?? fieldDateKey(new Date());
    const from =
      f.from ??
      fieldDateKey(
        new Date(fieldDayStart(to).getTime() - (defaultDays - 1) * DAY),
      );
    const start = fieldDayStart(from);
    const end = new Date(fieldDayStart(to).getTime() + DAY);
    const days = (end.getTime() - start.getTime()) / DAY;
    if (days < 1 || days > FIELD_MAX_RANGE_DAYS)
      throw new AppException(
        'VALIDATION_ERROR',
        days < 1
          ? 'The start date must be before the end date.'
          : 'Choose at most one year.',
        HttpStatus.BAD_REQUEST,
      );
    return { from, to, start, end, within: { gte: start, lt: end } };
  }

  private who(f: FieldFilters): Prisma.EmployeeProfileWhereInput {
    return {
      ...(f.employeeId ? { id: f.employeeId } : {}),
      ...(f.territory
        ? { territory: { equals: f.territory, mode: 'insensitive' } }
        : {}),
    };
  }
  private inCity(f: FieldFilters) {
    return f.city
      ? { city: { equals: f.city, mode: 'insensitive' as const } }
      : {};
  }

  // ---------- Set-up ----------

  async meta(user: AuthenticatedUser): Promise<FieldAdminMetaDto> {
    const { canConfigure } = await this.access(user);
    const [settings, profiles, cities] = await Promise.all([
      this.settings.get(),
      this.prisma.employeeProfile.findMany({
        where: {
          user: {
            status: UserStatus.ACTIVE,
            roles: { some: { role: Role.FIELD_EXECUTIVE, salonId: null } },
          },
        },
        select: { ...employeeSelect, fieldEnrollment: true },
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.fieldVisitCapture.findMany({
        where: { city: { not: null } },
        distinct: ['city'],
        select: { city: true },
      }),
    ]);
    const sessionCities = await this.prisma.fieldTrackingSession.findMany({
      where: { city: { not: null } },
      distinct: ['city'],
      select: { city: true },
    });
    const unique = (values: Array<string | null>) =>
      [...new Set(values.filter((v): v is string => !!v))].sort();
    return {
      canConfigure,
      settings,
      employees: profiles.map((p) => ({
        ...toEmployee(p),
        enabled: !!p.fieldEnrollment?.enabled,
        hours: hoursOf(p.fieldEnrollment?.hours),
        noticeAcceptedAt:
          p.fieldEnrollment?.noticeVersion === FIELD_NOTICE_VERSION
            ? (p.fieldEnrollment.noticeAcceptedAt?.toISOString() ?? null)
            : null,
      })),
      cities: unique([...cities, ...sessionCities].map((c) => c.city)),
      territories: unique(profiles.map((p) => p.territory)),
      ocrEnabled: this.ocr.enabled,
    };
  }

  async updateSettings(user: AuthenticatedUser, input: FieldSettings) {
    await this.configure(user);
    return this.settings.update(input, user.id);
  }

  async enroll(
    user: AuthenticatedUser,
    employeeProfileId: string,
    input: FieldEnrollmentInput,
  ): Promise<{ saved: true }> {
    await this.configure(user);
    const profile = await this.prisma.employeeProfile.findFirst({
      where: {
        id: employeeProfileId,
        user: {
          roles: { some: { role: Role.FIELD_EXECUTIVE, salonId: null } },
        },
      },
      select: { id: true },
    });
    if (!profile) throw this.notFound('Field employee');
    const data = {
      enabled: input.enabled,
      updatedByUserId: user.id,
      ...(input.hours !== undefined
        ? { hours: input.hours ?? Prisma.DbNull }
        : {}),
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.fieldTrackingEnrollment.upsert({
        where: { employeeProfileId },
        create: { employeeProfileId, ...data },
        update: data,
      });
      if (!input.enabled) {
        const open = await tx.fieldTrackingSession.findMany({
          where: { employeeProfileId, endedAt: null },
        });
        for (const s of open)
          await this.sessions.close(tx, s, 'SWITCHED_OFF', new Date());
      }
      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          action: input.enabled
            ? 'FIELD_TRACKING_ENABLED'
            : 'FIELD_TRACKING_DISABLED',
          entityType: 'EMPLOYEE_PROFILE',
          entityId: employeeProfileId,
          metadata: { hours: input.hours ?? null },
        },
      });
    });
    this.live.changed();
    return { saved: true };
  }

  // ---------- Live ----------

  async liveView(f: FieldFilters, now = new Date()): Promise<FieldLiveDto> {
    const dayStart = fieldDayStart(fieldDateKey(now));
    const s = await this.settings.get();
    const enrolled = await this.prisma.fieldTrackingEnrollment.findMany({
      where: {
        enabled: true,
        employeeProfile: {
          ...this.who(f),
          user: { status: UserStatus.ACTIVE },
        },
      },
      include: { employeeProfile: { select: employeeSelect } },
    });
    const ids = enrolled.map((e) => e.employeeProfileId);
    const [today, visits, events] = await Promise.all([
      this.prisma.fieldTrackingSession.findMany({
        where: { employeeProfileId: { in: ids }, startedAt: { gte: dayStart } },
        orderBy: { startedAt: 'asc' },
      }),
      this.prisma.fieldVisitCapture.groupBy({
        by: ['employeeProfileId'],
        where: {
          employeeProfileId: { in: ids },
          capturedAt: { gte: dayStart },
        },
        _count: { _all: true },
      }),
      this.prisma.fieldTrackingEvent.findMany({
        where: {
          employeeProfileId: { in: ids },
          type: { in: ALERT_TYPES },
          occurredAt: { gte: new Date(now.getTime() - DAY) },
        },
        include: { employeeProfile: { select: employeeSelect } },
        orderBy: { occurredAt: 'desc' },
        take: 50,
      }),
    ]);
    const employees = enrolled
      .map((e) => {
        const mine = today.filter(
          (t) => t.employeeProfileId === e.employeeProfileId,
        );
        const last = mine[mine.length - 1] ?? null;
        const { status, reason } = liveStatus(
          last,
          fieldWorkWindow(now, this.settings.hoursFor(s, e.hours)).within,
          e.noticeVersion === FIELD_NOTICE_VERSION,
          s.offlineMinutes,
          now,
        );
        return {
          employee: toEmployee(e.employeeProfile),
          status,
          reason,
          lat: last?.lastLat ?? null,
          lng: last?.lastLng ?? null,
          accuracy: last?.lastAccuracy ?? null,
          city: last?.city ?? null,
          lastLocationAt: last?.lastPointAt?.toISOString() ?? null,
          lastSeenAt: last?.lastSeenAt.toISOString() ?? null,
          onDutySince: mine[0]?.startedAt.toISOString() ?? null,
          distanceMetersToday: Math.round(
            mine.reduce((a, m) => a + m.distanceMeters, 0),
          ),
          visitsToday:
            visits.find((v) => v.employeeProfileId === e.employeeProfileId)
              ?._count._all ?? 0,
          suspectedMock: !!last?.lastMocked,
        };
      })
      .filter((e) => !f.city || e.city?.toLowerCase() === f.city.toLowerCase())
      .sort((a, b) => a.employee.name.localeCompare(b.employee.name));
    const shown = new Set(employees.map((e) => e.employee.id));
    return {
      generatedAt: now.toISOString(),
      employees,
      alerts: events
        .filter((e) => shown.has(e.employeeProfileId))
        .map((e) => this.eventDto(e)),
    };
  }

  private eventDto(
    e: Prisma.FieldTrackingEventGetPayload<{
      include: { employeeProfile: { select: typeof employeeSelect } };
    }>,
  ): FieldAlertDto {
    return {
      id: e.id,
      type: e.type as FieldEventType,
      employee: toEmployee(e.employeeProfile),
      at: e.occurredAt.toISOString(),
      detail: e.detail,
    };
  }

  // ---------- Route, visits, photo ----------

  async route(
    user: AuthenticatedUser,
    employeeProfileId: string,
    date: string,
  ): Promise<FieldRouteDto> {
    const employee = await this.prisma.employeeProfile.findUnique({
      where: { id: employeeProfileId },
      select: employeeSelect,
    });
    if (!employee) throw this.notFound('Employee');
    const { within } = this.range({ from: date, to: date });
    const [points, sessions, visits, events] = await Promise.all([
      this.prisma.fieldLocationPoint.findMany({
        where: { session: { employeeProfileId, startedAt: within } },
        orderBy: { recordedAt: 'asc' },
        take: 5000,
      }),
      this.prisma.fieldTrackingSession.aggregate({
        where: { employeeProfileId, startedAt: within },
        _sum: { distanceMeters: true },
      }),
      this.visits({ employeeId: employeeProfileId, from: date, to: date }),
      this.prisma.fieldTrackingEvent.findMany({
        where: { employeeProfileId, occurredAt: within },
        include: { employeeProfile: { select: employeeSelect } },
        orderBy: { occurredAt: 'asc' },
        take: 500,
      }),
      this.audit(user, 'FIELD_ROUTE_VIEWED', employeeProfileId, { date }),
    ]);
    return {
      employee: toEmployee(employee),
      date,
      distanceMeters: Math.round(sessions._sum.distanceMeters ?? 0),
      points: points.map((p) => ({
        at: p.recordedAt.toISOString(),
        lat: p.lat,
        lng: p.lng,
        accuracy: p.accuracy,
        speedKmh: p.speedKmh === null ? null : Math.round(p.speedKmh),
        motion: p.motion as FieldMotion,
        mocked: p.status === 'MOCKED',
      })),
      visits: visits.reverse(),
      events: events.map((e) => this.eventDto(e)),
    };
  }

  private audit(
    user: AuthenticatedUser,
    action: string,
    entityId: string,
    metadata?: Prisma.InputJsonObject,
  ) {
    return this.prisma.auditLog.create({
      data: {
        actorUserId: user.id,
        action,
        entityType: 'FIELD_TRACKING',
        entityId,
        metadata,
      },
    });
  }

  async visits(f: FieldFilters): Promise<FieldVisitDto[]> {
    const { within } = this.range(f);
    const rows = await this.prisma.fieldVisitCapture.findMany({
      where: {
        capturedAt: within,
        employeeProfile: this.who(f),
        ...this.inCity(f),
      },
      include: visitInclude,
      orderBy: { capturedAt: 'desc' },
      take: LIST_LIMIT,
    });
    const flags = await this.prisma.fieldTrackingFlag.groupBy({
      by: ['visitId'],
      where: { visitId: { in: rows.map((r) => r.visitId) }, status: 'OPEN' },
      _count: { _all: true },
    });
    const open = new Map(flags.map((x) => [x.visitId, x._count._all]));
    return rows.map((r) => this.visitDto(r, open.get(r.visitId) ?? 0));
  }

  private visitDto(r: VisitRow, openFlags: number): FieldVisitDto {
    const stay = stayMinutes(r);
    return {
      id: r.visitId,
      employee: toEmployee(r.employeeProfile),
      shopName: r.visit.shopName,
      salonId: r.salonId,
      leadId: r.visit.leadId,
      leadStatus: r.visit.lead?.status ?? null,
      city: r.city,
      lat: r.lat,
      lng: r.lng,
      accuracy: Math.round(r.accuracy),
      capturedAt: r.capturedAt.toISOString(),
      receivedAt: r.receivedAt.toISOString(),
      hasPhoto: !!r.photoKey,
      distanceMeters:
        r.distanceMeters === null ? null : Math.round(r.distanceMeters),
      withinGeofence: r.withinGeofence,
      durationMinutes: stay === null ? null : Math.round(stay),
      ocr: {
        status: r.ocrStatus,
        text: r.ocrText,
        matchPercent: r.ocrMatch === null ? null : Math.round(r.ocrMatch * 100),
      },
      openFlags,
    };
  }

  async photo(user: AuthenticatedUser, visitId: string): Promise<Buffer> {
    const row = await this.prisma.fieldVisitCapture.findUnique({
      where: { visitId },
      select: { photoKey: true },
    });
    const body = row?.photoKey ? await this.storage.get(row.photoKey) : null;
    if (!body) throw this.notFound('Photo');
    await this.audit(user, 'FIELD_VISIT_PHOTO_VIEWED', visitId);
    return body;
  }

  // ---------- Suspicious activity ----------

  async flags(f: FieldFlagQuery): Promise<FieldFlagDto[]> {
    const { within } = this.range(f);
    const rows = await this.prisma.fieldTrackingFlag.findMany({
      where: {
        occurredAt: within,
        employeeProfile: this.who(f),
        ...(f.status ? { status: f.status } : {}),
        ...(f.type ? { type: f.type } : {}),
      },
      include: { employeeProfile: { select: employeeSelect } },
      orderBy: { occurredAt: 'desc' },
      take: LIST_LIMIT,
    });
    const ids = (pick: (r: (typeof rows)[number]) => string | null) => [
      ...new Set(rows.map(pick).filter((v): v is string => !!v)),
    ];
    const [visits, sessions, reviewers] = await Promise.all([
      this.prisma.fieldVisitCapture.findMany({
        where: { visitId: { in: ids((r) => r.visitId) } },
        select: {
          visitId: true,
          city: true,
          visit: { select: { shopName: true } },
        },
      }),
      this.prisma.fieldTrackingSession.findMany({
        where: { id: { in: ids((r) => r.sessionId) } },
        select: { id: true, city: true },
      }),
      this.prisma.user.findMany({
        where: { id: { in: ids((r) => r.reviewedByUserId) } },
        select: {
          id: true,
          email: true,
          employeeProfile: { select: { fullName: true } },
        },
      }),
    ]);
    const visit = new Map(visits.map((v) => [v.visitId, v]));
    const session = new Map(sessions.map((v) => [v.id, v]));
    const reviewer = new Map(
      reviewers.map((u) => [u.id, u.employeeProfile?.fullName ?? u.email]),
    );
    return rows
      .filter((r) => {
        if (!f.city) return true;
        const city =
          visit.get(r.visitId ?? '')?.city ??
          session.get(r.sessionId ?? '')?.city;
        return city?.toLowerCase() === f.city.toLowerCase();
      })
      .map((r) => ({
        id: r.id,
        type: r.type as FieldFlagType,
        severity: r.severity as FieldSeverity,
        status: r.status as FieldFlagStatus,
        employee: toEmployee(r.employeeProfile),
        visitId: r.visitId,
        shopName: visit.get(r.visitId ?? '')?.visit.shopName ?? null,
        at: r.occurredAt.toISOString(),
        detail: r.detail,
        reviewNote: r.reviewNote,
        reviewedAt: r.reviewedAt?.toISOString() ?? null,
        reviewedBy: reviewer.get(r.reviewedByUserId ?? '') ?? null,
      }));
  }

  async reviewFlag(
    user: AuthenticatedUser,
    id: string,
    input: FieldFlagReview,
  ): Promise<{ saved: true }> {
    const row = await this.prisma.fieldTrackingFlag.findUnique({
      where: { id },
    });
    if (!row) throw this.notFound('Report');
    const reopened = input.status === 'OPEN';
    await this.prisma.$transaction([
      this.prisma.fieldTrackingFlag.update({
        where: { id },
        data: {
          status: input.status,
          reviewNote: input.note || null,
          reviewedAt: reopened ? null : new Date(),
          reviewedByUserId: reopened ? null : user.id,
        },
      }),
      this.audit(user, 'FIELD_FLAG_REVIEWED', id, {
        from: row.status,
        to: input.status,
      }),
    ]);
    this.live.changed();
    return { saved: true };
  }

  // ---------- Figures ----------

  private async figures(
    f: FieldFilters,
    r: ReturnType<FieldAdminService['range']>,
  ) {
    const employeeProfile = this.who(f);
    const [sessions, visits, created, won, flags] = await Promise.all([
      this.prisma.fieldTrackingSession.findMany({
        where: { startedAt: r.within, employeeProfile, ...this.inCity(f) },
        select: {
          employeeProfileId: true,
          startedAt: true,
          endedAt: true,
          lastSeenAt: true,
          distanceMeters: true,
        },
      }),
      this.prisma.fieldVisitCapture.findMany({
        where: { capturedAt: r.within, employeeProfile, ...this.inCity(f) },
        select: {
          employeeProfileId: true,
          capturedAt: true,
          arrivedAt: true,
          departedAt: true,
          salonId: true,
          lat: true,
          lng: true,
          visit: {
            select: { leadId: true, lead: { select: { onboardedAt: true } } },
          },
        },
      }),
      this.prisma.employeeCrmLead.findMany({
        where: { createdAt: r.within, employeeProfile, ...this.inCity(f) },
        select: { employeeProfileId: true, createdAt: true },
      }),
      this.prisma.employeeCrmLead.findMany({
        where: { onboardedAt: r.within, employeeProfile, ...this.inCity(f) },
        select: {
          employeeProfileId: true,
          onboardedAt: true,
          onboardedSalon: { select: { status: true } },
        },
      }),
      this.prisma.fieldTrackingFlag.findMany({
        where: { occurredAt: r.within, employeeProfile, status: 'OPEN' },
        select: { employeeProfileId: true, occurredAt: true },
      }),
    ]);
    return { sessions, visits, created, won, flags };
  }

  /** One row per employee and period; `bucket` decides the period. */
  private tally(
    d: Awaited<ReturnType<FieldAdminService['figures']>>,
    bucket: (at: Date) => string,
    owner: (employeeProfileId: string) => string,
  ) {
    const rows = new Map<
      string,
      Omit<FieldPerformanceRow, 'employee' | 'uniqueSalons'> & {
        employeeId: string;
        places: Set<string>;
        timedVisits: number;
      }
    >();
    const at = (employeeProfileId: string, when: Date) => {
      const employeeId = owner(employeeProfileId);
      const period = bucket(when);
      const key = `${period}|${employeeId}`;
      let row = rows.get(key);
      if (!row)
        rows.set(
          key,
          (row = {
            period,
            employeeId,
            places: new Set(),
            timedVisits: 0,
            trackedMinutes: 0,
            distanceMeters: 0,
            visits: 0,
            visitMinutes: 0,
            newLeads: 0,
            onboarded: 0,
            activated: 0,
            openFlags: 0,
          }),
        );
      return row;
    };
    for (const s of d.sessions) {
      const row = at(s.employeeProfileId, s.startedAt);
      // Late uploads must not lengthen the day, and silence at the end does not count as tracked.
      const end = Math.min(
        s.endedAt?.getTime() ?? Infinity,
        s.lastSeenAt.getTime(),
      );
      row.trackedMinutes += Math.max(0, end - s.startedAt.getTime()) / 60_000;
      row.distanceMeters += s.distanceMeters;
    }
    for (const v of d.visits) {
      const row = at(v.employeeProfileId, v.capturedAt);
      row.visits++;
      row.places.add(placeKey(v));
      const stay = stayMinutes(v);
      if (stay !== null) {
        row.visitMinutes += stay;
        row.timedVisits++;
      }
    }
    for (const l of d.created) at(l.employeeProfileId, l.createdAt).newLeads++;
    for (const l of d.won) {
      const row = at(l.employeeProfileId, l.onboardedAt!);
      row.onboarded++;
      if (l.onboardedSalon?.status === SalonStatus.ACTIVE) row.activated++;
    }
    for (const x of d.flags) at(x.employeeProfileId, x.occurredAt).openFlags++;
    return [...rows.values()].map(({ places, ...row }) => ({
      ...row,
      trackedMinutes: Math.round(row.trackedMinutes),
      distanceMeters: Math.round(row.distanceMeters),
      visitMinutes: Math.round(row.visitMinutes),
      uniqueSalons: places.size,
    }));
  }

  async overview(f: FieldFilters): Promise<FieldOverviewDto> {
    const r = this.range(f);
    const d = await this.figures(f, r);
    const [all] = this.tally(
      d,
      () => 'all',
      () => 'all',
    );
    const leads = new Map(
      d.visits
        .filter((v) => v.visit.leadId)
        .map((v) => [v.visit.leadId, !!v.visit.lead?.onboardedAt]),
    );
    const won = [...leads.values()].filter(Boolean).length;
    return {
      from: r.from,
      to: r.to,
      totals: {
        trackedMinutes: all?.trackedMinutes ?? 0,
        distanceMeters: all?.distanceMeters ?? 0,
        visits: all?.visits ?? 0,
        uniqueSalons: all?.uniqueSalons ?? 0,
        visitMinutes: all?.visitMinutes ?? 0,
        newLeads: all?.newLeads ?? 0,
        onboarded: all?.onboarded ?? 0,
        activated: all?.activated ?? 0,
        openFlags: all?.openFlags ?? 0,
        averageVisitMinutes: all?.timedVisits
          ? Math.round(all.visitMinutes / all.timedVisits)
          : null,
        visitedLeads: leads.size,
        visitedLeadsOnboarded: won,
        visitConversionPercent: leads.size
          ? Math.round((won / leads.size) * 100)
          : null,
      },
    };
  }

  async report(q: FieldReportQuery): Promise<FieldPerformanceRow[]> {
    const { period, ...f } = q;
    const d = await this.figures(f, this.range(f, period === 'daily' ? 7 : 90));
    const rows = this.tally(
      d,
      (at) => periodKey(fieldDateKey(at), period),
      (id) => id,
    );
    const people = new Map(
      (
        await this.prisma.employeeProfile.findMany({
          where: { id: { in: [...new Set(rows.map((r) => r.employeeId))] } },
          select: employeeSelect,
        })
      ).map((p) => [p.id, toEmployee(p)]),
    );
    return rows
      .filter((r) => people.has(r.employeeId))
      .map((row) => ({
        period: row.period,
        employee: people.get(row.employeeId)!,
        trackedMinutes: row.trackedMinutes,
        distanceMeters: row.distanceMeters,
        visits: row.visits,
        uniqueSalons: row.uniqueSalons,
        visitMinutes: row.visitMinutes,
        newLeads: row.newLeads,
        onboarded: row.onboarded,
        activated: row.activated,
        openFlags: row.openFlags,
      }))
      .sort(
        (a, b) =>
          b.period.localeCompare(a.period) ||
          a.employee.name.localeCompare(b.employee.name),
      );
  }

  async export(
    user: AuthenticatedUser,
    q: FieldExportQuery,
  ): Promise<{ body: Buffer; name: string; type: string }> {
    const { dataset, format, period, ...f } = q;
    const when = (iso: string) =>
      new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    let rows: Array<Record<string, string | number | null>>;
    if (dataset === 'performance')
      rows = (await this.report({ ...f, period })).map((r) => ({
        Period: r.period,
        Employee: r.employee.name,
        'Employee ID': r.employee.code,
        Territory: r.employee.territory,
        'Hours tracked': Math.round(r.trackedMinutes / 6) / 10,
        'Distance (km)': Math.round(r.distanceMeters / 100) / 10,
        'Salon visits': r.visits,
        'Unique salons': r.uniqueSalons,
        'Minutes at salons': r.visitMinutes,
        'New leads': r.newLeads,
        Onboarded: r.onboarded,
        Activated: r.activated,
        'Open review items': r.openFlags,
      }));
    else if (dataset === 'visits')
      rows = (await this.visits(f)).map((v) => ({
        'Taken at (IST)': when(v.capturedAt),
        Employee: v.employee.name,
        'Employee ID': v.employee.code,
        Territory: v.employee.territory,
        Salon: v.shopName,
        Registered: v.salonId ? 'Yes' : 'No',
        'Lead status': v.leadStatus,
        City: v.city,
        Latitude: v.lat,
        Longitude: v.lng,
        'GPS accuracy (m)': v.accuracy,
        'Distance from salon (m)': v.distanceMeters,
        'Inside salon area': v.withinGeofence ? 'Yes' : 'No',
        'Minutes at salon': v.durationMinutes,
        'Name match (%)': v.ocr.matchPercent,
        'Open review items': v.openFlags,
      }));
    else
      rows = (await this.flags(f)).map((x) => ({
        'When (IST)': when(x.at),
        Employee: x.employee.name,
        'Employee ID': x.employee.code,
        'What was noticed': FIELD_FLAG_LABELS[x.type],
        Importance: x.severity,
        Detail: x.detail,
        Salon: x.shopName,
        'Review status': x.status,
        'Reviewed by': x.reviewedBy,
        Note: x.reviewNote,
      }));
    await this.audit(user, 'FIELD_REPORT_EXPORTED', dataset, {
      ...f,
      format,
      rows: rows.length,
    });
    const name = `fastque-field-${dataset}-${fieldDateKey(new Date())}.${format}`;
    if (format === 'xlsx')
      return {
        body: toXlsx(rows),
        name,
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      };
    const cell = (v: string | number | null) => {
      const text = v === null ? '' : String(v);
      // A salon name such as "=1+1" must stay text when the file is opened in Excel.
      const safe =
        typeof v === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
      return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const head = rows.length ? Object.keys(rows[0]) : ['No rows'];
    return {
      body: Buffer.from(
        '\ufeff' +
          [
            head.map(cell).join(','),
            ...rows.map((r) => head.map((h) => cell(r[h])).join(',')),
          ].join('\r\n'),
      ),
      name,
      type: 'text/csv; charset=utf-8',
    };
  }
}
