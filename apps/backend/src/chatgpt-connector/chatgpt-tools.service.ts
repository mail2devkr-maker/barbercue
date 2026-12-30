import { Injectable } from '@nestjs/common';
import {
  ADMIN_TIMESERIES_GRANULARITIES,
  ADMIN_TIMESERIES_METRICS,
  BookingStatus,
  adminAnalyticsRangeQuerySchema,
  adminFilterOptionsQuerySchema,
  adminShopActivityQuerySchema,
  adminTimeseriesQuerySchema,
} from '@barbercue/shared';
import { z, type ZodTypeAny } from 'zod';
import { AdminBookingsService } from '../admin/admin-bookings.service';
import { AdminLiveQueueService } from '../admin/admin-live-queue.service';
import { AdminOnboardingService } from '../admin/admin-onboarding.service';
import { AdminShopActivityService } from '../admin/admin-shop-activity.service';
import { AdminDashboardService } from '../admin/analytics/admin-dashboard.service';
import { AdminExecutiveOverviewService } from '../admin/analytics/admin-executive-overview.service';
import { AdminFilterOptionsService } from '../admin/analytics/admin-filter-options.service';
import { AdminShopStatusService } from '../admin/analytics/admin-shop-status.service';
import { AdminTimeseriesService } from '../admin/analytics/admin-timeseries.service';

const day = {
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  description: 'Calendar day in India time, YYYY-MM-DD.',
};
const range = {
  from: day,
  to: { ...day, description: `${day.description} Inclusive.` },
};
const text = (description: string) => ({ type: 'string', description });

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
const bookingsSchema = z.object({
  from: isoDay.optional(),
  to: isoDay.optional(),
  status: z.nativeEnum(BookingStatus).optional(),
  shop: z.string().trim().max(120).optional(),
  cursor: z.string().max(400).optional(),
});
const onboardingSchema = z.object({
  days: z.union([z.literal(30), z.literal(90), z.literal(365)]).default(90),
});
const none = z.object({});

/** Long shop lists are cut so one answer stays readable for the model; the true count is kept. */
export const MAX_ROWS = 100;
function capShops<T extends object>(report: T): T {
  const shops = (report as { shops?: unknown }).shops;
  if (!Array.isArray(shops) || shops.length <= MAX_ROWS) return report;
  return {
    ...report,
    shops: shops.slice(0, MAX_ROWS),
    shopsOmitted: shops.length - MAX_ROWS,
  };
}

interface Tool<S extends ZodTypeAny = ZodTypeAny> {
  title: string;
  description: string;
  properties: Record<string, object>;
  required?: string[];
  schema: S;
  run: (args: z.output<S>) => Promise<object>;
}

/** Ties each tool's arguments to its own schema. */
const tool = <S extends ZodTypeAny>(t: Tool<S>): Tool => t;

/**
 * What ChatGPT may ask. Every tool is one existing read-only admin report whose service never
 * returns a customer's or owner's name, phone or email. Do not add the customer, staff, CRM,
 * verification or export services here: those carry personal data.
 */
@Injectable()
export class ChatGptToolsService {
  private readonly tools: Record<string, Tool>;

  constructor(
    executive: AdminExecutiveOverviewService,
    dashboard: AdminDashboardService,
    timeseries: AdminTimeseriesService,
    activity: AdminShopActivityService,
    liveQueue: AdminLiveQueueService,
    shopStatus: AdminShopStatusService,
    bookings: AdminBookingsService,
    onboarding: AdminOnboardingService,
    options: AdminFilterOptionsService,
  ) {
    this.tools = {
      get_business_overview: tool({
        title: 'Business overview',
        description:
          'Key figures for a period compared with the period before: salons, appointments, walk-ins, cancellations, service value, adoption and the busiest salons. Fields ending in Paise are in paise: divide by 100 for rupees.',
        properties: range,
        required: ['from', 'to'],
        schema: adminAnalyticsRangeQuerySchema,
        run: async (a) => capShops(await executive.getOverview(a)),
      }),
      get_dashboard_summary: tool({
        title: 'Dashboard summary',
        description:
          'Appointment outcomes, completion rate, average wait, new customers, results by city and top services for a period.',
        properties: range,
        required: ['from', 'to'],
        schema: adminAnalyticsRangeQuerySchema,
        run: (a) => dashboard.getDashboard(a),
      }),
      get_today: tool({
        title: 'Today so far',
        description:
          'Counts since midnight in India: booked, completed, cancelled, no-show, walk-ins served and new salons.',
        properties: {},
        schema: none,
        run: () => dashboard.getToday(),
      }),
      get_trend: tool({
        title: 'Trend over time',
        description:
          'One to six metrics by day, week or month, for all salons or one salon, city or area. Get ids from find_salons or find_locations.',
        properties: {
          ...range,
          metrics: text(
            `Comma-separated, 1 to 6 of: ${ADMIN_TIMESERIES_METRICS.join(', ')}.`,
          ),
          granularity: {
            type: 'string',
            enum: [...ADMIN_TIMESERIES_GRANULARITIES],
          },
          compare: { type: 'string', enum: ['none', 'previous'] },
          salonId: text('Salon id from find_salons.'),
          cityId: text('City id from find_locations.'),
          area: text('Area name from find_locations. Needs cityId.'),
        },
        required: ['from', 'to', 'metrics'],
        schema: adminTimeseriesQuerySchema,
        run: (a) => timeseries.getSeries(a),
      }),
      get_shop_activity: tool({
        title: 'Activity by shop',
        description:
          'Bookings and queue counts for each shop in a period, busiest first.',
        properties: range,
        required: ['from', 'to'],
        schema: adminShopActivityQuerySchema,
        run: async (a) => capShops(await activity.getActivity(a)),
      }),
      get_live_queue: tool({
        title: 'Live queue',
        description:
          'Shops with customers in the queue right now: waiting, called and in service.',
        properties: {},
        schema: none,
        run: async () => capShops(await liveQueue.getLiveQueue()),
      }),
      get_shop_status: tool({
        title: 'Open and closed shops',
        description: 'Which shops are open or closed right now.',
        properties: {},
        schema: none,
        run: async () => capShops(await shopStatus.getStatus()),
      }),
      list_bookings: tool({
        title: 'List bookings',
        description:
          'Bookings across all shops, newest appointment first, 50 at a time, without customer details. Pass nextCursor as cursor for the next page.',
        properties: {
          ...range,
          status: { type: 'string', enum: Object.values(BookingStatus) },
          shop: text('Shop name or Shop ID such as BC-SHOP-000012.'),
          cursor: text('nextCursor from the previous page.'),
        },
        schema: bookingsSchema,
        run: (a) => bookings.list(a),
      }),
      get_onboarding: tool({
        title: 'New shop onboarding',
        description:
          'Shops registered in the last 30, 90 or 365 days and how far each got: verified, configured, live, first customer.',
        properties: { days: { type: 'integer', enum: [30, 90, 365] } },
        schema: onboardingSchema,
        run: async (a) => capShops(await onboarding.getOnboarding(a.days)),
      }),
      find_salons: tool({
        title: 'Find salons',
        description:
          'Find salons by name or Shop ID. Returns up to 10 with their ids.',
        properties: { q: text('Name or Shop ID.') },
        required: ['q'],
        schema: adminFilterOptionsQuerySchema,
        run: async (a) => ({ salons: await options.salons(a) }),
      }),
      find_locations: tool({
        title: 'Find cities and areas',
        description:
          'Find cities and areas that have salons. Returns up to 10 with their ids.',
        properties: { q: text('City or area name.') },
        required: ['q'],
        schema: adminFilterOptionsQuerySchema,
        run: async (a) => ({ locations: await options.locations(a) }),
      }),
    };
  }

  list() {
    return Object.entries(this.tools).map(([name, t]) => ({
      name,
      title: t.title,
      description: t.description,
      inputSchema: {
        type: 'object',
        properties: t.properties,
        ...(t.required ? { required: t.required } : {}),
        additionalProperties: false,
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    }));
  }

  has(name: string): boolean {
    return Object.keys(this.tools).includes(name);
  }

  /** Validated arguments, or the message to show the model. */
  parse(name: string, args: unknown): { args: object } | { problem: string } {
    const result = this.tools[name].schema.safeParse(args ?? {});
    if (result.success) return { args: result.data as object };
    return {
      problem: result.error.issues
        .map((i) => `${i.path.join('.') || 'arguments'}: ${i.message}`)
        .join('; '),
    };
  }

  run(name: string, args: object): Promise<object> {
    return this.tools[name].run(args);
  }
}
