"use client";

import { useEffect, useMemo, useState } from "react";
import {
  LEAD_BANDS, LEAD_BUSINESS_CATEGORIES, LEAD_INTENT_LEVELS, LEAD_OWNER_STATUSES, LEAD_SOURCES, LEAD_STATUSES,
  type LeadMeDto, type LeadRowDto,
} from "@barbercue/shared";
import { apiFetch, apiFetchBlob } from "../../../lib/api";
import ui from "../../owner/owner.module.css";
import inv from "../inventory/admin-inventory.module.css";
import c from "../commerce/admin-commerce.module.css";
import { LeadMap, type LeadPoint } from "./LeadMap";
import s from "./lead-intel.module.css";
import { API, Band, Card, Loading, Problem, Table, btn, btnBad, btnMain, call, day, needList, num, sourceLabel, useAction, useLead } from "./lead-ui";

type Filters = Record<string, string>;
const START: Filters = { sort: "score" };
const SORTS: Array<[string, string]> = [["score", "Highest score"], ["fit", "Best to contact first"], ["distance", "Nearest"], ["recent", "Newest signal"], ["confidence", "Most certain facts"], ["updated", "Last updated"], ["name", "Name"]];

export interface Employee {
  id: string;
  fullName: string;
}
export function useEmployees(on: boolean) {
  const [list, setList] = useState<Employee[]>([]);
  useEffect(() => {
    if (!on) return;
    apiFetch<Employee[]>("crm/employees").then((r) => setList(r)).catch(() => setList([]));
  }, [on]);
  return list;
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: Array<[string, string]>; onChange: (v: string) => void }) {
  return (
    <label className={c.field}>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {options.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </label>
  );
}

export function LeadsTab({ me, onOpen, initial }: { me: LeadMeDto; onOpen: (id: string) => void; initial?: Filters }) {
  const [f, setF] = useState<Filters>({ ...START, ...initial });
  const [text, setText] = useState("");
  const [page, setPage] = useState(1);
  const [view, setView] = useState<"table" | "map" | "places">("table");
  const [picked, setPicked] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [person, setPerson] = useState("");
  const act = useAction();
  const people = useEmployees(me.can.view);

  // Search only once typing has stopped.
  useEffect(() => {
    const t = setTimeout(() => {
      setF((x) => (x.q === text || (!x.q && !text) ? x : { ...x, q: text }));
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [text]);
  const query = useMemo(() => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString(), [f]);
  const list = useLead<{ items: LeadRowDto[]; total: number; pageSize: number }>(view === "table" ? `leads?${query}&page=${page}` : null);
  const map = useLead<{ points: LeadPoint[]; total: number }>(view === "map" ? `leads/map?${query}` : null);
  const places = useLead<{ cities: Place[]; localities: Place[] }>(view === "places" ? `leads/places?${query}` : null);
  const set = (k: string) => (v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setPage(1);
    setPicked([]);
  };
  const rows = list.data?.items ?? [];
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / (list.data?.pageSize ?? 25)));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const bulk = (body: Record<string, unknown>, done: string) =>
    act.run(async () => {
      const r = await call<{ done: number; skipped: number; problems: string[] }>("leads/bulk", { ...body, ids: picked });
      setPicked([]);
      setReason("");
      await list.load();
      return `${r.done} ${done}${r.skipped ? `, ${r.skipped} left as they were` : ""}.${r.problems.length ? ` ${r.problems.join(" ")}` : ""}`;
    });
  const download = (format: "csv" | "xlsx") =>
    act.run(async () => {
      const { blob, filename } = await apiFetchBlob(`${API}/leads/export.${format}?${query}`);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename ?? `leads.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      return "File downloaded. It contains contact details: keep it safe.";
    });

  return (
    <Card
      title="Salon leads"
      action={
        <div className={ui.rowWrap}>
          {(["table", "map", "places"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} className={`${inv.tab} ${view === v ? inv.tabOn : ""}`} onClick={() => setView(v)}>
              {{ table: "Table", map: "Map", places: "Cities & areas" }[v]}
            </button>
          ))}
          {me.can.export && <button type="button" className={btn} disabled={act.busy} onClick={() => void download("csv")}>CSV</button>}
          {me.can.export && <button type="button" className={btn} disabled={act.busy} onClick={() => void download("xlsx")}>Excel</button>}
        </div>
      }
    >
      <div className={s.filters}>
        <label className={c.field}>Search<input value={text} maxLength={120} placeholder="Salon, owner, phone or area" onChange={(e) => setText(e.target.value)} /></label>
        <label className={c.field}>Order<select value={f.sort} onChange={(e) => set("sort")(e.target.value)}>{SORTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <Choice label="Priority" value={f.band ?? ""} options={Object.entries(LEAD_BANDS)} onChange={set("band")} />
        <label className={c.field}>City<input value={f.city ?? ""} maxLength={80} onChange={(e) => set("city")(e.target.value)} /></label>
        <Choice label="Owner" value={f.ownerStatus ?? ""} options={Object.entries(LEAD_OWNER_STATUSES)} onChange={set("ownerStatus")} />
        <Choice label="Intent" value={f.intent ?? ""} options={Object.entries(LEAD_INTENT_LEVELS)} onChange={set("intent")} />
        <Choice label="Type" value={f.category ?? ""} options={Object.entries(LEAD_BUSINESS_CATEGORIES)} onChange={set("category")} />
        <Choice label="Source" value={f.source ?? ""} options={Object.entries(LEAD_SOURCES).map(([k, v]) => [k, v.label])} onChange={set("source")} />
        <Choice label="Phone" value={f.hasPhone ?? ""} options={[["true", "Has a phone"], ["false", "No phone"]]} onChange={set("hasPhone")} />
        <label className={c.field}>Status<select value={f.status ?? ""} onChange={(e) => set("status")(e.target.value)}><option value="">Open leads</option>{Object.entries(LEAD_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <Choice label="Salesperson" value={f.employeeId ?? ""} options={people.map((p) => [p.id, p.fullName])} onChange={set("employeeId")} />
        <label className={c.field}>Within km<input type="number" min={1} max={100} value={f.maxKm ?? ""} onChange={(e) => set("maxKm")(e.target.value)} /></label>
        <button type="button" className={btn} onClick={() => { setF(START); setText(""); setPage(1); }}>Clear</button>
      </div>
      {act.view}
      <Problem text={list.error ?? map.error ?? places.error} />

      {view === "map" && (map.data ? <><LeadMap points={map.data.points} onSelect={onOpen} /><p className={ui.hint}>{num(map.data.points.length)} of {num(map.data.total)} leads with a known place. Choose a point to open the lead.</p></> : !map.error && <Loading />)}
      {view === "places" && (places.data ? (
        <div className={s.two}>
          <PlaceTable title="Cities" rows={places.data.cities} onPick={(p) => { set("city")(p.name); setView("table"); }} />
          <PlaceTable title="Areas" rows={places.data.localities} onPick={(p) => { setF((x) => ({ ...x, locality: p.name, city: p.city ?? "" })); setPage(1); setView("table"); }} />
        </div>
      ) : !places.error && <Loading />)}
      {view === "table" && (!list.data ? !list.error && <Loading /> : (
        <>
          {f.locality && <p className={ui.hint}>Area: {f.locality} <button type="button" className={btn} onClick={() => set("locality")("")}>Show all areas</button></p>}
          {me.can.manage && picked.length > 0 && (
            <div className={s.bulk} role="region" aria-label="Selected leads">
              <strong>{picked.length} selected</strong>
              <button type="button" className={btn} disabled={act.busy} onClick={() => void bulk({ action: "review" }, "marked as reviewed")}>Mark reviewed</button>
              <select aria-label="Salesperson" value={person} onChange={(e) => setPerson(e.target.value)}><option value="">Choose a salesperson</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select>
              <button type="button" className={btnMain} disabled={act.busy || !person} onClick={() => void bulk({ action: "assign", employeeId: person }, "given to sales")}>Give to sales</button>
              <input aria-label="Reason for rejecting" placeholder="Reason for rejecting" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
              <button type="button" className={btnBad} disabled={act.busy || !reason.trim()} onClick={() => void bulk({ action: "reject", reason: reason.trim() }, "rejected")}>Reject</button>
              {f.status === "REJECTED" && <button type="button" className={btn} disabled={act.busy} onClick={() => void bulk({ action: "reopen" }, "opened again")}>Open again</button>}
            </div>
          )}
          {!rows.length ? <p className={ui.hint}>No leads match. Clear the filters, or start a run in the Control centre.</p> : (
            <div className={c.tableWrap}>
              <table className={`${c.table} ${s.cards}`}>
                <thead>
                  <tr>
                    {me.can.manage && <th><input type="checkbox" aria-label="Select all on this page" checked={rows.every((r) => picked.includes(r.id))} onChange={(e) => setPicked(e.target.checked ? rows.map((r) => r.id) : [])} /></th>}
                    <th>Salon</th><th>Owner</th><th>Contact</th><th>Place</th><th>Score</th><th>Intent and needs</th><th>Source</th><th>Assigned</th><th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      {me.can.manage && <td data-label="Select"><input type="checkbox" aria-label={`Select ${r.name}`} checked={picked.includes(r.id)} onChange={() => toggle(r.id)} /></td>}
                      <td data-label="Salon"><span><button type="button" className={s.nameBtn} onClick={() => onOpen(r.id)}>{r.name}</button><span className={s.sub}>{LEAD_BUSINESS_CATEGORIES[r.category]}</span></span></td>
                      <td data-label="Owner"><span>{r.ownerName ?? "—"}<span className={s.sub}>{LEAD_OWNER_STATUSES[r.ownerStatus]}</span></span></td>
                      <td data-label="Contact"><span>{r.phone ? <a href={`tel:${r.phone}`}>{r.phone}</a> : "No phone"}<span className={s.sub}>{r.email}</span></span></td>
                      <td data-label="Place"><span>{[r.locality, r.city].filter(Boolean).join(", ") || "—"}<span className={s.sub}>{r.distanceKm != null ? `${r.distanceKm.toFixed(1)} km from centre` : ""}</span></span></td>
                      <td data-label="Score"><span><span className={s.score}>{r.score}</span> <Band band={r.band} /><span className={s.sub}>Contact fit {r.fit} · facts {r.dataConfidence}% sure</span></span></td>
                      <td data-label="Intent"><span>{LEAD_INTENT_LEVELS[r.intentLevel]}<span className={s.sub}>{needList(r.needs)}{r.lastSignalAt ? ` · ${day(r.lastSignalAt)}` : ""}</span></span></td>
                      <td data-label="Source">{r.sources.map(sourceLabel).join(", ")}</td>
                      <td data-label="Assigned">{r.assignedTo ?? "—"}</td>
                      <td data-label="Status">{LEAD_STATUSES[r.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className={ui.rowWrap}>
            <button type="button" className={btn} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <span className={ui.hint}>Page {page} of {pages} · {num(list.data.total)} leads</span>
            <button type="button" className={btn} disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </>
      ))}
    </Card>
  );
}

interface Place {
  name: string;
  city: string | null;
  leads: number;
  withPhone: number;
  averageFit: number;
  bestScore: number;
}
function PlaceTable({ title, rows, onPick }: { title: string; rows: Place[]; onPick: (p: Place) => void }) {
  return (
    <div>
      <h3 className={ui.cardTitle}>{title}</h3>
      <Table empty="Nothing found." head={["Place", "Leads", "With phone", "Average fit", "Best score"]} rows={rows.map((p) => [<span key="n"><button type="button" className={s.nameBtn} onClick={() => onPick(p)}>{p.name}</button>{p.city && p.city !== p.name && <span className={s.sub}>{p.city}</span>}</span>, num(p.leads), num(p.withPhone), p.averageFit, p.bestScore])} />
    </div>
  );
}
