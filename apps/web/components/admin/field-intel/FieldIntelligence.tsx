"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FIELD_PATHS as P, type FieldAdminMetaDto } from "@barbercue/shared";
import { getRealtimeSocket } from "../../../lib/realtime";
import { ErrorBox, Skeleton } from "../visitor-intel/parts";
import s from "../visitor-intel/vi.module.css";
import f from "./fi.module.css";
import { FIELD_PRESETS, fieldPath, presetRange, useField, type FieldPreset } from "./field-api";
import { LiveTab, PerformanceTab, ReviewTab, RoutesTab, SettingsTab, VisitsTab, type FieldFilterState } from "./tabs";

const TABS = [
  ["live", "Live map"],
  ["routes", "Routes"],
  ["visits", "Salon visits"],
  ["review", "To review"],
  ["performance", "Performance"],
  ["settings", "Settings"],
] as const;
const REFRESH_MS = 5_000;
const RECONNECT_MS = 10_000;
type Tab = (typeof TABS)[number][0];

/** Field Intelligence (docs/field-tracking/): where the field sales team is, what it visited and what needs a second look. */
export function FieldIntelligence() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname() ?? "/dashboard/admin/field-intelligence";
  const meta = useField<FieldAdminMetaDto>(fieldPath(P.me));
  const [preset, setPreset] = useState<FieldPreset>("today");
  const [custom, setCustom] = useState(() => presetRange("7d"));
  const [who, setWho] = useState({ employeeId: "", city: "", territory: "" });
  const [revision, setRevision] = useState(0);
  const [connected, setConnected] = useState(false);
  const allowed = !!meta.data;

  // The server only says "something changed"; the page then asks the API again. A slow poll is the fallback.
  useEffect(() => {
    if (!allowed) return;
    const socket = getRealtimeSocket();
    const join = () => socket.emit("join:field-intel", {}, (r: { ok: boolean } | undefined) => setConnected(!!r?.ok));
    let timer = 0;
    // At most one refresh every few seconds, however many phones report at once.
    const changed = () => {
      timer ||= window.setTimeout(() => {
        timer = 0;
        if (document.visibilityState === "visible") setRevision((r) => r + 1);
      }, REFRESH_MS);
    };
    const lost = () => setConnected(false);
    socket.on("connect", join);
    socket.on("field.live.updated", changed);
    socket.on("disconnect", lost);
    if (socket.connected) join();
    // The server drops a socket whose sign-in just expired, and Socket.IO does not retry after that.
    const retry = window.setInterval(() => {
      if (!socket.connected && !socket.active) socket.connect();
    }, RECONNECT_MS);
    return () => {
      window.clearInterval(retry);
      window.clearTimeout(timer);
      socket.off("connect", join);
      socket.off("field.live.updated", changed);
      socket.off("disconnect", lost);
    };
  }, [allowed]);

  // On a phone the tabs scroll sideways: keep the open one in view.
  const nav = useRef<HTMLElement>(null);
  const tabParam = params.get("tab");
  useEffect(() => {
    const on = nav.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (nav.current && on) nav.current.scrollLeft = on.offsetLeft - nav.current.offsetLeft - 40;
  }, [tabParam, allowed]);

  const filters = useMemo<FieldFilterState>(() => {
    const range = preset === "custom" ? custom : presetRange(preset);
    return { ...range, ...who };
  }, [preset, custom, who]);

  if (!meta.data) return <div className={s.page}>{meta.error ? <ErrorBox message={meta.error} onRetry={meta.reload} /> : <Skeleton height={140} count={3} />}</div>;
  const m = meta.data;
  const tab: Tab = TABS.find(([id]) => id === tabParam)?.[0] ?? "live";
  const open = (id: Tab, extra = "") => router.replace(`${path}${id === "live" ? "" : `?tab=${id}${extra}`}`, { scroll: false });
  const showDates = tab === "visits" || tab === "review" || tab === "performance";
  const badDates = preset === "custom" && custom.from > custom.to;

  return (
    <div className={s.page}>
      <header className={s.header}>
        <div>
          <p className={s.eyebrow}>FastQue · Regional Sales</p>
          <h1>Field Intelligence</h1>
          <p className={s.subtitle}>Your field sales team during working hours: where they are, which salons they visited and what needs a second look.</p>
        </div>
        <span className={s.liveBadge}>
          <span className={`${s.dot} ${connected ? "" : s.dotIdle}`} />
          {connected ? "Live" : "Updates every minute"}
        </span>
      </header>
      <nav ref={nav} className={`${s.tabs} ${f.tabs}`} role="tablist" aria-label="Field Intelligence">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`${s.tab} ${tab === id ? s.tabOn : ""}`} onClick={() => open(id)}>
            {label}
          </button>
        ))}
      </nav>
      {tab !== "settings" && (
        <div className={s.filters}>
          {tab !== "routes" && (
            <>
              <select className={s.select} aria-label="Employee" value={who.employeeId} onChange={(e) => setWho({ ...who, employeeId: e.target.value })}>
                <option value="">All employees</option>
                {m.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
              <select className={s.select} aria-label="City" value={who.city} onChange={(e) => setWho({ ...who, city: e.target.value })}>
                <option value="">All cities</option>
                {m.cities.map((c) => <option key={c}>{c}</option>)}
              </select>
              <select className={s.select} aria-label="Territory" value={who.territory} onChange={(e) => setWho({ ...who, territory: e.target.value })}>
                <option value="">All territories</option>
                {m.territories.map((t) => <option key={t}>{t}</option>)}
              </select>
            </>
          )}
          {tab === "routes" && (
            <select className={s.select} aria-label="Employee" value={who.employeeId} onChange={(e) => setWho({ ...who, employeeId: e.target.value })}>
              <option value="">Choose an employee</option>
              {m.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          )}
          {showDates && (
            <select className={s.select} aria-label="Dates" value={preset} onChange={(e) => setPreset(e.target.value as FieldPreset)}>
              {FIELD_PRESETS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          )}
          {showDates && preset === "custom" && (
            <>
              <input type="date" className={s.input} aria-label="From" value={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} />
              <input type="date" className={s.input} aria-label="To" value={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} />
            </>
          )}
        </div>
      )}
      {badDates && showDates ? (
        <ErrorBox message="The first date must be before the last date." />
      ) : tab === "live" ? (
        <LiveTab filters={filters} revision={revision} onRoute={(id) => { setWho({ employeeId: id, city: "", territory: "" }); open("routes"); }} />
      ) : tab === "routes" ? (
        <RoutesTab employeeId={who.employeeId} maxAccuracy={m.settings.maxAccuracyMeters} />
      ) : tab === "visits" ? (
        <VisitsTab filters={filters} ocrEnabled={m.ocrEnabled} />
      ) : tab === "review" ? (
        <ReviewTab filters={filters} />
      ) : tab === "performance" ? (
        <PerformanceTab filters={filters} />
      ) : (
        <SettingsTab key={JSON.stringify(m.settings)} meta={m} onSaved={meta.reload} />
      )}
    </div>
  );
}
