import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  BookingErrorCode,
  BookingStatus,
  InvoiceStatus,
  MORNING_REPORT_HOUR,
  MORNING_REPORT_MIN_PHOTOS,
  MORNING_REPORT_UNTIL_HOUR,
  NotificationCategory,
  QueueEntryStatus,
  SalonStatus,
  decimalStringToPaise,
  paiseToRupees,
  pushCopyFor,
  reportMoney,
  type MorningReportDto,
  type MorningTaskDto,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AppException } from '../common/exceptions/app.exception';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { DbDeadlineSchedulerService } from '../common/db-deadline-scheduler/db-deadline-scheduler.service';
import {
  addZonedCalendarDays,
  resolveSalonTimeZone,
  utcToZonedDateStr,
  zonedDateToDayOfWeek,
  zonedHourOf,
  zonedWallTimeToUtc,
} from '../common/timezone/timezone';
import { shopClock } from '../common/timezone/shop-clock';
import { PushDispatchService } from '../push-notifications/push-dispatch.service';
import { WinBackService } from '../dashboard-customers/win-back.service';

const MONDAY = 1;
const hourText = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

const salonSelect = {
  id: true,
  name: true,
  currency: true,
  timezone: true,
  lat: true,
  lng: true,
  morningReportDate: true,
  ownerUserId: true,
  owner: { select: { preferredLanguage: true } },
  city: { select: { countryCode: true } },
} satisfies Prisma.SalonSelect;
type SalonRow = Prisma.SalonGetPayload<{ select: typeof salonSelect }>;

const zoneOf = (salon: SalonRow) =>
  resolveSalonTimeZone({
    timezone: salon.timezone,
    countryCode: salon.city.countryCode,
  });

/** When this shop's next report is due: now if this morning's is still open, else the next morning. */
export function nextReportAt(
  sentFor: string | null,
  zone: string,
  now: Date,
): Date | null {
  const today = utcToZonedDateStr(now, zone);
  const hour = zonedHourOf(now, zone);
  if (sentFor !== today && hour < MORNING_REPORT_UNTIL_HOUR) {
    return hour >= MORNING_REPORT_HOUR
      ? now
      : zonedWallTimeToUtc(today, hourText(MORNING_REPORT_HOUR), zone);
  }
  return zonedWallTimeToUtc(
    addZonedCalendarDays(today, 1),
    hourText(MORNING_REPORT_HOUR),
    zone,
  );
}

/** A quiet shop is not woken every day: without bookings, visits or open answers it hears from us on Mondays only. */
export function worthSending(report: MorningReportDto): boolean {
  return (
    report.today.bookings > 0 ||
    report.yesterday.customers > 0 ||
    (report.yesterday.earnings ?? 0) > 0 ||
    report.tasks.some((t) => t.task === 'visit_checks') ||
    (zonedDateToDayOfWeek(report.date) === MONDAY && report.tasks.length > 0)
  );
}

/**
 * "Good morning": today's bookings, yesterday's customers and recorded earnings, and what to do today.
 * The dashboard shows it as a card; owners with the app also get it once a day on the phone.
 */
@Injectable()
export class MorningReportService {
  private readonly logger = new Logger(MorningReportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly salonAccess: SalonAccessService,
    private readonly winBack: WinBackService,
    private readonly push: PushDispatchService,
    @Optional() private readonly deadlineScheduler?: DbDeadlineSchedulerService,
  ) {}

  onModuleInit(): void {
    this.deadlineScheduler?.register({
      name: 'morning-report',
      domain: 'booking',
      nextDueAt: () => this.findNextDueAt(),
      runDue: async () => {
        const count = await this.sendDue();
        if (count > 0) this.logger.log(`Sent ${count} morning report(s).`);
      },
    });
  }

  async get(userId: string, salonId: string): Promise<MorningReportDto> {
    await this.salonAccess.assertOwnerAccess(userId, salonId);
    const salon = await this.prisma.salon.findUniqueOrThrow({
      where: { id: salonId },
      select: salonSelect,
    });
    const zone = zoneOf(salon);
    if (!zone) {
      throw new AppException(
        BookingErrorCode.SALON_TIMEZONE_REQUIRED,
        'Set your shop’s timezone so the dashboard can show today’s numbers correctly.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    return this.build(salon, zone, new Date());
  }

  // ---------- the message in the morning ----------

  /** Open shops whose owner has the app on a phone. */
  private shops(): Promise<SalonRow[]> {
    return this.prisma.salon.findMany({
      where: {
        status: SalonStatus.ACTIVE,
        owner: { deletedAt: null, pushDevices: { some: {} } },
      },
      select: salonSelect,
    });
  }

  async findNextDueAt(now: Date = new Date()): Promise<Date | null> {
    const times = (await this.shops()).flatMap((salon) => {
      const zone = zoneOf(salon);
      const at = zone && nextReportAt(salon.morningReportDate, zone, now);
      return at ? [at.getTime()] : [];
    });
    return times.length ? new Date(Math.min(...times)) : null;
  }

  /** Returns how many owners got a message. */
  async sendDue(now: Date = new Date()): Promise<number> {
    let count = 0;
    for (const salon of await this.shops()) {
      const zone = zoneOf(salon);
      if (!zone) continue;
      if (nextReportAt(salon.morningReportDate, zone, now) !== now) continue;
      try {
        if (await this.sendTo(salon, zone, now)) count += 1;
      } catch (err) {
        // One shop's trouble must not cost the others their report.
        this.logger.warn(
          `Morning report left out for a shop: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
      }
    }
    return count;
  }

  private async sendTo(
    salon: SalonRow,
    zone: string,
    now: Date,
  ): Promise<boolean> {
    const today = utcToZonedDateStr(now, zone);
    // Marked first: two servers can never send it twice, and a failure is not repeated all morning.
    const claim = await this.prisma.salon.updateMany({
      where: { id: salon.id, morningReportDate: salon.morningReportDate },
      data: { morningReportDate: today },
    });
    if (claim.count === 0) return false;
    if (
      !(await this.push.isPushAllowed(
        salon.ownerUserId,
        NotificationCategory.REMINDERS,
      ))
    )
      return false;
    const report = await this.build(salon, zone, now);
    if (!worthSending(report)) return false;
    const { earnings } = report.yesterday;
    await this.push.dispatchToUser(salon.ownerUserId, {
      ...pushCopyFor(salon.owner.preferredLanguage).morningReport({
        shopName: salon.name,
        bookings: report.today.bookings,
        firstTime: report.today.firstAt
          ? shopClock(new Date(report.today.firstAt), zone)
          : null,
        customers: report.yesterday.customers,
        earnings: earnings ? reportMoney(earnings, report.currency) : null,
        tasks: report.tasks,
      }),
      data: { type: 'shop.morning_report', salonId: salon.id },
      channelId: 'booking-updates',
      sound: 'default',
      expiresAt:
        zonedWallTimeToUtc(
          today,
          hourText(MORNING_REPORT_UNTIL_HOUR + 1),
          zone,
        ) ?? undefined,
    });
    return true;
  }

  // ---------- the numbers ----------

  private async build(
    salon: SalonRow,
    zone: string,
    now: Date,
  ): Promise<MorningReportDto> {
    const salonId = salon.id;
    const date = utcToZonedDateStr(now, zone);
    const midnight = (days: number) =>
      zonedWallTimeToUtc(addZonedCalendarDays(date, days), '00:00', zone)!;
    const today = { gte: midnight(0), lt: midnight(1) };
    const yesterday = { gte: midnight(-1), lt: midnight(0) };

    const [
      bookings,
      queueVisits,
      bookedVisits,
      payments,
      everPaid,
      openVisits,
      unpaid,
      photos,
      offers,
      winBack,
    ] = await Promise.all([
      this.prisma.booking.findMany({
        where: {
          salonId,
          slotStart: today,
          status: { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
        },
        select: { slotStart: true },
        orderBy: { slotStart: 'asc' },
      }),
      this.prisma.queueEntry.count({
        where: {
          salonId,
          status: QueueEntryStatus.COMPLETED,
          serviceCompletedAt: yesterday,
        },
      }),
      // Closed with "yes, came": such a visit never went through the Live Queue.
      this.prisma.booking.count({
        where: {
          salonId,
          status: BookingStatus.COMPLETED,
          slotStart: yesterday,
          queueEntries: { none: { status: QueueEntryStatus.COMPLETED } },
        },
      }),
      this.prisma.invoicePayment.groupBy({
        by: ['kind'],
        where: { salonId, recordedAt: yesterday },
        _sum: { amount: true },
      }),
      this.prisma.invoicePayment.findFirst({
        where: { salonId },
        select: { id: true },
      }),
      this.prisma.booking.count({
        where: {
          salonId,
          status: BookingStatus.CONFIRMED,
          slotEnd: { lte: now },
          queueEntries: {
            none: {
              status: {
                in: [
                  QueueEntryStatus.WAITING,
                  QueueEntryStatus.CALLED,
                  QueueEntryStatus.IN_SERVICE,
                ],
              },
            },
          },
        },
      }),
      this.unpaidInvoices(salonId),
      this.prisma.photo.count({ where: { salonId } }),
      this.prisma.offer.count({
        where: {
          salonId,
          status: 'ACTIVE',
          validFrom: { lte: now },
          validTo: { gt: now },
        },
      }),
      this.winBack.waiting(salonId, now),
    ]);

    const paise = payments.reduce(
      (sum, p) =>
        sum +
        (p.kind === 'REFUND' ? -1 : 1) *
          decimalStringToPaise((p._sum.amount ?? 0).toString()),
      0,
    );
    const tasks: Array<MorningTaskDto | false> = [
      openVisits > 0 && { task: 'visit_checks', count: openVisits },
      (salon.lat === null || salon.lng === null) && {
        task: 'location',
        count: 0,
      },
      unpaid > 0 && { task: 'unpaid', count: unpaid },
      winBack > 0 && { task: 'win_back', count: winBack },
      photos < MORNING_REPORT_MIN_PHOTOS && { task: 'photos', count: 0 },
      offers === 0 && { task: 'offer', count: 0 },
      bookings.length === 0 && { task: 'share', count: 0 },
    ];
    return {
      salonId,
      salonName: salon.name,
      currency:
        salon.currency ?? (salon.city.countryCode === 'IN' ? 'INR' : null),
      date,
      today: {
        bookings: bookings.length,
        firstAt:
          bookings.find((b) => b.slotStart > now)?.slotStart.toISOString() ??
          null,
        timezone: zone,
      },
      yesterday: {
        customers: queueVisits + bookedVisits,
        earnings: everPaid ? paiseToRupees(paise) : null,
      },
      tasks: tasks.filter((t): t is MorningTaskDto => t !== false),
    };
  }

  /** Invoices of the last 30 days the customer has not paid in full. */
  private async unpaidInvoices(salonId: string): Promise<number> {
    const rows = await this.prisma.$queryRaw<{ cnt: number }[]>(Prisma.sql`
      SELECT COUNT(*)::int AS cnt
      FROM "invoices" i
      LEFT JOIN (
        SELECT "invoiceId", SUM(CASE WHEN "kind" = 'PAYMENT' THEN "amount" ELSE -"amount" END) AS net
        FROM "invoice_payments" WHERE "salonId" = ${salonId} GROUP BY "invoiceId"
      ) p ON p."invoiceId" = i."id"
      WHERE i."salonId" = ${salonId} AND i."status"::text = ${InvoiceStatus.ISSUED}
        AND i."total" - COALESCE(p.net, 0) > 0
        AND i."issuedAt" > (now() AT TIME ZONE 'UTC') - interval '30 days'
    `);
    return rows[0]?.cnt ?? 0;
  }
}
