"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  FIELD_FLAG_LABELS,
  FIELD_PATHS as P,
  FIELD_REPORT_PERIODS,
  FIELD_STATUSES,
  FIELD_STATUS_LABELS,
  fieldDateKey,
  fieldSettingsSchema,
  type FieldAdminMetaDto,
  type FieldAlertDto,
  type FieldEmployeeAdminDto,
  type FieldEventType,
  type FieldFlagDto,
  type FieldFlagStatus,
  type FieldLiveDto,
  type FieldOverviewDto,
  type FieldPerformanceRow,
  type FieldReportPeriod,
  type FieldRouteDto,
  type FieldSettings,
  type FieldStatus,
  type FieldVisitDto,
  type FieldWorkHours,
  FIELD_EARLIEST_START,
  FIELD_LATEST_END,
} from "@barbercue/shared";
import { apiFetch, apiFetchBlob } from "../../../lib/api";
import { DataTable, Drawer, Empty, ErrorBox, Kpi, LevelPill, Panel, Skeleton } from "../visitor-intel/parts";
import { fmtAgo, fmtDateTime, fmtNum, fmtPct, fmtTime, viDownload } from "../visitor-intel/vi-api";
import s from "../visitor-intel/vi.module.css";
import { FieldMap, type MapMark } from "./FieldMap";
import { fieldPath, fmtKm, fmtMeters, fmtMinutes, query, useField, type FieldQuery } from "./field-api";
import f from "./fi.module.css";

export type FieldFilterState = { from: string; to: string; employeeId: string; city: string; territory: string };

const STATUS_COLOR: Record<FieldStatus, string> = {
  ACTIVE: "#4fd1a1",
  TRAVELLING: "#6bb8ff",
  STATIONARY: "#ffc566",
  OFFLINE: "#8e8ea0",
  TRACKING_DISABLED: "#ff7b7b",
  OFF_DUTY: "#55555f",
};
const EVENT_TEXT: Record<FieldEventType, string> = {
  PERMISSION_REVOKED: "Location permission removed",
  PERMISSION_REDUCED: "Only approximate location allowed",
  PERMISSION_GRANTED: "Location permission given",
  GPS_DISABLED: "Phone location switched off",
  GPS_ENABLED: "Phone location switched on",
  SESSION_STARTED: "Working day started",
  SESSION_ENDED: "Working day ended",
  INTERRUPTED: "Tracking interrupted",
  RESUMED: "Tracking resumed",
};
const errorText = (e: unknown) => (e instanceof Error && e.message ? e.message : "This did not work. Please try again.");

/** Loading, one steady error, or the data. The last good data stays on screen when a refresh fails. */
function Loaded<T>({ q, children }: { q: FieldQuery<T>; children: (data: T) => ReactNode }) {
  return (
    <>
      {q.error && <ErrorBox message={q.data ? `${q.error.replace(/\.?$/, ".")} Showing the last loaded data.` : q.error} onRetry={q.reload} />}
      {q.data ? <div className={q.stale ? f.stale : undefined} aria-busy={q.stale}>{children(q.data)}</div> : !q.error && <Skeleton height={140} count={2} />}
    </>
  );
}

function ExportButtons({ dataset, filters, period }: { dataset: "performance" | "visits" | "flags"; filters: FieldFilterState; period?: FieldReportPeriod }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (format: "xlsx" | "csv") => {
    setBusy(true);
    setError(null);
    try {
      await viDownload(fieldPath(`${P.reports}/${P.export}${query({ ...filters, dataset, format, period })}`), `fastque-field-${dataset}.${format}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {error && <span role="alert" className={s.down}>{error}</span>}
      <button type="button" className={`${s.btn} ${s.btnSm}`} disabled={busy} onClick={() => void run("xlsx")}>Excel</button>
      <button type="button" className={`${s.btn} ${s.btnSm}`} disabled={busy} onClick={() => void run("csv")}>CSV</button>
    </>
  );
}

function Alerts({ items }: { items: FieldAlertDto[] }) {
  if (!items.length) return <Empty title="Nothing to report" />;
  return (
    <ul className={f.alerts}>
      {items.map((a) => (
        <li key={a.id}>
          <strong>{a.employee.name}</strong>: {EVENT_TEXT[a.type]}
          {a.detail && <span className={s.muted}>. {a.detail}</span>}
          <time dateTime={a.at}>{fmtDateTime(a.at)}</time>
        </li>
      ))}
    </ul>
  );
}

// ---------- Live map ----------

export function LiveTab({ filters, revision, onRoute }: { filters: FieldFilterState; revision: number; onRoute: (employeeId: string) => void }) {
  const { employeeId, city, territory } = filters;
  const q = useField<FieldLiveDto>(fieldPath(`${P.live}${query({ employeeId, city, territory })}`), { pollMs: 60_000, revision });
  const [selected, setSelected] = useState<string | null>(null);
  const marks = useMemo<MapMark[]>(
    () =>
      (q.data?.employees ?? []).flatMap((e) =>
        e.lat === null || e.lng === null || e.status === "OFF_DUTY"
          ? []
          : [{ key: e.employee.id, lat: e.lat, lng: e.lng, color: STATUS_COLOR[e.status], accuracy: e.accuracy, radius: e.employee.id === selected ? 13 : 9, label: `${e.employee.name}: ${FIELD_STATUS_LABELS[e.status]}, updated ${e.lastLocationAt ? fmtAgo(e.lastLocationAt) : "never"}` }],
      ),
    [q.data, selected],
  );
  return (
    <Loaded q={q}>
      {(d) => (
        <>
          <div className={`${s.kpiGrid} ${s.kpiSection}`}>
            {FIELD_STATUSES.map((st) => <Kpi key={st} label={FIELD_STATUS_LABELS[st]} value={d.employees.filter((e) => e.status === st).length} />)}
            <Kpi label="Visits today" value={d.employees.reduce((n, e) => n + e.visitsToday, 0)} />
          </div>
          <div className={f.split}>
            <FieldMap marks={marks} fitKey={`${employeeId}|${city}|${territory}|${marks.length > 0}`} label="Map of employees on duty" onSelect={setSelected} />
            <div className={f.people}>
              {d.employees.length === 0 && <Empty title="No one here yet">Switch on field employees in Settings.</Empty>}
              {d.employees.map((e) => (
                <button key={e.employee.id} type="button" className={`${f.person} ${selected === e.employee.id ? f.personOn : ""}`} onClick={() => setSelected(e.employee.id)} onDoubleClick={() => onRoute(e.employee.id)}>
                  <span className={f.status} style={{ background: STATUS_COLOR[e.status] }} />
                  <span>
                    <strong>{e.employee.name}</strong> · {FIELD_STATUS_LABELS[e.status]}
                    <small>{[e.reason, e.lastLocationAt ? `Last location ${fmtAgo(e.lastLocationAt)}` : null, e.accuracy ? `within ${fmtMeters(e.accuracy)}` : null, e.city].filter(Boolean).join(" · ")}</small>
                    {e.suspectedMock && <small className={s.down}>The phone reported a simulated location</small>}
                  </span>
                  <small>{e.visitsToday} {e.visitsToday === 1 ? "visit" : "visits"}<br />{fmtKm(e.distanceMetersToday)}</small>
                </button>
              ))}
              {selected && d.employees.some((e) => e.employee.id === selected) && <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => onRoute(selected)}>See the route</button>}
            </div>
          </div>
          <div style={{ marginTop: 14 }}><Panel title="Alerts today" subtitle="Interruptions, permission changes and phones with location switched off"><Alerts items={d.alerts} /></Panel></div>
        </>
      )}
    </Loaded>
  );
}

// ---------- Routes ----------

export function RoutesTab({ employeeId, maxAccuracy }: { employeeId: string; maxAccuracy: number }) {
  const today = fieldDateKey(new Date());
  const [date, setDate] = useState(today);
  const q = useField<FieldRouteDto>(employeeId ? fieldPath(`${P.routes}/${employeeId}${query({ date })}`) : null);
  if (!employeeId) return <Empty title="Choose an employee">Their route for the day appears here.</Empty>;
  return (
    <Panel title="Route of the day" actions={<input type="date" className={s.input} aria-label="Date" max={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />}>
      <Loaded q={q}>{(d) => <RouteView key={`${d.employee.id}|${d.date}`} route={d} maxAccuracy={maxAccuracy} />}</Loaded>
    </Panel>
  );
}

function RouteView({ route, maxAccuracy }: { route: FieldRouteDto; maxAccuracy: number }) {
  // Weak-GPS points would draw spikes across the city, so they are left out of the line.
  const points = useMemo(() => route.points.filter((p) => p.accuracy !== null && p.accuracy <= maxAccuracy), [route.points, maxAccuracy]);
  const last = Math.max(0, points.length - 1);
  const [at, setAt] = useState(last);
  const [playing, setPlaying] = useState(false);
  const [visit, setVisit] = useState<FieldVisitDto | null>(null);
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => setAt((n) => Math.min(last, n + 1)), Math.max(40, Math.min(250, 20_000 / Math.max(1, last))));
    return () => window.clearInterval(id);
  }, [playing, last]);
  const here = points[Math.min(at, last)];
  const running = playing && at < last;
  const marks = useMemo<MapMark[]>(
    () => [
      ...route.visits.map((v) => ({ key: v.id, lat: v.lat, lng: v.lng, color: "#ff6f91", square: true, label: `${v.shopName}, ${fmtTime(v.capturedAt)}` })),
      ...points.filter((p) => p.mocked).map((p) => ({ key: `m${p.at}`, lat: p.lat, lng: p.lng, color: "#ff7b7b", radius: 6, label: `Simulated location reported, ${fmtTime(p.at)}` })),
      ...(here ? [{ key: "here", lat: here.lat, lng: here.lng, color: "#4fd1a1", radius: 10, label: `${route.employee.name}, ${fmtTime(here.at)}` }] : []),
    ],
    [route, points, here],
  );
  const lines = useMemo(() => {
    const all = points.map((p) => [p.lat, p.lng] as [number, number]);
    return [{ points: all, color: "#6bb8ff", opacity: 0.35 }, { points: all.slice(0, at + 1), color: "#6bb8ff" }];
  }, [points, at]);
  const choose = useCallback((key: string) => setVisit(route.visits.find((v) => v.id === key) ?? null), [route.visits]);
  if (!route.points.length && !route.visits.length) return <Empty title="No route on this day">There was no tracking, or the history has passed its retention period.</Empty>;
  return (
    <>
      <FieldMap marks={marks} lines={lines} fitKey={`${route.employee.id}|${route.date}`} label="Route on the map" onSelect={choose} />
      {points.length > 1 && (
        <div className={f.player}>
          <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => { if (running) setPlaying(false); else { if (at >= last) setAt(0); setPlaying(true); } }}>
            {running ? "Pause" : "Play"}
          </button>
          <input type="range" min={0} max={last} value={at} aria-label="Time of day" aria-valuetext={here ? fmtTime(here.at) : undefined} onChange={(e) => { setPlaying(false); setAt(Number(e.target.value)); }} />
          <span>{here ? `${fmtTime(here.at)} · ${here.motion === "MOVING" ? "moving" : "standing still"}` : ""}</span>
        </div>
      )}
      <p className={s.note}>{`${fmtKm(route.distanceMeters)} travelled · ${route.visits.length} ${route.visits.length === 1 ? "visit" : "visits"} · ${route.points.length} locations. Distance is estimated from GPS.`}</p>
      <div className={s.grid2} style={{ marginTop: 14 }}>
        <Panel title="Visits">
          {route.visits.length ? (
            <ul className={f.alerts}>
              {route.visits.map((v) => <li key={v.id}><button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setVisit(v)}>{v.shopName}</button><time dateTime={v.capturedAt}>{fmtTime(v.capturedAt)} · stayed {fmtMinutes(v.durationMinutes)}</time></li>)}
            </ul>
          ) : <Empty title="No visits" />}
        </Panel>
        <Panel title="What happened"><Alerts items={route.events} /></Panel>
      </div>
      {visit && <VisitDrawer visit={visit} onClose={() => setVisit(null)} />}
    </>
  );
}

// ---------- Visits ----------

function Photo({ visit }: { visit: FieldVisitDto }) {
  const [state, setState] = useState<{ url: string | null; error: string | null }>({ url: null, error: null });
  useEffect(() => {
    if (!visit.hasPhoto) return;
    let url: string | null = null;
    let gone = false;
    apiFetchBlob(fieldPath(`${P.visits}/${visit.id}/${P.photo}`)).then(
      ({ blob }) => {
        if (gone) return;
        url = URL.createObjectURL(blob);
        setState({ url, error: null });
      },
      (e: unknown) => !gone && setState({ url: null, error: errorText(e) }),
    );
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [visit.id, visit.hasPhoto]);
  if (!visit.hasPhoto) return <Empty title="Photo deleted">It passed its retention period.</Empty>;
  if (state.error) return <ErrorBox message={state.error} />;
  if (!state.url) return <Skeleton height={240} />;
  // eslint-disable-next-line @next/next/no-img-element -- private image from an authenticated request
  return <img src={state.url} alt={`Storefront photo of ${visit.shopName}`} className={f.photo} />;
}

const OCR_TEXT: Record<string, string> = { PENDING: "Not read yet", DONE: "Read", NO_TEXT: "No name could be read", FAILED: "Could not be read", OFF: "Not read (switched off)" };

export function VisitDrawer({ visit: v, onClose }: { visit: FieldVisitDto; onClose: () => void }) {
  return (
    <Drawer title={v.shopName} onClose={onClose}>
      <Photo visit={v} />
      <dl className={f.facts}>
        <dt>Employee</dt><dd>{v.employee.name} ({v.employee.code})</dd>
        <dt>Taken</dt><dd>{fmtDateTime(v.capturedAt)}</dd>
        <dt>Received</dt><dd>{fmtDateTime(v.receivedAt)}</dd>
        <dt>Coordinates</dt><dd><a href={`https://www.openstreetmap.org/?mlat=${v.lat}&mlon=${v.lng}#map=18/${v.lat}/${v.lng}`} target="_blank" rel="noreferrer">{v.lat.toFixed(6)}, {v.lng.toFixed(6)}</a> (within {fmtMeters(v.accuracy)})</dd>
        <dt>Salon</dt><dd>{v.salonId ? "Registered on FastQue" : v.leadId ? `Prospect in the CRM${v.leadStatus ? ` (${v.leadStatus.replace(/_/g, " ").toLowerCase()})` : ""}` : "Not registered"}{v.distanceMeters !== null && `, ${fmtMeters(v.distanceMeters)} away`}{!v.withinGeofence && v.distanceMeters !== null && ", outside the allowed distance"}</dd>
        <dt>Time at the salon</dt><dd>{v.durationMinutes === null ? "Not enough tracking data" : fmtMinutes(v.durationMinutes)}</dd>
        <dt>Name on the photo</dt><dd>{OCR_TEXT[v.ocr.status] ?? v.ocr.status.replace(/_/g, " ").toLowerCase()}{v.ocr.matchPercent !== null && ` (${v.ocr.matchPercent}% alike)`}{v.ocr.text && <><br /><span className={s.muted}>Read: {v.ocr.text}</span></>}</dd>
        <dt>To review</dt><dd>{v.openFlags || "Nothing"}</dd>
      </dl>
    </Drawer>
  );
}

export function VisitsTab({ filters, ocrEnabled }: { filters: FieldFilterState; ocrEnabled: boolean }) {
  const q = useField<FieldVisitDto[]>(fieldPath(`${P.visits}${query(filters)}`));
  const [open, setOpen] = useState<FieldVisitDto | null>(null);
  const marks = useMemo<MapMark[]>(() => (q.data ?? []).map((v) => ({ key: v.id, lat: v.lat, lng: v.lng, color: "#ff6f91", square: true, label: `${v.shopName}, ${v.employee.name}, ${fmtDateTime(v.capturedAt)}` })), [q.data]);
  const choose = useCallback((key: string) => setOpen(q.data?.find((v) => v.id === key) ?? null), [q.data]);
  return (
    <Loaded q={q}>
      {(rows) => (
        <>
          <FieldMap marks={marks} fitKey={JSON.stringify([filters, rows.length > 0])} label="Map of salon visits" onSelect={choose} />
          <div style={{ marginTop: 14 }}>
            <Panel title={`${fmtNum(rows.length)} ${rows.length === 1 ? "visit" : "visits"}`} subtitle={ocrEnabled ? "Open a visit to see its photo" : "Open a visit to see its photo. Reading salon names from photos is switched off on the server."} actions={<ExportButtons dataset="visits" filters={filters} />}>
              <DataTable
                rows={rows}
                onRowClick={setOpen}
                emptyText="No visits for these filters."
                columns={[
                  { key: "shop", label: "Salon", value: (v) => v.shopName, render: (v) => <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setOpen(v)}>{v.shopName}</button> },
                  { key: "who", label: "Employee", value: (v) => v.employee.name },
                  { key: "at", label: "Taken", value: (v) => v.capturedAt, render: (v) => fmtDateTime(v.capturedAt) },
                  { key: "city", label: "City", value: (v) => v.city },
                  { key: "dist", label: "From salon", value: (v) => v.distanceMeters, render: (v) => <span className={v.distanceMeters !== null && !v.withinGeofence ? s.down : undefined}>{fmtMeters(v.distanceMeters)}</span>, num: true },
                  { key: "stay", label: "Stayed", value: (v) => v.durationMinutes, render: (v) => fmtMinutes(v.durationMinutes), num: true },
                  { key: "flags", label: "To review", value: (v) => v.openFlags, num: true },
                ]}
              />
            </Panel>
          </div>
          {open && <VisitDrawer visit={open} onClose={() => setOpen(null)} />}
        </>
      )}
    </Loaded>
  );
}

// ---------- Review ----------

const FLAG_STATUS: Record<FieldFlagStatus, string> = { OPEN: "To review", CLEARED: "Looks fine", CONFIRMED: "Problem confirmed" };

export function ReviewTab({ filters }: { filters: FieldFilterState }) {
  const [status, setStatus] = useState<FieldFlagStatus>("OPEN");
  const q = useField<FieldFlagDto[]>(fieldPath(`${P.flags}${query({ ...filters, status })}`));
  return (
    <>
      <div className={s.banner}>These are reasons to take a second look, not proof that anyone did something wrong. Weak GPS, tall buildings and dead batteries cause many of them. Ask the employee before you decide.</div>
      <Panel
        title="Suspicious activity"
        actions={
          <>
            <select className={s.select} aria-label="Review status" value={status} onChange={(e) => setStatus(e.target.value as FieldFlagStatus)}>
              {Object.entries(FLAG_STATUS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            <ExportButtons dataset="flags" filters={filters} />
          </>
        }
      >
        <Loaded q={q}>{(rows) => (rows.length ? <div className={s.stack}>{rows.map((r) => <Flag key={`${r.id}|${r.status}`} flag={r} onDone={q.reload} />)}</div> : <Empty title={status === "OPEN" ? "Nothing to review" : "None"} />)}</Loaded>
      </Panel>
    </>
  );
}

function Flag({ flag: r, onDone }: { flag: FieldFlagDto; onDone: () => void }) {
  const [note, setNote] = useState(r.reviewNote ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (status: FieldFlagStatus) => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(fieldPath(`${P.flags}/${r.id}`), { method: "PATCH", body: JSON.stringify({ status, note: note.trim() }) });
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className={f.flag}>
      <h3>{FIELD_FLAG_LABELS[r.type]} <LevelPill level={r.severity} /></h3>
      <p className={s.muted}>{[r.employee.name, r.shopName, fmtDateTime(r.at)].filter(Boolean).join(" · ")}</p>
      <p>{r.detail}</p>
      {r.reviewedAt && <p className={s.muted}>{`${FLAG_STATUS[r.status]}, ${r.reviewedBy ?? "admin"}, ${fmtDateTime(r.reviewedAt)}`}</p>}
      {error && <ErrorBox message={error} />}
      <div className={s.row}>
        <input className={s.input} aria-label="Note" placeholder="Note (optional)" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        {r.status !== "CLEARED" && <button type="button" className={`${s.btn} ${s.btnSm}`} disabled={busy} onClick={() => void save("CLEARED")}>Looks fine</button>}
        {r.status !== "CONFIRMED" && <button type="button" className={`${s.btn} ${s.btnSm} ${s.btnDanger}`} disabled={busy} onClick={() => void save("CONFIRMED")}>Confirm problem</button>}
        {r.status !== "OPEN" && <button type="button" className={`${s.btn} ${s.btnSm}`} disabled={busy} onClick={() => void save("OPEN")}>Review again</button>}
      </div>
    </article>
  );
}

// ---------- Performance ----------

export function PerformanceTab({ filters }: { filters: FieldFilterState }) {
  const [period, setPeriod] = useState<FieldReportPeriod>("daily");
  const totals = useField<FieldOverviewDto>(fieldPath(`${P.overview}${query(filters)}`));
  const rows = useField<FieldPerformanceRow[]>(fieldPath(`${P.reports}${query({ ...filters, period })}`));
  return (
    <>
      <Loaded q={totals}>
        {({ totals: t }) => (
          <div className={`${s.kpiGrid} ${s.kpiSection}`}>
            <Kpi label="Salon visits" value={t.visits} />
            <Kpi label="Different salons" value={t.uniqueSalons} />
            <Kpi label="Average visit" value={t.averageVisitMinutes} format={fmtMinutes} help="Time near the salon, from tracked locations" />
            <Kpi label="Distance" value={t.distanceMeters} format={fmtKm} help="Estimated from GPS" />
            <Kpi label="Time tracked" value={t.trackedMinutes} format={fmtMinutes} />
            <Kpi label="New leads" value={t.newLeads} />
            <Kpi label="Salons onboarded" value={t.onboarded} />
            <Kpi label="Salons activated" value={t.activated} />
            <Kpi label="Visited leads that joined" value={t.visitConversionPercent} format={fmtPct} help={`${t.visitedLeadsOnboarded} of ${t.visitedLeads} leads visited in this period are onboarded today`} />
            <Kpi label="To review" value={t.openFlags} />
          </div>
        )}
      </Loaded>
      <Panel
        title="By employee"
        actions={
          <>
            <select className={s.select} aria-label="Report period" value={period} onChange={(e) => setPeriod(e.target.value as FieldReportPeriod)}>
              {FIELD_REPORT_PERIODS.map((p) => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}
            </select>
            <ExportButtons dataset="performance" filters={filters} period={period} />
          </>
        }
      >
        <Loaded q={rows}>
          {(list) => (
            <DataTable
              rows={list}
              emptyText="No field work for these filters."
              columns={[
                { key: "period", label: "Period", value: (r) => r.period },
                { key: "who", label: "Employee", value: (r) => r.employee.name },
                { key: "visits", label: "Visits", value: (r) => r.visits, num: true },
                { key: "unique", label: "Different salons", value: (r) => r.uniqueSalons, num: true },
                { key: "stay", label: "Time in salons", value: (r) => r.visitMinutes, render: (r) => fmtMinutes(r.visitMinutes), num: true },
                { key: "dist", label: "Distance", value: (r) => r.distanceMeters, render: (r) => fmtKm(r.distanceMeters), num: true },
                { key: "tracked", label: "Tracked", value: (r) => r.trackedMinutes, render: (r) => fmtMinutes(r.trackedMinutes), num: true },
                { key: "leads", label: "New leads", value: (r) => r.newLeads, num: true },
                { key: "onboarded", label: "Onboarded", value: (r) => r.onboarded, num: true },
                { key: "activated", label: "Activated", value: (r) => r.activated, num: true },
                { key: "flags", label: "To review", value: (r) => r.openFlags, num: true },
              ]}
            />
          )}
        </Loaded>
      </Panel>
    </>
  );
}

// ---------- Settings ----------

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
type NumberKey = { [K in keyof FieldSettings]: FieldSettings[K] extends number ? K : never }[keyof FieldSettings];
const NUMBERS: ReadonlyArray<readonly [NumberKey, string]> = [
  ["movingIntervalSec", "Record every … seconds while moving (30 to 60)"],
  ["stationaryIntervalSec", "Record every … seconds while standing still (120 to 300)"],
  ["uploadIntervalSec", "Send every … seconds (30 to 900; higher costs less)"],
  ["geofenceMeters", "Allowed distance from the salon, metres"],
  ["maxAccuracyMeters", "Weakest GPS accepted, metres"],
  ["maxSpeedKmh", "Fastest believable speed, km/h"],
  ["offlineMinutes", "Show as offline after … minutes"],
  ["interruptionMinutes", "Raise an interruption after … minutes"],
  ["repeatVisitHours", "Same salon again within … hours needs review"],
  ["locationRetentionDays", "Delete location history after … days"],
  ["photoRetentionDays", "Delete visit photos after … days"],
];

function DayPicker({ value, onChange, disabled }: { value: number[]; onChange: (d: number[]) => void; disabled?: boolean }) {
  return (
    <div className={s.chips} role="group" aria-label="Working days">
      {DAYS.map((d, i) => (
        <button key={d} type="button" disabled={disabled} aria-pressed={value.includes(i)} className={`${s.chip} ${value.includes(i) ? s.chipOn : ""}`} onClick={() => onChange(value.includes(i) ? value.filter((x) => x !== i) : [...value, i].sort())}>
          {d}
        </button>
      ))}
    </div>
  );
}

export function SettingsTab({ meta, onSaved }: { meta: FieldAdminMetaDto; onSaved: () => void }) {
  const [form, setForm] = useState<FieldSettings>(meta.settings);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const locked = !meta.canConfigure;
  const save = async () => {
    const parsed = fieldSettingsSchema.safeParse(form);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const name = NUMBERS.find(([k]) => k === issue.path[0])?.[1];
      setMessage({ ok: false, text: name ? `${name}: ${issue.message}` : issue.message });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await apiFetch(fieldPath(P.settings), { method: "PUT", body: JSON.stringify(parsed.data) });
      setMessage({ ok: true, text: "Saved. New working hours apply from the next working day an employee starts." });
      onSaved();
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {locked && <div className={s.banner}>Only the platform admin and co-founders can change these settings.</div>}
      <Panel title="Field employees" subtitle="Nobody is tracked until you switch them on here and they agree to the notice in the app">
        {meta.employees.length === 0 && <Empty title="No field employees yet">Add them in Field CRM first.</Empty>}
        {meta.employees.map((e) => <EmployeeRow key={`${e.id}|${e.enabled}|${JSON.stringify(e.hours)}`} employee={e} company={meta.settings} locked={locked} onSaved={onSaved} />)}
      </Panel>
      <Panel title="Company rules" subtitle="Times are Indian Standard Time. Staff are never tracked before 7:00 AM or after 9:00 PM.">
        <div className={s.form}>
          <label className={s.field}>Work starts<input type="time" min={FIELD_EARLIEST_START} max={FIELD_LATEST_END} className={s.input} disabled={locked} value={form.workStart} onChange={(e) => setForm({ ...form, workStart: e.target.value })} /></label>
          <label className={s.field}>Work ends<input type="time" min={FIELD_EARLIEST_START} max={FIELD_LATEST_END} className={s.input} disabled={locked} value={form.workEnd} onChange={(e) => setForm({ ...form, workEnd: e.target.value })} /></label>
        </div>
        <div style={{ margin: "12px 0" }}><DayPicker value={form.workDays} disabled={locked} onChange={(workDays) => setForm({ ...form, workDays })} /></div>
        <div className={s.form}>
          {NUMBERS.map(([key, label]) => (
            <label key={key} className={s.field}>{label}<input type="number" className={s.input} disabled={locked} value={Number.isNaN(form[key]) ? "" : form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.valueAsNumber })} /></label>
          ))}
        </div>
        <label className={s.check} style={{ margin: "14px 0" }}>
          <input type="checkbox" disabled={locked} checked={form.salesManagersCanView} onChange={(e) => setForm({ ...form, salesManagersCanView: e.target.checked })} />
          Sales managers may open Field Intelligence
        </label>
        {message && (message.ok ? <p role="status" className={s.up}>{message.text}</p> : <ErrorBox message={message.text} />)}
        {!locked && <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save rules"}</button>}
      </Panel>
    </>
  );
}

function EmployeeRow({ employee: e, company, locked, onSaved }: { employee: FieldEmployeeAdminDto; company: FieldSettings; locked: boolean; onSaved: () => void }) {
  const [hours, setHours] = useState<FieldWorkHours | null>(e.hours);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (enabled: boolean, next: FieldWorkHours | null) => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(fieldPath(`${P.employees}/${e.id}`), { method: "PUT", body: JSON.stringify({ enabled, hours: next }) });
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const own = hours ?? { start: company.workStart, end: company.workEnd, days: company.workDays };
  return (
    <div className={f.employee}>
      <div>
        <strong>{e.name}</strong> <span className={s.muted}>{[e.code, e.territory].filter(Boolean).join(" · ")}</span>
        <div className={s.muted}>
          {e.enabled ? (e.noticeAcceptedAt ? `Agreed to the notice on ${fmtDateTime(e.noticeAcceptedAt)}` : "Switched on, waiting for the employee to agree in the app") : "Off"}
          {e.hours && ` · own hours ${e.hours.start} to ${e.hours.end}`}
        </div>
        {error && <ErrorBox message={error} />}
        {editing && (
          <div className={s.stack} style={{ marginTop: 10 }}>
            <div className={s.row}>
              <input type="time" min={FIELD_EARLIEST_START} max={FIELD_LATEST_END} className={s.input} aria-label="Own start" value={own.start} onChange={(ev) => setHours({ ...own, start: ev.target.value })} />
              <input type="time" min={FIELD_EARLIEST_START} max={FIELD_LATEST_END} className={s.input} aria-label="Own end" value={own.end} onChange={(ev) => setHours({ ...own, end: ev.target.value })} />
            </div>
            <DayPicker value={own.days} onChange={(days) => setHours({ ...own, days })} />
            <div className={s.row}>
              <button type="button" className={`${s.btn} ${s.btnSm}`} disabled={busy} onClick={() => void send(e.enabled, own)}>Save own hours</button>
              <button type="button" className={`${s.btn} ${s.btnSm}`} disabled={busy} onClick={() => void send(e.enabled, null)}>Use company hours</button>
            </div>
          </div>
        )}
      </div>
      {!locked && (
        <div className={s.row}>
          <button type="button" className={`${s.btn} ${s.btnSm}`} aria-expanded={editing} onClick={() => setEditing(!editing)}>Hours</button>
          <button type="button" className={`${s.btn} ${s.btnSm} ${e.enabled ? s.btnDanger : s.btnPrimary}`} disabled={busy} onClick={() => void send(!e.enabled, e.hours)}>{e.enabled ? "Switch off" : "Switch on"}</button>
        </div>
      )}
    </div>
  );
}
