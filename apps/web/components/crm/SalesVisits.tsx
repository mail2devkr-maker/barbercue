"use client";

import { useState, type CSSProperties, type FormEvent } from "react";
import { SALES_OUTCOMES, SALES_STATUSES, type SalesBrief, type SalesOutcome, type SalesStatus } from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { useApi, useRun, when } from "../../lib/use-api";
import { SalesBriefing } from "./SalesBriefing";
import { Field } from "./ui";
import s from "./crm.module.css";

interface Visit {
  id: string; name: string; ownerName: string | null; phone: string | null; city: string | null; locality: string | null; addressLine: string | null; lat: number | null; lng: number | null; status: SalesStatus; score: number; meetingAt: string | null; acceptedAt: string | null; brief: SalesBrief | null; outcome: SalesOutcome | null; summary: string | null;
}
const API = "employee/sales-visits";
const post = (id: string, what: string, body: unknown = {}) => apiFetch(`${API}/${id}/${what}`, { method: "POST", body: JSON.stringify(body) });
const at = (v: FormDataEntryValue | null) => new Date(`${String(v)}:00+05:30`).toISOString();

/** The employee's own visits. Accepting, moving and reporting write to the same CRM meeting. */
export function SalesVisits() {
  const { data, error, load } = useApi<Visit[]>(API);
  if (error) return <p className={`${s.alert} ${s.alertError}`} role="alert">{error}</p>;
  if (!data) return <p className={s.empty} aria-busy="true">Loading…</p>;
  if (!data.length) return <p className={s.empty}>No visits yet. When an owner agrees to meet you, the visit and a briefing appear here.</p>;
  return <div className={s.grid}>{data.map((v) => <One key={v.id} v={v} load={load} />)}</div>;
}

function One({ v, load }: { v: Visit; load: () => Promise<void> }) {
  const act = useRun();
  const [form, setForm] = useState<"move" | "report" | "help" | null>(null);
  const [talk, setTalk] = useState(false);
  const [outcome, setOutcome] = useState<SalesOutcome>("DEMO_COMPLETED");
  const run = (what: string, body: unknown, done: string) => act.run(async () => { await post(v.id, what, body); setForm(null); await load(); return done; });
  const submit = (f: (d: FormData) => Promise<void>) => (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); void f(new FormData(e.currentTarget)); };
  const place = v.brief?.facts.Address ? String(v.brief.facts.Address) : [v.addressLine, v.locality, v.city].filter(Boolean).join(", ");
  const map = v.lat != null && v.lng != null ? `${v.lat},${v.lng}` : place;
  return (
    <section className={s.card} aria-label={v.name}>
      <div className={s.cardHead}><h2 className={s.cardTitle}>{v.name}</h2><span className={s.status}>{v.outcome ? SALES_OUTCOMES[v.outcome] : SALES_STATUSES[v.status]}</span></div>
      <p><strong>{v.meetingAt ? when(v.meetingAt) : "No time agreed yet"}</strong><br />{v.ownerName ?? "Owner"} · {place || "Address not known"}</p>
      <div className={s.toolbar}>
        {v.phone && <a className={`${s.btn} ${s.btnSm}`} href={`tel:${v.phone}`}>Call</a>}
        {map && <a className={`${s.btn} ${s.btnSm}`} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(map)}`} target="_blank" rel="noreferrer">Map</a>}
        {!v.acceptedAt && <button type="button" className={`${s.btn} ${s.btnPrimary} ${s.btnSm}`} disabled={act.busy} onClick={() => void run("accept", {}, "Accepted.")}>Accept</button>}
        <button type="button" className={`${s.btn} ${s.btnSm}`} aria-expanded={form === "move"} onClick={() => setForm(form === "move" ? null : "move")}>{v.meetingAt ? "Move" : "Set a time"}</button>
        <button type="button" className={`${s.btn} ${s.btnSm}`} aria-expanded={form === "report"} onClick={() => setForm(form === "report" ? null : "report")}>Report the result</button>
        <button type="button" className={`${s.btn} ${s.btnSm}`} aria-expanded={form === "help"} onClick={() => setForm(form === "help" ? null : "help")}>Ask my manager</button>
      </div>
      {act.message && <p className={act.message.ok ? s.muted : `${s.alert} ${s.alertError}`} role={act.message.ok ? "status" : "alert"}>{act.message.text}</p>}
      {form === "move" && <form className={s.form} onSubmit={submit((d) => run("reschedule", { at: at(d.get("at")) }, "Moved. Tell the owner about the new time."))}><Field label="Agreed with the owner (India time)"><input className={s.input} type="datetime-local" name="at" required /></Field><button className={`${s.btn} ${s.btnPrimary}`} disabled={act.busy}>Save</button></form>}
      {form === "help" && <form className={s.form} onSubmit={submit((d) => run("escalate", { note: String(d.get("note")).trim() }, "Your manager is informed."))}><Field label="What do you need?"><input className={s.input} name="note" required minLength={3} maxLength={300} /></Field><button className={`${s.btn} ${s.btnPrimary}`} disabled={act.busy}>Send</button></form>}
      {form === "report" && (
        <form className={s.form} onSubmit={submit((d) => run("outcome", { outcome, rejectReason: String(d.get("why") ?? "").trim() || null, competitor: String(d.get("competitor") ?? "").trim() || null, notes: String(d.get("notes") ?? "").trim() || null, nextMeetingAt: d.get("next") ? at(d.get("next")) : null }, "Saved."))}>
          <Field label="Result"><select className={s.input} value={outcome} onChange={(e) => setOutcome(e.target.value as SalesOutcome)}>{Object.entries(SALES_OUTCOMES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
          {outcome === "OWNER_REJECTED" && <Field label="Why did the owner say no?"><input className={s.input} name="why" required maxLength={300} /></Field>}
          <Field label="Software they use today"><input className={s.input} name="competitor" maxLength={120} /></Field>
          <Field label="Notes"><textarea className={s.textarea} name="notes" maxLength={2000} /></Field>
          {outcome !== "OWNER_REJECTED" && <Field label="Next meeting, if agreed (India time)"><input className={s.input} type="datetime-local" name="next" /></Field>}
          <button className={`${s.btn} ${s.btnPrimary}`} disabled={act.busy}>Save</button>
        </form>
      )}
      {v.brief ? <details open={!v.outcome}><summary>Briefing</summary><div style={{ "--bc-muted": "var(--c-muted)" } as CSSProperties}><SalesBriefing b={v.brief} /></div></details> : v.summary && <p className={s.muted}>{v.summary}</p>}
      <button type="button" className={`${s.btn} ${s.btnSm}`} aria-expanded={talk} onClick={() => setTalk(!talk)}>{talk ? "Hide the conversation" : "Read the conversation"}</button>
      {talk && <Talk id={v.id} />}
    </section>
  );
}
function Talk({ id }: { id: string }) {
  const { data, error } = useApi<Array<{ id: string; direction: "IN" | "OUT"; author: string; text: string; createdAt: string }>>(`${API}/${id}/conversation`);
  if (!data) return <p className={s.muted}>{error ?? "Loading…"}</p>;
  if (!data.length) return <p className={s.muted}>No messages.</p>;
  return <ul className={s.list}>{data.map((m) => <li key={m.id} className={s.listItem}><span><strong>{m.direction === "IN" ? "Owner" : m.author === "HUMAN" ? "FastQue team" : "AI agent"}</strong> <span className={s.faint}>{when(m.createdAt)}</span><br />{m.text}</span></li>)}</ul>;
}
