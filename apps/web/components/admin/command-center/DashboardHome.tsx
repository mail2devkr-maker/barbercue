"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ADMIN_PATHS,
  type AdminDashboardDto,
  type AdminExecutiveOverviewDto,
  type AdminKpiValue,
  type AdminTimeseriesDto,
  type AdminTodayDto,
  type Role,
} from "@barbercue/shared";
import { apiFetch, ApiError } from "../../../lib/api";
import { Icon, type IconName } from "../../owner/icons";
import { ComboChart, type ComboSeries } from "../charts/ComboChart";
import { bucketLabel, formatterFor } from "../charts/chart-config";
import { formatRangeLabel } from "../shop-activity-range";
import { formatCount, formatHours, formatInr, formatPercent } from "./format";
import { OUTCOMES, outcomeTotal, quickActionsFor, shareText, shortChange, timeAgo, todayLines } from "./dashboard-data";
import css from "./dashboard.module.css";

const BASE = `${ADMIN_PATHS.admin}/${ADMIN_PATHS.analytics}`;
const TODAY_REFRESH_MS = 60_000;
const CITY_ROWS = 6;
const SERVICE_ROWS = 6;

const TREND_COLORS: Record<string, string> = {
  appointmentsBooked: "var(--dash-booked)",
  appointmentsCompleted: "var(--dash-completed)",
  cancelled: "var(--dash-cancelled)",
  noShow: "var(--dash-noshow)",
  completedServiceValuePaise: "var(--dash-completed)",
};
const TREND_LABELS: Record<string, string> = {
  appointmentsBooked: "Booked",
  appointmentsCompleted: "Completed",
  cancelled: "Cancelled",
  noShow: "No-show",
  completedServiceValuePaise: "Completed service value",
};

const minutesText = (v: number) => `${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(v)} min`;

function Change({ value, unit = "number", goodWhen = "up", suffix }: { value: AdminKpiValue; unit?: "number" | "points"; goodWhen?: "up" | "down"; suffix?: string }) {
  const c = shortChange(value, unit, goodWhen);
  return (
    <span className={css.change} data-good={c.good === null ? undefined : c.good}>
      {c.direction === "up" && <span aria-hidden="true">▲ </span>}
      {c.direction === "down" && <span aria-hidden="true">▼ </span>}
      {c.text}
      {suffix && c.direction !== "none" && <span className={css.changeVs}> {suffix}</span>}
    </span>
  );
}

function CardHead({ icon, title, sub, id, children, tone = "brand" }: { icon: IconName; title: string; sub?: ReactNode; id: string; children?: ReactNode; tone?: string }) {
  return (
    <div className={css.cardHead}>
      <span className={css.badge} data-tone={tone}><Icon name={icon} size={19} /></span>
      <div className={css.cardTitles}>
        <h2 id={id}>{title}</h2>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </div>
  );
}

function Donut({ outcomes }: { outcomes: AdminDashboardDto["outcomes"] }) {
  const total = outcomeTotal(outcomes);
  const r = 62;
  const length = 2 * Math.PI * r;
  const parts = OUTCOMES.filter((o) => outcomes[o.key] > 0);
  const gap = parts.length > 1 ? 2.5 : 0;
  const arcs = parts.map((o, i) => ({
    ...o,
    start: (parts.slice(0, i).reduce((sum, p) => sum + outcomes[p.key], 0) / total) * length,
    size: (outcomes[o.key] / total) * length,
  }));
  return (
    <div className={css.outcome}>
      <svg viewBox="0 0 160 160" className={css.donut} role="img" aria-label={`${formatCount(total)} appointments: ${OUTCOMES.map((o) => `${o.label} ${outcomes[o.key]}`).join(", ")}`}>
        <circle cx="80" cy="80" r={r} fill="none" stroke="var(--os-surface-2)" strokeWidth="25" />
        {arcs.map((a) => (
          <circle
            key={a.key}
            cx="80"
            cy="80"
            r={r}
            fill="none"
            stroke={a.color}
            strokeWidth="25"
            strokeDasharray={`${Math.max(1, a.size - gap)} ${length}`}
            strokeDashoffset={-a.start}
            transform="rotate(-90 80 80)"
          >
            <title>{`${a.label}: ${formatCount(outcomes[a.key])} (${shareText(outcomes[a.key], total)})`}</title>
          </circle>
        ))}
        <text x="80" y="80" textAnchor="middle" className={css.donutTotal}>{formatCount(total)}</text>
        <text x="80" y="98" textAnchor="middle" className={css.donutSub}>appointments</text>
      </svg>
      <ul className={css.outcomeList}>
        {OUTCOMES.map((o) => (
          <li key={o.key}>
            <span className={css.dot} style={{ background: o.color }} aria-hidden="true" />
            <span>{o.label}</span>
            <strong>{formatCount(outcomes[o.key])}</strong>
            <span className={css.share}>{shareText(outcomes[o.key], total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The admin home dashboard (owner's design, Dec 2026). Every figure is live: the executive overview it
 * is given plus GET admin/analytics/{dashboard,timeseries,today}. A part that fails says so on its own
 * card and never hides the others.
 */
export function DashboardHome({ overview, roles, delegated, onExport }: { overview: AdminExecutiveOverviewDto; roles: Role[]; delegated: readonly string[]; onExport: () => void }) {
  const { from, to, kpis } = overview;
  const [extra, setExtra] = useState<{ key: string; data: AdminDashboardDto | null; trend: AdminTimeseriesDto | null } | null>(null);
  const [today, setToday] = useState<{ data: AdminTodayDto; at: number } | null>(null);
  const [todayError, setTodayError] = useState<string | null>(null);
  const [mode, setMode] = useState<"count" | "value">("count");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [allCities, setAllCities] = useState(false);
  const [allServices, setAllServices] = useState(false);

  // Reloaded with the overview (a refresh gives it a new timestamp).
  const key = `${from}:${to}:${overview.generatedAt}`;
  useEffect(() => {
    let cancelled = false;
    const range = { from, to };
    const orNull = <T,>(p: Promise<T>) => p.catch(() => null);
    void Promise.all([
      orNull(apiFetch<AdminDashboardDto>(`${BASE}/${ADMIN_PATHS.dashboard}?${new URLSearchParams(range)}`)),
      orNull(
        apiFetch<AdminTimeseriesDto>(
          `${BASE}/${ADMIN_PATHS.timeseries}?${new URLSearchParams({ ...range, granularity: from === to || days(from, to) <= 92 ? "day" : "week", metrics: "appointmentsBooked,appointmentsCompleted,cancelled,noShow,completedServiceValuePaise" })}`,
        ),
      ),
    ]).then(([data, trend]) => {
      if (!cancelled) setExtra({ key, data, trend });
    });
    return () => {
      cancelled = true;
    };
  }, [from, to, key]);

  const loadToday = useCallback(async () => {
    try {
      setToday({ data: await apiFetch<AdminTodayDto>(`${BASE}/${ADMIN_PATHS.today}`), at: Date.now() });
      setTodayError(null);
    } catch (e) {
      setTodayError(e instanceof ApiError ? e.message : "Could not load today's activity.");
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the server, then every minute
    void loadToday();
    const timer = window.setInterval(() => {
      if (typeof document === "undefined" || !document.hidden) void loadToday();
    }, TODAY_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [loadToday]);

  const loading = extra?.key !== key;
  const data = loading ? null : extra.data;
  const trend = loading ? null : extra.trend;
  const n = days(from, to);
  const vs = `vs previous ${n === 1 ? "day" : `${n} days`}`;
  const missing = <p className={css.note} role="status">{loading ? "Loading…" : "Could not load this part. Press Refresh to try again."}</p>;

  const cards: Array<{ label: string; icon: IconName; tone: string; text: string; change: ReactNode; title: string }> = [
    { label: "Appointments booked", icon: "calendar", tone: "brand", text: formatCount(kpis.appointmentsBooked.current ?? 0), change: <Change value={kpis.appointmentsBooked} suffix={vs} />, title: "Appointments created in the period, whatever their appointment date or outcome." },
    { label: "Completed appointments", icon: "checkCircle", tone: "good", text: formatCount(kpis.appointmentsCompleted.current ?? 0), change: <Change value={kpis.appointmentsCompleted} />, title: "Appointments dated in the period that were completed." },
    { label: "Cancelled appointments", icon: "xCircle", tone: "bad", text: formatCount(kpis.cancelled.current ?? 0), change: <Change value={kpis.cancelled} goodWhen="down" />, title: "Appointments dated in the period that were cancelled." },
    { label: "No-shows", icon: "userOff", tone: "warn", text: formatCount(kpis.noShow.current ?? 0), change: <Change value={kpis.noShow} goodWhen="down" />, title: "Appointments dated in the period where the customer did not come." },
    {
      label: "Completion rate",
      icon: "target",
      tone: "info",
      text: data?.completionRatePercent.current == null ? "—" : formatPercent(data.completionRatePercent.current),
      change: data ? <Change value={data.completionRatePercent} unit="points" /> : null,
      title: "Completed ÷ (completed + cancelled + no-show). Appointments still open are left out.",
    },
    { label: "Active salons", icon: "store", tone: "brand", text: formatCount(kpis.servingSalons.current ?? 0), change: <Change value={kpis.servingSalons} />, title: "Salons with at least one completed appointment or served walk-in in the period." },
  ];

  const trendSeries: ComboSeries[] = (trend?.series ?? [])
    .filter((s) => (s.metric === "completedServiceValuePaise") === (mode === "value"))
    .map((s) => ({
      key: s.metric,
      label: TREND_LABELS[s.metric] ?? s.label,
      values: s.values,
      type: "area",
      axis: "left",
      color: TREND_COLORS[s.metric],
      format: formatterFor(s.unit),
      integer: s.unit === "count",
    }));

  const growth: Array<{ label: string; icon: IconName; value: AdminKpiValue; title: string }> = data
    ? [
        { label: "New customers", icon: "users", value: data.newCustomers, title: "Account customers whose first completed visit was in the period." },
        { label: "New salons (onboarded)", icon: "store", value: kpis.newSalons, title: "Salons registered in the period." },
        { label: "Activated salons", icon: "bolt", value: data.activatedSalons, title: "Salons whose first-ever completed visit was in the period." },
      ]
    : [];

  const cities = data ? (allCities ? data.cities : data.cities.slice(0, CITY_ROWS)) : [];
  const services = data ? (allServices ? data.topServices : data.topServices.slice(0, SERVICE_ROWS)) : [];
  const topCount = data?.topServices[0]?.completed ?? 1;
  const total = data ? outcomeTotal(data.outcomes) : 0;

  const never = overview.adoption.counts.NEVER_ACTIVATED;
  const atRisk = overview.adoption.counts.AT_RISK;
  const cancelled = kpis.cancelled.current ?? 0;
  const noShow = kpis.noShow.current ?? 0;
  const list = (status: string) => `/dashboard/admin/bookings?${new URLSearchParams({ status, from, to })}`;
  const count = (value: number, one: string, many: string) => `${formatCount(value)} ${value === 1 ? one : many}`;
  const alerts = [
    cancelled > 0 && { key: "cancelled", tone: "bad", icon: "xCircle" as const, title: `${count(cancelled, "cancellation", "cancellations")} (${shortChange(kpis.cancelled, "number", "down").text})`, text: "See the cancelled bookings", href: list("CANCELLED") },
    noShow > 0 && { key: "noshow", tone: "warn", icon: "userOff" as const, title: `${count(noShow, "no-show", "no-shows")}${kpis.noShowRatePercent.current === null ? "" : ` (${formatPercent(kpis.noShowRatePercent.current)})`}`, text: "Consider a reminder for these salons", href: list("NO_SHOW") },
    never > 0 && { key: "never", tone: "brand", icon: "store" as const, title: `${count(never, "salon", "salons")} onboarded, not activated`, text: "Follow up with the sales team", href: "/dashboard/admin/onboarding" },
    atRisk > 0 && { key: "risk", tone: "warn", icon: "trend" as const, title: `${count(atRisk, "salon", "salons")} at risk`, text: "Visits dropped sharply from the month before", href: "/dashboard/admin/command-center/salons" },
  ].filter((a) => a !== false);

  return (
    <div className={css.home}>
      <section className={css.kpis} aria-label="Key figures for the period">
        {cards.map((c) => (
          <article key={c.label} className={css.kpi} data-tone={c.tone} title={c.title}>
            <Icon name={c.icon} size={30} className={css.kpiIcon} />
            <div>
              <h3>{c.label}</h3>
              <strong>{c.text}</strong>
              <p>{c.change}</p>
            </div>
          </article>
        ))}
      </section>

      <div className={css.rowTrend}>
        <section className={css.card} aria-labelledby="dash-trend">
          <CardHead id="dash-trend" icon="calendar" title="Bookings trend" sub={mode === "count" ? "Appointments over time" : "Completed salon service value, not FastQue revenue"}>
            <div className={css.headTools}>
              <div className={css.segment} role="group" aria-label="Show">
                <button type="button" aria-pressed={mode === "count"} onClick={() => setMode("count")}>Count</button>
                <button type="button" aria-pressed={mode === "value"} onClick={() => setMode("value")}>Revenue</button>
              </div>
              <Link href="/dashboard/admin/analytics/chart-builder?preset=bookings" className={css.iconLink} aria-label="Open Booking Trends, with salon and location filters" title="Open Booking Trends">
                <Icon name="expand" size={17} />
              </Link>
            </div>
          </CardHead>
          {trend ? (
            <ComboChart
              labels={trend.buckets.map((b) => bucketLabel(b, trend.granularity))}
              series={trendSeries}
              leftAxisLabel={mode === "count" ? "Count" : "₹ (INR)"}
              ariaLabel={`${mode === "count" ? "Appointments booked, completed, cancelled and no-show" : "Completed service value"}, ${formatRangeLabel(from, to)}`}
              height={250}
              hidden={hidden}
              onToggle={(k) =>
                setHidden((h) => {
                  const next = new Set(h);
                  if (!next.delete(k)) next.add(k);
                  return next;
                })
              }
            />
          ) : missing}
        </section>

        <section className={css.card} aria-labelledby="dash-outcome">
          <CardHead id="dash-outcome" icon="clock" title="Appointment outcome" sub={data ? <>Appointments in this period: <strong>{formatCount(total)}</strong></> : undefined} />
          {data ? <Donut outcomes={data.outcomes} /> : missing}
        </section>
      </div>

      <div className={css.rowMetrics}>
        <section className={css.card} aria-labelledby="dash-metrics">
          <CardHead id="dash-metrics" icon="chart" title="Key business metrics" sub={vs} />
          {data ? (
            <dl className={css.metrics}>
              <div data-tone="warn" title="Salon service value, not FastQue revenue. Walk-ins use the current menu price.">
                <Icon name="rupee" size={22} />
                <dt>Completed service value</dt>
                <dd>{formatInr(kpis.completedServiceValuePaise.current ?? 0)}</dd>
                <Change value={kpis.completedServiceValuePaise} />
              </div>
              <div data-tone="info" title="From joining the queue to the start of the service.">
                <Icon name="clock" size={22} />
                <dt>Avg. wait (queue)</dt>
                <dd>{data.averageWaitMinutes.current === null ? "—" : minutesText(data.averageWaitMinutes.current)}</dd>
                <Change value={data.averageWaitMinutes} goodWhen="down" />
              </div>
              <div data-tone="brand" title="Start to end of completed service sessions.">
                <Icon name="scissors" size={22} />
                <dt>Service hours</dt>
                <dd>{formatHours(kpis.completedServiceMinutes.current ?? 0)}</dd>
                <Change value={kpis.completedServiceMinutes} />
              </div>
              <div data-tone="brand" title="Customers with a FastQue account who had a completed visit in the period.">
                <Icon name="users" size={22} />
                <dt>Unique customers</dt>
                <dd>{formatCount(data.uniqueCustomers.current ?? 0)}</dd>
                <Change value={data.uniqueCustomers} />
              </div>
            </dl>
          ) : missing}
        </section>

        <section className={css.card} aria-labelledby="dash-growth">
          <CardHead id="dash-growth" icon="trend" title="Growth snapshot" sub={vs} />
          {data ? (
            <ul className={css.growth}>
              {growth.map((g) => {
                const now = g.value.current ?? 0;
                const before = g.value.previous ?? 0;
                return (
                  <li key={g.label} title={g.title}>
                    <Icon name={g.icon} size={18} />
                    <span className={css.growthLabel}>{g.label}</span>
                    <strong>{formatCount(now)}</strong>
                    <span className={css.track} title={`${formatCount(now)} now, ${formatCount(before)} before`}>
                      <span style={{ width: `${(now / Math.max(now, before, 1)) * 100}%` }} />
                    </span>
                    <Change value={g.value} />
                  </li>
                );
              })}
            </ul>
          ) : missing}
        </section>

        <section className={`${css.card} ${css.quick}`} aria-labelledby="dash-quick">
          <CardHead id="dash-quick" icon="bolt" title="Quick actions" />
          <div className={css.actions}>
            {quickActionsFor(roles, delegated).map((a) =>
              a.href ? (
                <Link key={a.id} href={a.href} className={css.action}><Icon name={a.icon} size={18} /> {a.label}</Link>
              ) : (
                <button key={a.id} type="button" className={css.action} onClick={onExport} disabled={overview.shops.length === 0} title="Salon performance for this period, as a spreadsheet file">
                  <Icon name={a.icon} size={18} /> {a.label}
                </button>
              ),
            )}
          </div>
        </section>
      </div>

      <div className={css.rowLists}>
        <section className={css.card} aria-labelledby="dash-city">
          <CardHead id="dash-city" icon="pin" title="Performance by city">
            {data && data.cities.length > CITY_ROWS && (
              <button type="button" className={css.more} aria-expanded={allCities} onClick={() => setAllCities((v) => !v)}>{allCities ? "Show fewer" : `All ${data.cities.length}`}</button>
            )}
          </CardHead>
          {data ? (
            <div className={css.tableWrap}>
              <table className={css.table}>
                <caption className={css.srOnly}>Performance by city, {formatRangeLabel(from, to)}</caption>
                <thead>
                  <tr><th scope="col">City</th><th scope="col">Salons</th><th scope="col">Bookings</th><th scope="col">Completed</th><th scope="col">Completion %</th></tr>
                </thead>
                <tbody>
                  {cities.map((c) => (
                    <tr key={c.cityId}>
                      <th scope="row">{c.city}</th>
                      <td>{formatCount(c.salons)}</td>
                      <td>{formatCount(c.bookings)}</td>
                      <td>{formatCount(c.completed)}</td>
                      <td><Rate value={c.completionRatePercent} /></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Total</th>
                    <td>{formatCount(data.cities.reduce((sum, c) => sum + c.salons, 0))}</td>
                    <td>{formatCount(total)}</td>
                    <td>{formatCount(data.outcomes.completed)}</td>
                    <td><Rate value={data.completionRatePercent.current} /></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : missing}
        </section>

        <section className={css.card} aria-labelledby="dash-services">
          <CardHead id="dash-services" icon="scissors" title="Top services" sub="Completed">
            {data && data.topServices.length > SERVICE_ROWS && (
              <button type="button" className={css.more} aria-expanded={allServices} onClick={() => setAllServices((v) => !v)}>{allServices ? "Show fewer" : "View all"}</button>
            )}
          </CardHead>
          {!data ? missing : services.length === 0 ? <p className={css.note}>No service was completed in this period.</p> : (
            <ul className={css.services}>
              {services.map((s) => (
                <li key={s.name}>
                  <span title={s.name}>{s.name}</span>
                  <span className={css.track}><span style={{ width: `${(s.completed / topCount) * 100}%` }} /></span>
                  <span className={css.serviceCount}><strong>{formatCount(s.completed)}</strong> ({s.sharePercent.toFixed(0)}%)</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={css.card} aria-labelledby="dash-today">
          <CardHead id="dash-today" icon="calendar" title="Today's activity">
            {today && !todayError && <span className={css.live} title="Refreshes every minute"><span aria-hidden="true" /> Live</span>}
          </CardHead>
          {todayError && <p className={css.note} role="alert">{todayError}</p>}
          {!today && !todayError && <p className={css.note} role="status">Loading…</p>}
          {today && (
            <ul className={css.today}>
              {todayLines(today.data).map((l) => (
                <li key={l.key} data-quiet={l.count === 0 || undefined}>
                  <span className={css.badge} data-tone={l.tone}><Icon name={l.icon} size={16} /></span>
                  <span>{l.text}</span>
                  <small>{l.lastAt ? timeAgo(l.lastAt, today.at) : ""}</small>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={css.card} aria-labelledby="dash-alerts">
          <CardHead id="dash-alerts" icon="alert" tone="bad" title="Alerts & attention" />
          {alerts.length === 0 ? <p className={css.note}>Nothing needs attention for this period.</p> : (
            <ul className={css.alerts}>
              {alerts.map((a) => (
                <li key={a.key}>
                  <Link href={a.href} data-tone={a.tone}>
                    <Icon name={a.icon} size={20} />
                    <span><strong>{a.title}</strong><small>{a.text}</small></span>
                    <Icon name="chevronRight" size={16} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function Rate({ value }: { value: number | null }) {
  if (value === null) return <span className={css.noRate} title="No finished appointments yet">—</span>;
  return (
    <span className={css.rate}>
      <span className={css.track} data-tone="good"><span style={{ width: `${value}%` }} /></span>
      {formatPercent(value)}
    </span>
  );
}

function days(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
}
