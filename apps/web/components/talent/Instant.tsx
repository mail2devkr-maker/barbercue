"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import {
  TALENT_BOOKING_CANCELLABLE, TALENT_BOOKING_DISPUTABLE, TALENT_BOOKING_STATUS, TALENT_DISPUTE_REASONS, TALENT_PAYMENT_METHODS, TALENT_PROFESSIONS, TALENT_SHIFT_KINDS, type TalentBookingDto, type TalentBookingStatus, type TalentEarnings, type TalentEmployerDto, type TalentFlags, type TalentInstantProfileDto, type TalentPage as PageDto, type TalentPublicProfile, type TalentShiftCard,
} from "@barbercue/shared";
import { useAuth } from "../../lib/auth-context";
import { ApiError } from "../../lib/api";
import { list, rupees, talentError, talentSend, toPaise, useTalentCopy, useTalentLoad, word } from "../../lib/talent";
import { Ask, dateTime } from "./EmployerHiring";
import { Check, Empty, ErrorNote, Field, Pager, ProCard, Skeletons, TalentPage } from "./TalentUi";
import s from "./talent.module.css";

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const mins = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
const iso = (local: string) => new Date(local).toISOString();
const until = (c: TalentShiftCard) => new Date(c.endsAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const GROUPS: { id: string; st: TalentBookingStatus[] }[] = [
  { id: "waiting", st: ["APPLIED", "SELECTED"] }, { id: "upcoming", st: ["ACCEPTED", "ARRIVAL_PENDING"] }, { id: "active", st: ["CHECKED_IN", "STARTED"] }, { id: "toPay", st: ["COMPLETED", "PAYMENT_PENDING"] },
  { id: "disputes", st: ["DISPUTED"] }, { id: "done", st: ["CLOSED", "DISPUTE_RESOLVED"] }, { id: "cancelled", st: ["DECLINED", "WITHDRAWN", "EXPIRED", "CANCELLED_BY_EMPLOYER", "CANCELLED_BY_PROFESSIONAL", "NO_SHOW_PROFESSIONAL", "NO_SHOW_EMPLOYER"] },
];

function ShiftFacts({ c }: { c: TalentShiftCard }) {
  const { t, lang, prof } = useTalentCopy();
  const hi = lang === "hi";
  return (
    <>
      <div className={s.split}><h3>{c.title}</h3>{c.urgent && <span className={`${s.chip} ${s.hot}`}>{t("urgent")}</span>}</div>
      <p className={s.meta}>{prof(c.profession)} · {c.employerName}{c.verified ? " ✓" : ""} · {[c.locality, c.city].filter(Boolean).join(", ")}{c.distanceKm !== null ? ` · ${c.distanceKm} ${t("away")}` : ""}</p>
      <b>{dateTime(c.startsAt)} – {until(c)}</b>
      <span className={s.pay}>{rupees(c.ratePaise)}{c.payType === "HOURLY" ? ` / ${hi ? "घंटा" : "hour"}` : ` ${hi ? "पूरी शिफ्ट" : "for the shift"}`}</span>
      <div className={s.chips}>
        <span className={s.chip}>{word(c.kind, hi)}</span>
        {c.breakMinutes > 0 && <span className={s.chip}>{c.breakMinutes} min {t("breakTime")}</span>}
        {c.travelPaise > 0 && <span className={s.chip}>{t("travel")} {rupees(c.travelPaise)}</span>}
        {c.overtimeRatePaise > 0 && <span className={s.chip}>{t("overtime")} {rupees(c.overtimeRatePaise)} / {hi ? "घंटा" : "hour"}</span>}
        {c.meals && <span className={s.chip}>{t("food")}</span>}
      </div>
      <p className={s.meta}>{t("cancelTerms")}: {c.freeCancelHours} h · {c.lateCancelPaise ? `${t("lateCancel")} ${rupees(c.lateCancelPaise)}` : t("noLateCancel")}</p>
    </>
  );
}

// ---------- One booking, either side ----------
type Act = (path: string, body?: unknown) => Promise<boolean>;
function BookingCard({ b, side, act, reload }: { b: TalentBookingDto; side: "EMPLOYER" | "PROFESSIONAL"; act: Act; reload: () => void }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const boss = side === "EMPLOYER";
  const [now] = useState(() => Date.now());
  const [code, setCode] = useState<{ code: string; purpose: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const started = now > new Date(b.startsAt).getTime();
  const a = b.attendance;
  const issue = (p: "in" | "out") => talentSend<{ code: string; purpose: string }>(`bookings/${b.id}/code/${p}`, {}).then((c) => { setCode(c); setErr(null); }).catch((e) => setErr(talentError(e)));
  const link = code && typeof window !== "undefined" ? `${window.location.origin}/talent/attend?code=${code.code}` : "";
  return (
    <article className={s.card}>
      <div className={s.split}><span className={`${s.chip} ${["ACCEPTED", "STARTED", "CLOSED"].includes(b.status) ? s.ok : ""}`}>{word(b.status, hi)}</span>{b.late && <span className={`${s.chip} ${s.hot}`}>{t("lateNotice")}</span>}</div>
      <ShiftFacts c={{ ...b.shift, startsAt: b.startsAt, endsAt: b.endsAt }} />
      {boss && b.professional && <ProCard p={b.professional} open={false} />}
      {b.phone && <a className={s.btn} href={`tel:${b.phone}`}>{b.phone}</a>}
      {!boss && b.addressLine && <p className={s.msg}>{b.addressLine}</p>}
      {b.reason && <p className={s.meta}>{b.reason}</p>}
      {err && <p className={`${s.msg} ${s.bad}`} role="alert">{err}</p>}

      {b.status === "APPLIED" && (boss ? <button type="button" className={`${s.btn} ${s.primary}`} onClick={() => void act(`bookings/${b.id}/select`)}>{t("choose")}</button> : <button type="button" className={s.btn} onClick={() => void act(`bookings/${b.id}/withdraw`)}>{t("withdrawShift")}</button>)}
      {b.status === "SELECTED" && b.acceptBy && <p className={s.meta}>{t("acceptBefore")} {dateTime(b.acceptBy)}</p>}
      {b.status === "SELECTED" && !boss && <div className={s.row}><button type="button" className={`${s.btn} ${s.primary}`} onClick={() => void act(`bookings/${b.id}/answer`, { approve: true })}>{t("acceptShift")}</button><button type="button" className={s.btn} onClick={() => void act(`bookings/${b.id}/answer`, { approve: false })}>{t("decline")}</button></div>}

      {boss && ["ACCEPTED", "ARRIVAL_PENDING"].includes(b.status) && <button type="button" className={`${s.btn} ${s.primary}`} onClick={() => void issue("in")}>{t("showInCode")}</button>}
      {boss && b.status === "CHECKED_IN" && <button type="button" className={`${s.btn} ${s.primary}`} onClick={() => void act(`bookings/${b.id}/start`)}>{t("confirmArrived")}</button>}
      {boss && b.status === "STARTED" && !a?.outAt && <button type="button" className={`${s.btn} ${s.primary}`} onClick={() => void issue("out")}>{t("showOutCode")}</button>}
      {code && <div className={s.card}><QRCodeSVG value={link} size={176} title={code.code} /><p className={s.pay} style={{ letterSpacing: "0.12em" }}>{code.code}</p><p className={s.meta}>{t("codeHelp")}</p><button type="button" className={s.btn} onClick={() => { setCode(null); reload(); }}>{t("back")}</button></div>}
      {!boss && ["ACCEPTED", "ARRIVAL_PENDING", "STARTED"].includes(b.status) && !a?.outAt && <Link className={s.btn} href="/talent/attend">{t("enterCode")}</Link>}
      {a && (a.inAt || a.outAt) && <p className={s.meta}>{t("inTime")} {a.inAt ? dateTime(a.inAt) : "—"} · {t("outTime")} {a.outAt ? dateTime(a.outAt) : "—"}{a.workedMinutes !== null ? ` · ${Math.floor(a.workedMinutes / 60)} h ${a.workedMinutes % 60} min` : ""}{a.distanceM !== null ? ` · ${a.distanceM} m` : ""}</p>}
      {boss && b.status === "STARTED" && a?.outAt && <HoursForm max={b.shift.breakMinutes} save={(breakMinutes) => act(`bookings/${b.id}/hours`, { breakMinutes })} />}
      {!boss && b.status === "STARTED" && a?.outAt && <p className={s.meta}>{t("waitHours")}</p>}

      {b.changes.filter((c) => c.status === "PENDING").map((c) => (
        <div key={c.id} className={s.msg}>
          {c.kind === "EXTENSION" ? `${t("extension")}: ${c.minutes} min` : `${t("correction")}: ${c.inAt ? dateTime(c.inAt) : ""} – ${c.outAt ? dateTime(c.outAt) : "…"}${c.reason ? ` · ${c.reason}` : ""}`}
          {c.proposedBy === side ? <p className={s.meta}>{t("waitOther")}</p> : <div className={s.row}><button type="button" className={`${s.btn} ${s.primary}`} onClick={() => void act(`bookings/changes/${c.id}`, { approve: true })}>{t("agree")}</button><button type="button" className={s.btn} onClick={() => void act(`bookings/changes/${c.id}`, { approve: false })}>{t("decline")}</button></div>}
        </div>
      ))}
      {["CHECKED_IN", "STARTED"].includes(b.status) && !a?.outAt && <ExtendForm save={(minutes) => act(`bookings/${b.id}/extension`, { minutes })} />}
      {["ACCEPTED", "ARRIVAL_PENDING", "CHECKED_IN", "STARTED"].includes(b.status) && started && <CorrectForm b={b} save={(x) => act(`bookings/${b.id}/correction`, x)} />}

      {b.payment && <Payment b={b} boss={boss} act={act} />}
      <div className={s.row}>
        {TALENT_BOOKING_CANCELLABLE.includes(b.status) && <Ask label={t("cancelShift")} go={(reason) => act(`bookings/${b.id}/cancel`, { reason })} />}
        {["ACCEPTED", "ARRIVAL_PENDING"].includes(b.status) && started && <button type="button" className={s.btn} onClick={() => { if (window.confirm(t("noShow"))) void act(`bookings/${b.id}/no-show`); }}>{t("noShow")}</button>}
        {boss && ["CANCELLED_BY_PROFESSIONAL", "NO_SHOW_PROFESSIONAL", "DECLINED", "EXPIRED"].includes(b.status) && <button type="button" className={s.btn} onClick={() => void act(`bookings/${b.id}/replacement`)}>{t("askReplacement")}</button>}
      </div>
      {b.dispute && <div className={s.msg}><b>{t("dispute")}: {word(b.dispute.reason, hi)}</b> · {word(b.dispute.status, hi)}<p className={s.pre}>{b.dispute.details}</p>{b.dispute.resolution && <p className={s.pre}>{b.dispute.resolution}</p>}</div>}
      {TALENT_BOOKING_DISPUTABLE.includes(b.status) && <DisputeForm save={(x) => act(`bookings/${b.id}/dispute`, x)} />}
      <details><summary className={s.meta}>{t("history")}</summary><ol className={s.timeline}>{b.timeline.map((h, i) => <li key={i}>{word(h.status, hi)} · {dateTime(h.at)}</li>)}</ol></details>
    </article>
  );
}
function HoursForm({ max, save }: { max: number; save: (n: number) => unknown }) {
  const { t } = useTalentCopy();
  const [v, setV] = useState(String(max));
  return <form className={s.row} onSubmit={(e) => { e.preventDefault(); void save(Number(v)); }}><Field label={`${t("breakTime")} (min)`}><input type="number" min={0} max={max} value={v} onChange={(e) => setV(e.target.value)} /></Field><button className={`${s.btn} ${s.primary}`}>{t("confirmHours")}</button></form>;
}
function ExtendForm({ save }: { save: (n: number) => unknown }) {
  const { t } = useTalentCopy();
  const [v, setV] = useState("30");
  return <details><summary className={s.btn}>{t("extension")}</summary><form className={s.row} style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); void save(Number(v)); }}><Field label={t("minutes")}><input type="number" min={15} max={240} step={15} value={v} onChange={(e) => setV(e.target.value)} /></Field><button className={s.btn}>{t("proposeIt")}</button></form></details>;
}
function CorrectForm({ b, save }: { b: TalentBookingDto; save: (x: object) => unknown }) {
  const { t } = useTalentCopy();
  const [f, setF] = useState({ in: "", out: "", br: String(b.shift.breakMinutes), reason: "" });
  return (
    <details><summary className={s.btn}>{t("correction")}</summary>
      <form className={s.form} style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); void save({ inAt: iso(f.in), outAt: f.out ? iso(f.out) : null, breakMinutes: Number(f.br), reason: f.reason }); }}>
        <Field label={t("inTime")}><input type="datetime-local" required value={f.in} onChange={(e) => setF({ ...f, in: e.target.value })} /></Field>
        <Field label={t("outTime")}><input type="datetime-local" value={f.out} onChange={(e) => setF({ ...f, out: e.target.value })} /></Field>
        <Field label={`${t("breakTime")} (min)`}><input type="number" min={0} max={240} value={f.br} onChange={(e) => setF({ ...f, br: e.target.value })} /></Field>
        <Field label={t("reason")}><input required minLength={5} maxLength={400} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        <div><button className={s.btn}>{t("proposeIt")}</button></div>
      </form>
    </details>
  );
}
function DisputeForm({ save }: { save: (x: object) => unknown }) {
  const { t, lang } = useTalentCopy();
  const [f, setF] = useState({ reason: "NOT_PAID", details: "" });
  return (
    <details><summary className={s.btn}>{t("openDispute")}</summary>
      <form className={s.form} style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); void save(f); }}>
        <Field label={t("reason")}><select value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>{TALENT_DISPUTE_REASONS.map((x) => <option key={x} value={x}>{word(x, lang === "hi")}</option>)}</select></Field>
        <Field label={t("whatHappened")} wide><textarea required minLength={10} maxLength={1500} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} /></Field>
        <div><button className={`${s.btn} ${s.danger}`}>{t("openDispute")}</button></div>
      </form>
    </details>
  );
}
function Payment({ b, boss, act }: { b: TalentBookingDto; boss: boolean; act: Act }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const p = b.payment!;
  const open = p.payablePaise - p.confirmedPaise - p.markedPaise;
  const [f, setF] = useState({ amount: String(open / 100), method: "CASH", reference: "" });
  const [inc, setInc] = useState(String(p.incentivePaise / 100));
  const rows: [string, number][] = [[t("guaranteed"), p.basePaise], [t("overtime"), p.overtimePaise], [t("travel"), p.travelPaise], [t("incentive"), p.incentivePaise]];
  return (
    <section className={s.card}>
      <div className={s.split}><h3>{t("payment")}</h3><span className={`${s.chip} ${p.status === "CONFIRMED" ? s.ok : ""}`}>{word(`PAY_${p.status}`, hi)}</span></div>
      <p className={s.meta}>{t("offlineOnly")}</p>
      <dl className={s.dl}>{rows.filter((r) => r[1] > 0).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{rupees(v)}</dd></div>)}<div><dt>{t("payable")}</dt><dd>{rupees(p.payablePaise)}</dd></div><div><dt>{t("received")}</dt><dd>{rupees(p.confirmedPaise)}</dd></div><div><dt>{t("balance")}</dt><dd>{rupees(p.balancePaise)}</dd></div></dl>
      {p.entries.map((e) => (
        <div key={e.id} className={s.split}><span>{rupees(e.amountPaise)} · {word(e.method, hi)}{e.reference ? ` · ${e.reference}` : ""} · {word(`ENTRY_${e.status}`, hi)}</span>
          {!boss && e.status === "MARKED" && p.status !== "DISPUTED" && <div className={s.row}><button type="button" className={`${s.btn} ${s.primary}`} onClick={() => void act(`bookings/payments/${e.id}`, { approve: true })}>{t("iReceived")}</button><button type="button" className={s.btn} onClick={() => void act(`bookings/payments/${e.id}`, { approve: false })}>{t("notReceived")}</button></div>}</div>
      ))}
      {boss && open > 0 && p.status !== "DISPUTED" && (
        <form className={s.form} onSubmit={(e) => { e.preventDefault(); void act(`bookings/${b.id}/paid`, { amountPaise: toPaise(f.amount), method: f.method, reference: f.reference || null }); }}>
          <Field label={`${t("amount")} (₹)`}><input type="number" min={1} max={open / 100} step="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label={t("mode")}><select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{TALENT_PAYMENT_METHODS.map((m) => <option key={m} value={m}>{word(m, hi)}</option>)}</select></Field>
          <Field label={t("reference")}><input maxLength={80} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          <div><button className={`${s.btn} ${s.primary}`}>{t("iPaid")}</button></div>
        </form>
      )}
      {boss && b.status === "PAYMENT_PENDING" && <form className={s.row} onSubmit={(e) => { e.preventDefault(); void act(`bookings/${b.id}/incentive`, { incentivePaise: toPaise(inc) }); }}><Field label={`${t("incentive")} (₹)`}><input type="number" min={p.incentivePaise / 100} value={inc} onChange={(e) => setInc(e.target.value)} /></Field><button className={s.btn}>{t("saveChanges")}</button></form>}
    </section>
  );
}
function useAct(reload: () => void): { act: Act; msg: string | null; setMsg: (m: string | null) => void } {
  const [msg, setMsg] = useState<string | null>(null);
  return {
    msg, setMsg,
    act: (path, body) => { setMsg(null); return talentSend(path, body ?? {}).then(() => { reload(); return true; }).catch((e) => { setMsg(talentError(e)); return false; }); },
  };
}
function Groups({ bookings, side, act, reload }: { bookings: TalentBookingDto[]; side: "EMPLOYER" | "PROFESSIONAL"; act: Act; reload: () => void }) {
  const { t } = useTalentCopy();
  return <>{GROUPS.map((g) => {
    const rows = bookings.filter((b) => g.st.includes(b.status));
    if (!rows.length) return null;
    const cards = <div className={s.grid}>{rows.map((b) => <BookingCard key={b.id + b.status + b.changes.length + (b.payment?.entries.length ?? 0) + (b.attendance?.outAt ?? "")} b={b} side={side} act={act} reload={reload} />)}</div>;
    const title = `${t(`g_${g.id}` as never)} (${rows.length})`;
    return ["done", "cancelled"].includes(g.id) ? <details key={g.id}><summary className={s.btn}>{title}</summary><div style={{ marginTop: 12 }}>{cards}</div></details> : <section key={g.id}><h2 className={s.h2}>{title}</h2>{cards}</section>;
  })}</>;
}

// ---------- Professional ----------
export function InstantMe() {
  const { t } = useTalentCopy();
  const { data: flags } = useTalentLoad<TalentFlags>("public/flags");
  const { data: bookings, error, reload } = useTalentLoad<TalentBookingDto[]>("me/instant/bookings");
  const { data: earn, reload: reloadEarn } = useTalentLoad<TalentEarnings>("me/instant/earnings");
  const { act, msg } = useAct(() => { reload(); reloadEarn(); });
  const [now] = useState(() => Date.now());
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!bookings) return <Skeletons n={2} />;
  const days = [...new Set(bookings.filter((b) => ["ACCEPTED", "ARRIVAL_PENDING"].includes(b.status) && new Date(b.startsAt).getTime() > now).map((b) => dateTime(b.startsAt)))];
  return (
    <>
      {earn && <div className={s.kpis}><div className={`${s.card} ${s.kpi}`}><b>{rupees(earn.confirmedPaise)}</b><span className={s.meta}>{t("earned")}</span></div><div className={`${s.card} ${s.kpi}`}><b>{rupees(earn.awaitingPaise)}</b><span className={s.meta}>{t("awaiting")}</span></div><div className={`${s.card} ${s.kpi}`}><b>{earn.completedShifts}</b><span className={s.meta}>{t("doneShifts")}</span></div></div>}
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      {days.length > 0 && <p className={s.msg}>{t("g_upcoming")}: {days.join(" · ")}</p>}
      {flags?.instantHiring ? <Availability /> : <p className={s.msg}>{t("instantSoon")}</p>}
      <Groups bookings={bookings} side="PROFESSIONAL" act={act} reload={reload} />
      {flags?.instantHiring && <OpenShifts taken={reload} />}
    </>
  );
}
const DAYS: [string, string][] = [["Sun", "रवि"], ["Mon", "सोम"], ["Tue", "मंगल"], ["Wed", "बुध"], ["Thu", "गुरु"], ["Fri", "शुक्र"], ["Sat", "शनि"]];
function Availability() {
  const { data } = useTalentLoad<TalentInstantProfileDto>("me/instant");
  return data ? <AvailabilityForm key={data.expiresAt ?? "new"} initial={data} /> : <Skeletons n={1} />;
}
function AvailabilityForm({ initial }: { initial: TalentInstantProfileDto }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const [p, setP] = useState(initial);
  const [cities, setCities] = useState(initial.cities.join(", "));
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null | undefined>(undefined);
  const [off, setOff] = useState({ a: "", b: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (job: Promise<TalentInstantProfileDto>) => job.then((d) => { setP(d); setMsg({ ok: true, text: "✓" }); }).catch((e) => setMsg({ ok: false, text: talentError(e) }));
  const save = (enabled: boolean) => run(talentSend("me/instant", { enabled, days: p.days, fromMinute: p.fromMinute, toMinute: p.toMinute, travelKm: p.travelKm, cities: list(cities), emergency: p.emergency, alertsPerDay: p.alertsPerDay, quietFrom: p.quietFrom, quietTo: p.quietTo, ...(loc === undefined ? {} : { lat: loc?.lat ?? null, lng: loc?.lng ?? null }) }, "PUT"));
  return (
    <section className={s.card}>
      <div className={s.split}><h2 className={s.h2}>{t("instantWork")}</h2><span className={`${s.chip} ${p.enabled ? s.ok : ""}`}>{p.enabled ? t("on") : t("off")}</span></div>
      {p.enabled && (
        <div className={s.row}>
          {p.availableNowUntil ? <><span className={`${s.chip} ${s.ok}`}>{t("availableNow")} · {dateTime(p.availableNowUntil)}</span><button type="button" className={s.btn} onClick={() => void run(talentSend("me/instant/now", { hours: 0 }, "PUT"))}>{t("unavailable")}</button></>
            : [2, 4, 8].map((h) => <button key={h} type="button" className={`${s.btn} ${h === 4 ? s.primary : ""}`} onClick={() => void run(talentSend("me/instant/now", { hours: h }, "PUT"))}>{t("availableNow")} {h} h</button>)}
        </div>
      )}
      {p.expiresAt && p.enabled && <p className={s.meta}>{t("reconfirm")} {dateTime(p.expiresAt)}</p>}
      <details open={!p.enabled}><summary className={s.btn}>{t("workPrefs")}</summary>
        <div className={s.form} style={{ marginTop: 12 }}>
          <div className={`${s.chips} ${s.wide}`} role="group" aria-label={t("days")}>{DAYS.map((d, i) => { const on = p.days.includes(i); return <button key={i} type="button" className={`${s.chip} ${on ? s.ok : ""}`} aria-pressed={on} onClick={() => setP({ ...p, days: on ? p.days.filter((x) => x !== i) : [...p.days, i] })}>{d[hi ? 1 : 0]}</button>; })}</div>
          <Field label={t("from")}><input type="time" value={hhmm(p.fromMinute)} onChange={(e) => setP({ ...p, fromMinute: mins(e.target.value) })} /></Field>
          <Field label={t("to")}><input type="time" value={hhmm(p.toMinute)} onChange={(e) => setP({ ...p, toMinute: mins(e.target.value) })} /></Field>
          <Field label={t("travelKm")}><input type="number" min={1} max={100} value={p.travelKm} onChange={(e) => setP({ ...p, travelKm: Number(e.target.value) })} /></Field>
          <Field label={t("preferred")}><input value={cities} onChange={(e) => setCities(e.target.value)} /></Field>
          <Field label={t("alertsPerDay")}><input type="number" min={0} max={20} value={p.alertsPerDay} onChange={(e) => setP({ ...p, alertsPerDay: Number(e.target.value) })} /></Field>
          <Field label={t("quietHours")}><div className={s.row} style={{ flexWrap: "nowrap" }}><input aria-label={t("from")} type="time" value={hhmm(p.quietFrom)} onChange={(e) => setP({ ...p, quietFrom: mins(e.target.value) })} /><input aria-label={t("to")} type="time" value={hhmm(p.quietTo)} onChange={(e) => setP({ ...p, quietTo: mins(e.target.value) })} /></div></Field>
          <Check wide label={t("emergencyOk")} checked={p.emergency} onChange={(v) => setP({ ...p, emergency: v })} />
          <div className={`${s.row} ${s.wide}`}><button type="button" className={s.btn} onClick={() => navigator.geolocation?.getCurrentPosition((g) => setLoc({ lat: +g.coords.latitude.toFixed(2), lng: +g.coords.longitude.toFixed(2) }), () => setMsg({ ok: false, text: t("locationDenied") }))}>{loc ? "✓ " : ""}{t("shareArea")}</button>{(p.hasLocation || loc) && <button type="button" className={s.btn} onClick={() => setLoc(null)}>{t("forgetArea")}</button>}<span className={s.meta}>{t("areaNote")}</span></div>
        </div>
        <div className={s.row} style={{ marginTop: 12 }}><button type="button" className={`${s.btn} ${s.primary}`} onClick={() => void save(true)}>{p.enabled ? t("saveChanges") : t("turnOn")}</button>{p.enabled && <button type="button" className={s.btn} onClick={() => void save(false)}>{t("turnOff")}</button>}</div>
      </details>
      <details><summary className={s.btn}>{t("timeOff")} ({p.timeOff.length})</summary>
        {p.timeOff.map((x) => <div key={x.id} className={s.split}><span>{dateTime(x.startsAt)} – {dateTime(x.endsAt)}</span><button type="button" className={s.btn} onClick={() => void run(talentSend(`me/instant/time-off/${x.id}`, undefined, "DELETE"))}>{t("remove")}</button></div>)}
        <form className={s.form} style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); void run(talentSend("me/instant/time-off", { startsAt: iso(off.a), endsAt: iso(off.b) })); }}><Field label={t("from")}><input type="datetime-local" required value={off.a} onChange={(e) => setOff({ ...off, a: e.target.value })} /></Field><Field label={t("to")}><input type="datetime-local" required value={off.b} onChange={(e) => setOff({ ...off, b: e.target.value })} /></Field><div><button className={s.btn}>{t("add")}</button></div></form>
      </details>
      {msg && <p className={`${s.msg} ${msg.ok ? s.good : s.bad}`} role="status">{msg.text}</p>}
    </section>
  );
}
function OpenShifts({ taken }: { taken: () => void }) {
  const { t } = useTalentCopy();
  const [q, setQ] = useState({ city: "", emergency: "" });
  const [page, setPage] = useState(1);
  const params = new URLSearchParams(Object.entries({ ...q, page: String(page) }).filter(([, v]) => v));
  const { data, error, reload } = useTalentLoad<PageDto<TalentShiftCard>>(`me/instant/shifts?${params}`);
  const [phone, setPhone] = useState(false);
  const [own, setOwn] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const take = (c: TalentShiftCard) => {
    setMsg(null);
    talentSend(`me/instant/shifts/${c.id}/take`, { sharePhone: phone, confirmCurrentEmployer: own === c.id })
      .then(() => { setOwn(null); reload(); taken(); })
      .catch((e) => (e instanceof ApiError && e.code === "TALENT_CURRENT_EMPLOYER" ? setOwn(c.id) : setMsg(talentError(e))));
  };
  return (
    <section>
      <h2 className={s.h2}>{t("openShifts")}</h2>
      <div className={s.form}><Field label={t("where")}><input value={q.city} maxLength={80} onChange={(e) => { setQ({ ...q, city: e.target.value }); setPage(1); }} /></Field><Check label={t("urgent")} checked={q.emergency === "true"} onChange={(v) => { setQ({ ...q, emergency: v ? "true" : "" }); setPage(1); }} /></div>
      <Check label={t("sharePhone")} checked={phone} onChange={setPhone} />
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons n={2} /> : !data.items.length ? <Empty>{t("noShifts")}</Empty> : <div className={s.grid}>{data.items.map((c) => (
        <article key={c.id} className={s.card}><ShiftFacts c={c} /><p className={s.pre}>{c.description}</p><p className={s.meta}>{c.placesLeft} / {c.positions} {t("placesLeft")}</p>
          {own === c.id && <p className={`${s.msg} ${s.bad}`} role="alert">{t("yourEmployer")}</p>}
          <button type="button" className={`${s.btn} ${s.primary}`} disabled={!c.placesLeft} onClick={() => { if (c.mode !== "INSTANT" || window.confirm(t("instantConfirm"))) take(c); }}>{own === c.id ? t("confirmApply") : c.mode === "INSTANT" ? t("takeNow") : t("askForShift")}</button></article>
      ))}</div>}
      {data && <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />}
    </section>
  );
}

/** Opened from the QR or by hand. Nothing is sent until the person presses the button. */
export function Attend() {
  const { t } = useTalentCopy();
  const router = useRouter();
  const [code, setCode] = useState((useSearchParams().get("code") ?? "").toUpperCase());
  const [share, setShare] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setMsg(null);
    const here = share && navigator.geolocation ? await new Promise<{ lat: number; lng: number } | null>((r) => navigator.geolocation.getCurrentPosition((g) => r({ lat: g.coords.latitude, lng: g.coords.longitude }), () => r(null), { timeout: 8000 })) : null;
    talentSend("bookings/scan", { code, ...(here ?? {}) }).then(() => router.push("/talent/profile?tab=instant")).catch((e) => setMsg(talentError(e))).finally(() => setBusy(false));
  };
  return (
    <TalentPage narrow>
      <h1 className={s.h1}>{t("enterCode")}</h1>
      <form className={s.card} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field label={t("codeLabel")}><input value={code} autoComplete="off" autoCapitalize="characters" maxLength={10} required onChange={(e) => setCode(e.target.value.toUpperCase())} style={{ letterSpacing: "0.12em" }} /></Field>
        <Check label={t("shareOnce")} checked={share} onChange={setShare} />
        {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
        <div><button className={`${s.btn} ${s.primary}`} disabled={busy || code.length !== 10}>{t("confirm")}</button></div>
      </form>
    </TalentPage>
  );
}

// ---------- Employer ----------
export function EmployerInstant({ e }: { e: TalentEmployerDto }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const { data: flags } = useTalentLoad<TalentFlags>("public/flags");
  const { data, error, reload } = useTalentLoad<{ shifts: (TalentShiftCard & { waiting: number })[]; bookings: TalentBookingDto[] }>(`employers/${e.id}/instant`);
  const { act, msg } = useAct(reload);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data || !flags) return <Skeletons n={2} />;
  const live = data.shifts.filter((x) => ["PUBLISHED", "FILLED"].includes(x.status));
  const due = data.bookings.reduce((n, b) => n + (b.payment?.balancePaise ?? 0), 0);
  return (
    <>
      <div className={s.kpis}><div className={`${s.card} ${s.kpi}`}><b>{live.length}</b><span className={s.meta}>{t("liveShifts")}</span></div><div className={`${s.card} ${s.kpi}`}><b>{data.shifts.reduce((n, x) => n + x.waiting, 0)}</b><span className={s.meta}>{t("g_waiting")}</span></div><div className={`${s.card} ${s.kpi}`}><b>{rupees(due)}</b><span className={s.meta}>{t("balance")}</span></div></div>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      {flags.instantHiring ? <><details><summary className={`${s.btn} ${s.primary}`}>{t("postShift")}</summary><ShiftForm e={e} done={reload} /></details><details><summary className={s.btn}>{t("nearby")}</summary><Nearby e={e} /></details></> : <p className={s.msg}>{t("instantSoon")}</p>}
      {live.length > 0 && <section><h2 className={s.h2}>{t("liveShifts")}</h2><div className={s.grid}>{live.map((c) => <article key={c.id} className={s.card}><span className={s.chip}>{word(c.status, hi)}</span><ShiftFacts c={c} /><p className={s.meta}>{c.placesLeft} / {c.positions} {t("placesLeft")} · {c.waiting} {t("g_waiting")}</p><Ask label={t("cancelShift")} go={(reason) => act(`employers/${e.id}/instant/${c.id}/cancel`, { reason })} /></article>)}</div></section>}
      <Groups bookings={data.bookings} side="EMPLOYER" act={act} reload={reload} />
      {!data.shifts.length && <Empty>{t("nothingYet")}</Empty>}
    </>
  );
}
function Nearby({ e }: { e: TalentEmployerDto }) {
  const { t } = useTalentCopy();
  const { data, error } = useTalentLoad<{ professional: TalentPublicProfile; availableNow: boolean; distanceKm: number | null }[]>(e.status === "APPROVED" ? `employers/${e.id}/instant/nearby` : null);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Skeletons n={1} />;
  if (!data.length) return <Empty>{t("noPros")}</Empty>;
  return <><p className={s.meta}>{t("nearbyNote")}</p><div className={s.grid}>{data.map((x) => <ProCard key={x.professional.id} p={x.professional} open={false}><div className={s.chips}>{x.availableNow && <span className={`${s.chip} ${s.ok}`}>{t("availableNow")}</span>}{x.distanceKm !== null && <span className={s.chip}>~{x.distanceKm} km</span>}</div></ProCard>)}</div></>;
}
function ShiftForm({ e, done }: { e: TalentEmployerDto; done: () => void }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const [f, setF] = useState({ kind: "HOURLY", title: "", profession: "", skills: "", description: "", city: e.city, locality: e.locality ?? "", addressLine: e.addressLine, startsAt: "", endsAt: "", breakMinutes: "0", positions: "1", payType: "HOURLY", rate: "", ot: "0", travel: "0", late: "0", freeCancelHours: "6", meals: false, mode: "SELECT", acceptMinutes: "120", repeatDays: "1" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const inp = (k: keyof typeof f, label: string, x: React.InputHTMLAttributes<HTMLInputElement> = {}) => <Field label={label}><input value={String(f[k])} onChange={(ev) => setF({ ...f, [k]: ev.target.value })} {...x} /></Field>;
  const num = { type: "number", min: 0 } as const;
  return (
    <form className={s.card} style={{ marginTop: 12 }} onSubmit={(ev) => {
      ev.preventDefault();
      setMsg(null);
      talentSend(`employers/${e.id}/instant`, { kind: f.kind, title: f.title, profession: f.profession, skills: list(f.skills), description: f.description, city: f.city, locality: f.locality || null, addressLine: f.addressLine, startsAt: iso(f.startsAt), endsAt: iso(f.endsAt), breakMinutes: Number(f.breakMinutes), positions: Number(f.positions), payType: f.payType, ratePaise: toPaise(f.rate), overtimeRatePaise: toPaise(f.ot) ?? 0, travelPaise: toPaise(f.travel) ?? 0, lateCancelPaise: toPaise(f.late) ?? 0, freeCancelHours: Number(f.freeCancelHours), meals: f.meals, mode: f.mode, acceptMinutes: Number(f.acceptMinutes), repeatDays: Number(f.repeatDays) })
        .then(() => { setMsg({ ok: true, text: t("shiftPosted") }); done(); }).catch((x) => setMsg({ ok: false, text: talentError(x) }));
    }}>
      <div className={s.form}>
        <Field label={t("jobType")}><select value={f.kind} onChange={(ev) => setF({ ...f, kind: ev.target.value })}>{TALENT_SHIFT_KINDS.map((k) => <option key={k} value={k}>{word(k, hi)}</option>)}</select></Field>
        {inp("title", t("jobTitle"), { required: true, minLength: 4, maxLength: 120 })}
        <Field label={t("profession")}><select required value={f.profession} onChange={(ev) => setF({ ...f, profession: ev.target.value })}><option value="">…</option>{TALENT_PROFESSIONS.map((p) => <option key={p[0]} value={p[0]}>{p[hi ? 2 : 1]}</option>)}</select></Field>
        {inp("skills", t("skills"))}{inp("startsAt", t("from"), { type: "datetime-local", required: true })}{inp("endsAt", t("to"), { type: "datetime-local", required: true })}
        {inp("breakMinutes", `${t("breakTime")} (min)`, { ...num, max: 180 })}{inp("positions", t("openings"), { type: "number", min: 1, max: 20, required: true })}
        <Field label={t("payKind")}><select value={f.payType} onChange={(ev) => setF({ ...f, payType: ev.target.value })}><option value="HOURLY">{hi ? "प्रति घंटा" : "Per hour"}</option><option value="FIXED">{hi ? "पूरी शिफ्ट" : "Fixed for the shift"}</option></select></Field>
        {inp("rate", `${t("guaranteed")} (₹)`, { type: "number", min: 1, required: true })}{inp("ot", `${t("overtime")} (₹ / h)`, num)}{inp("travel", `${t("travel")} (₹)`, num)}
        {inp("late", `${t("lateCancel")} (₹)`, num)}{inp("freeCancelHours", t("freeCancel"), { ...num, max: 72 })}
        <Field label={t("howChosen")}><select value={f.mode} onChange={(ev) => setF({ ...f, mode: ev.target.value })}><option value="SELECT">{t("iChoose")}</option><option value="INSTANT">{t("firstTakes")}</option></select></Field>
        {f.mode === "SELECT" && inp("acceptMinutes", t("acceptMinutes"), { type: "number", min: 10, max: 1440 })}{inp("repeatDays", t("repeatDays"), { type: "number", min: 1, max: 14 })}
        {inp("city", t("city"), { required: true })}{inp("locality", t("locality"))}{inp("addressLine", t("exactAddress"), { required: true, minLength: 5 })}
        <Field label={t("description")} wide><textarea required minLength={20} maxLength={2000} value={f.description} onChange={(ev) => setF({ ...f, description: ev.target.value })} /></Field>
        <Check label={t("food")} checked={f.meals} onChange={(v) => setF({ ...f, meals: v })} />
      </div>
      <p className={s.meta}>{t("noPromise")}</p>
      {msg && <p className={`${s.msg} ${msg.ok ? s.good : s.bad}`} role="status">{msg.text}</p>}
      <div><button className={`${s.btn} ${s.primary}`} disabled={e.status !== "APPROVED"}>{t("postShift")}</button></div>
    </form>
  );
}

// ---------- Public page and admin ----------
export function InstantHome() {
  const { t } = useTalentCopy();
  const { status } = useAuth();
  const { data: flags } = useTalentLoad<TalentFlags>("public/flags");
  if (flags && !flags.instantHiring) return <TalentPage narrow><h1 className={s.h1}>{t("instantHiring")}</h1><p className={s.msg}>{t("instantSoon")}</p><div className={s.row}><Link className={s.btn} href="/talent/jobs?urgent=true">{t("urgentJobs")}</Link></div></TalentPage>;
  return (
    <TalentPage>
      <div><h1 className={s.h1}>{t("instantHiring")}</h1><p className={s.sub}>{t("instantIntro")}</p></div>
      <div className={s.grid}>
        <section className={s.card}><h2 className={s.h2}>{t("forPros")}</h2>{(["ip1", "ip2", "ip3"] as const).map((k) => <p key={k} className={s.pre}>{t(k)}</p>)}<Link className={`${s.btn} ${s.primary}`} href={status === "authenticated" ? "/talent/profile?tab=instant" : "/login?next=/talent/profile"}>{t("findShifts")}</Link></section>
        <section className={s.card}><h2 className={s.h2}>{t("navEmployers")}</h2>{(["ie1", "ie2", "ie3"] as const).map((k) => <p key={k} className={s.pre}>{t(k)}</p>)}<Link className={`${s.btn} ${s.primary}`} href="/talent/employers">{t("postShift")}</Link></section>
      </div>
      <p className={s.msg}>{t("intermediary")}</p>
    </TalentPage>
  );
}
interface Urgent { id: string; title: string; employerName: string; city: string; startsAt: string; positions: number; urgent: boolean; notified: boolean; waiting: number }
export function AdminInstant({ canWrite }: { canWrite: boolean }) {
  const [status, setStatus] = useState("DISPUTED");
  const [page, setPage] = useState(1);
  const [msg, setMsg] = useState<string | null>(null);
  const { data: urgent } = useTalentLoad<Urgent[]>("admin/instant/urgent");
  const { data, error, reload } = useTalentLoad<{ total: number; pageSize: number; items: TalentBookingDto[] }>(`admin/instant/bookings?page=${page}${status ? `&status=${status}` : ""}`);
  return (
    <>
      <section className={s.card}><h2 className={s.h2}>Open shifts starting within 24 hours</h2>{!urgent ? <Skeletons n={1} /> : !urgent.length ? <p className={s.meta}>None.</p> : urgent.map((u) => <div key={u.id} className={s.split}><span>{u.title} · {u.employerName} · {u.city}</span><span className={s.meta}>{dateTime(u.startsAt)} · {u.waiting} waiting{u.urgent ? " · urgent" : ""}</span></div>)}</section>
      <div className={s.form}><Field label="Status"><select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All</option>{TALENT_BOOKING_STATUS.map((x) => <option key={x} value={x}>{word(x)}</option>)}</select></Field></div>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons /> : !data.items.length ? <Empty>Nothing here.</Empty> : <div className={s.grid}>{data.items.map((b) => (
        <article key={b.id} className={s.card}><span className={s.chip}>{word(b.status)}</span><ShiftFacts c={{ ...b.shift, startsAt: b.startsAt, endsAt: b.endsAt }} /><p className={s.meta}>{b.professional?.fullName}</p>
          {b.attendance && <p className={s.meta}>in {b.attendance.inAt ? dateTime(b.attendance.inAt) : "—"} · out {b.attendance.outAt ? dateTime(b.attendance.outAt) : "—"}</p>}
          {b.payment && <p className={s.meta}>payable {rupees(b.payment.payablePaise)} · received {rupees(b.payment.confirmedPaise)} · {word(`PAY_${b.payment.status}`)}</p>}
          {b.dispute && <div className={s.msg}><b>{b.dispute.openedBy.toLowerCase()}: {word(b.dispute.reason)}</b><p className={s.pre}>{b.dispute.details}</p>{b.dispute.resolution && <p className={s.pre}>{b.dispute.resolution}</p>}</div>}
          {canWrite && b.dispute?.status === "OPEN" && <Resolve start={b.payment?.payablePaise ?? 0} save={(payablePaise, note) => { setMsg(null); return talentSend(`admin/instant/disputes/${b.dispute!.id}/resolve`, { payablePaise, note }).then(reload).catch((e) => setMsg(talentError(e))); }} />}</article>
      ))}</div>}
      {data && <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />}
    </>
  );
}
function Resolve({ start, save }: { start: number; save: (p: number, n: string) => unknown }) {
  const [f, setF] = useState({ p: String(start / 100), n: "" });
  return <form className={s.form} onSubmit={(e) => { e.preventDefault(); void save(toPaise(f.p) ?? 0, f.n); }}><Field label="Total owed to the professional (₹)"><input type="number" min={0} step="0.01" required value={f.p} onChange={(e) => setF({ ...f, p: e.target.value })} /></Field><Field label="Reason (both sides see it)"><input required minLength={5} maxLength={1000} value={f.n} onChange={(e) => setF({ ...f, n: e.target.value })} /></Field><div><button className={`${s.btn} ${s.primary}`}>Decide</button></div></form>;
}
