"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { payableHours, type ConnectMessageDto, type RecruitShiftTerms, type RecruitTerms } from "@barbercue/shared";
import { connectErrorText, whenLabel } from "../../../lib/connect";
import {
  istDay,
  PAY_UNIT,
  recruitApi,
  rupeesFromPaise,
  type RecruitAgreementDto,
  type RecruitContextDto,
  type RecruitInterviewDto,
  type RecruitJobDto,
  type RecruitOffer,
  type RecruitShiftDto,
} from "../../../lib/connect-recruitment";
import s from "../connect.module.css";

type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<void>;
type Side = "CUSTOMER" | "SALON";
const conv = (id: string) => `conversations/${id}`;

/** Offers, interviews and agreements of one recruitment conversation, refreshed as the thread moves. */
export function useRecruitData(conversationId: string, enabled: boolean, lastSeq: number) {
  const [offers, setOffers] = useState<RecruitOffer[]>([]);
  const [interviews, setInterviews] = useState<RecruitInterviewDto[]>([]);
  const [agreements, setAgreements] = useState<Record<string, RecruitAgreementDto>>({});
  const load = useCallback(async () => {
    if (!enabled) return;
    const [o, i] = await Promise.all([
      recruitApi<RecruitOffer[]>(`${conv(conversationId)}/offers`).catch(() => [] as RecruitOffer[]),
      recruitApi<RecruitInterviewDto[]>(`${conv(conversationId)}/interviews`).catch(() => [] as RecruitInterviewDto[]),
    ]);
    setOffers(o);
    setInterviews(i);
    const ag: Record<string, RecruitAgreementDto> = {};
    await Promise.all(
      o.filter((x) => x.agreementId).map(async (x) => {
        const a = await recruitApi<RecruitAgreementDto>(`${conv(conversationId)}/agreements/${x.agreementId}`).catch(() => null);
        if (a) ag[a.id] = a;
      }),
    );
    setAgreements(ag);
  }, [conversationId, enabled]);
  useEffect(() => {
    // Deferred so a burst of new messages coalesces into one fetch.
    const t = setTimeout(() => void load(), 150);
    return () => clearTimeout(t);
  }, [load, lastSeq]);
  return { offers, interviews, agreements, reload: load };
}
export type RecruitData = ReturnType<typeof useRecruitData>;

/**
 * A RECRUITMENT_CARD message. Only the newest message about an offer/interview/agreement shows
 * the live, interactive card; older ones read as labelled system lines (less data on slow phones).
 */
export function RecruitCardMessage({ m, data, side, conversationId, run, latest }: { m: ConnectMessageDto; data: RecruitData; side: Side; conversationId: string; run: Run; latest: boolean }) {
  const card = (m.meta?.card ?? {}) as { type?: string; id?: string | null; systemType?: string | null };
  const label = <span className={s.sender}>FastQue · automatic message</span>;
  const plain = (
    <div className={`${s.bubble} ${s.system}`} role="note">
      {label}
      <div className={s.body}>{m.body}</div>
    </div>
  );
  if (!latest || !card.id) {
    if (card.type === "JOB" && card.id) return <JobMini id={card.id} body={m.body} />;
    return plain;
  }
  if (card.type === "SHIFT_OFFER") {
    const o = data.offers.find((x) => x.id === card.id);
    return o ? <OfferCard o={o} side={side} conversationId={conversationId} run={run} /> : plain;
  }
  if (card.type === "AGREEMENT") {
    const a = data.agreements[card.id];
    return a ? <AgreementCard a={a} side={side} conversationId={conversationId} run={run} note={m.body} /> : plain;
  }
  if (card.type === "INTERVIEW") {
    const i = data.interviews.find((x) => x.id === card.id);
    return i ? <InterviewCard i={i} side={side} conversationId={conversationId} run={run} /> : plain;
  }
  if (card.type === "JOB") return <JobMini id={card.id} body={m.body} />;
  return plain;
}

function JobMini({ id, body }: { id: string; body: string | null }) {
  const [job, setJob] = useState<RecruitJobDto | null>(null);
  useEffect(() => {
    void recruitApi<{ job: RecruitJobDto }>(`jobs/${id}`).then((r) => setJob(r.job)).catch(() => undefined);
  }, [id]);
  return (
    <div className={s.actionCard} role="group" aria-label="Job">
      <span className={s.sender}>FastQue · job attached to this conversation</span>
      {job ? (
        <>
          <b>💼 {job.title}</b>
          <span className={s.muted}>{job.employmentLabel} · {rupeesFromPaise(job.payMinPaise)}–{rupeesFromPaise(job.payMaxPaise)}/{PAY_UNIT[job.payUnit] ?? job.payUnit}{job.hours ? ` · ${job.hours}` : ""}</span>
          <Link className={`${s.ghost} ${s.small}`} href={`/jobs/${job.id}`}>View job</Link>
        </>
      ) : (
        <span>{body}</span>
      )}
    </div>
  );
}

const STATUS_TONE: Record<string, string> = { OPEN: s.high, AGREED: s.high, CONFIRMED: s.ok, COMPLETED: s.ok, DECLINED: s.urgent, WITHDRAWN: s.urgent, EXPIRED: s.urgent, CANCELLED: s.urgent, NO_SHOW: s.urgent, PROPOSED: s.high };
const statusText = (x: string) => x.replace(/_/g, " ").toLowerCase();

export function OfferCard({ o, side, conversationId, run }: { o: RecruitOffer; side: Side; conversationId: string; run: Run }) {
  const [counter, setCounter] = useState<null | "TIME" | "PAY">(null);
  const cur = o.revisions[o.revisions.length - 1];
  const t = cur?.terms;
  const decide = (action: string, extra: object = {}) => run(() => recruitApi(`${conv(conversationId)}/offers/${o.id}/decision`, "POST", { action, version: o.currentVersion, ...extra }));
  const waiting = o.status === "OPEN" && !o.can.accept && !o.can.confirm;
  return (
    <div className={s.actionCard} role="group" aria-label={o.kind === "SHIFT" ? "Shift offer" : "Job offer"}>
      <div className={s.between}>
        <b>{o.kind === "SHIFT" ? "🗓️ Shift offer" : "📝 Job offer"}{o.shift?.emergencyReplacement ? " · emergency" : ""}</b>
        <span className={`${s.badge} ${STATUS_TONE[o.status] ?? ""}`}>{statusText(o.status)} · v{o.currentVersion}</span>
      </div>
      <span className={s.muted}>{o.salon.name}{o.salon.city ? ` · ${o.salon.city}` : ""}{o.salon.address ? ` · ${o.salon.address}` : ""}</span>
      {t && <TermsTable t={t} vacancies={o.shift ? o.shift.vacancies - o.shift.filled : null} expiresAt={o.expiresAt} />}
      {o.revisions.length > 1 && (
        <details>
          <summary className={s.muted}>History ({o.revisions.length} versions)</summary>
          <div className={s.lines}>
            {o.revisions.map((r) => <div key={r.version}><span>v{r.version} · {r.proposedBy === "SALON" ? "Salon" : "Professional"}</span><span>{r.line}</span></div>)}
          </div>
        </details>
      )}
      {Array.isArray(o.conflicts) && o.conflicts.length > 0 && <p className={s.bannerError}>This clashes with {o.conflicts.length} confirmed shift{o.conflicts.length > 1 ? "s" : ""} you already have ({o.conflicts.map((c) => whenLabel(c.startsAt)).join(", ")}).</p>}
      {o.conflicts === true && <p className={s.banner}>This professional already has a confirmed shift at an overlapping time.</p>}
      {o.status === "AGREED" && side === "SALON" && <span className={s.muted}>You accepted v{o.currentVersion}. Waiting for the professional to confirm.</span>}
      {waiting && <span className={s.muted}>Waiting for the {side === "SALON" ? "professional" : "salon"} to respond.</span>}
      <div className={s.row}>
        {o.can.confirm && <button className={`${s.btn} ${s.small}`} onClick={() => window.confirm(`Confirm and book: ${cur?.line}?`) && void decide("CONFIRM")}>Confirm booking</button>}
        {o.can.accept && <button className={`${s.btn} ${s.small}`} onClick={() => window.confirm(`Accept version ${o.currentVersion}: ${cur?.line}?`) && void decide("ACCEPT")}>Accept</button>}
        {o.can.decline && <button className={`${s.ghost} ${s.small}`} onClick={() => void decide("DECLINE", { reason: window.prompt("Reason (optional)") || undefined })}>Decline</button>}
        {o.can.counter && t?.kind === "SHIFT" && <button className={`${s.ghost} ${s.small}`} onClick={() => setCounter("TIME")}>Request different timing</button>}
        {o.can.counter && <button className={`${s.ghost} ${s.small}`} onClick={() => setCounter("PAY")}>Propose different pay</button>}
        {o.can.withdraw && <button className={`${s.ghost} ${s.small}`} onClick={() => window.confirm("Withdraw this offer?") && void decide("WITHDRAW")}>Withdraw</button>}
      </div>
      {counter && t && (
        <CounterForm
          t={t}
          focus={counter}
          onCancel={() => setCounter(null)}
          onSubmit={(terms) => run(() => recruitApi(`${conv(conversationId)}/offers/${o.id}/counter`, "POST", { baseVersion: o.currentVersion, terms }), "Counter-offer sent.").then(() => setCounter(null))}
        />
      )}
    </div>
  );
}

function TermsTable({ t, vacancies, expiresAt }: { t: RecruitTerms; vacancies: number | null; expiresAt: string | null }) {
  if (t.kind === "SHIFT") {
    const hours = payableHours(t);
    return (
      <div className={s.kv}>
        <div><span>Date</span><b>{new Date(`${t.date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</b></div>
        <div><span>Time</span><b>{t.startTime} – {t.endTime}</b></div>
        <div><span>Payable hours</span><b>{hours} h</b></div>
        {t.hourlyRatePaise != null && <div><span>Hourly rate</span><b>{rupeesFromPaise(t.hourlyRatePaise)}</b></div>}
        <div><span>Guaranteed total</span><b>{rupeesFromPaise(t.totalPaise)}</b></div>
        {t.reportingTime && <div><span>Report by</span><b>{t.reportingTime}</b></div>}
        {vacancies != null && <div><span>Vacancies left</span><b>{vacancies}</b></div>}
        {expiresAt && <div><span>Offer expires</span><b>{whenLabel(expiresAt)}</b></div>}
        {t.incentives && <div><span>Incentives</span><b>{t.incentives}</b></div>}
      </div>
    );
  }
  return (
    <div className={s.kv}>
      <div><span>Type</span><b>{t.employmentType.replace("_", "-").toLowerCase()}</b></div>
      <div><span>Pay</span><b>{rupeesFromPaise(t.payPaise)}/{PAY_UNIT[t.payUnit]}</b></div>
      {!!t.days.length && <div><span>Days</span><b>{t.days.join(", ")}</b></div>}
      {t.startTime && <div><span>Hours</span><b>{t.startTime} – {t.endTime}</b></div>}
      {t.joiningDate && <div><span>Joining</span><b>{t.joiningDate}</b></div>}
      {t.accommodation != null && <div><span>Accommodation</span><b>{t.accommodation ? "Yes" : "No"}</b></div>}
      {t.incentives && <div><span>Incentives</span><b>{t.incentives}</b></div>}
      {t.benefits && <div><span>Benefits</span><b>{t.benefits}</b></div>}
      {expiresAt && <div><span>Offer expires</span><b>{whenLabel(expiresAt)}</b></div>}
    </div>
  );
}

function CounterForm({ t, focus, onSubmit, onCancel }: { t: RecruitTerms; focus: "TIME" | "PAY"; onSubmit: (t: RecruitTerms) => Promise<void>; onCancel: () => void }) {
  const [draft, setDraft] = useState<RecruitTerms>(t);
  const set = (patch: Partial<RecruitTerms>) => setDraft((d) => ({ ...d, ...patch }) as RecruitTerms);
  return (
    <form className={s.card} onSubmit={(e) => { e.preventDefault(); void onSubmit(draft); }}>
      <b>{focus === "TIME" ? "Different timing" : "Different compensation"}</b>
      {draft.kind === "SHIFT" ? (
        <div className={s.row}>
          {focus === "TIME" && <>
            <label className={s.field}>Date<input className={s.input} type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} /></label>
            <label className={s.field}>Start<input className={s.input} type="time" value={draft.startTime} onChange={(e) => set({ startTime: e.target.value })} /></label>
            <label className={s.field}>End<input className={s.input} type="time" value={draft.endTime} onChange={(e) => set({ endTime: e.target.value })} /></label>
          </>}
          <label className={s.field}>Total ₹<input className={s.input} type="number" min={0} value={draft.totalPaise / 100} onChange={(e) => set({ totalPaise: Math.round(Number(e.target.value) * 100) })} /></label>
        </div>
      ) : (
        <div className={s.row}>
          <label className={s.field}>Pay ₹<input className={s.input} type="number" min={0} value={draft.payPaise / 100} onChange={(e) => set({ payPaise: Math.round(Number(e.target.value) * 100) })} /></label>
          <label className={s.field}>Joining<input className={s.input} type="date" value={draft.joiningDate ?? ""} onChange={(e) => set({ joiningDate: e.target.value || undefined })} /></label>
          <label className={s.field}>Incentives<input className={s.input} value={draft.incentives ?? ""} onChange={(e) => set({ incentives: e.target.value || undefined })} /></label>
          <label className={s.row}><input type="checkbox" checked={!!draft.accommodation} onChange={(e) => set({ accommodation: e.target.checked })} /> Accommodation</label>
        </div>
      )}
      <label className={s.field}>Note<input className={s.input} maxLength={500} value={draft.note ?? ""} onChange={(e) => set({ note: e.target.value || undefined })} /></label>
      <div className={s.row}><button className={`${s.btn} ${s.small}`} type="submit">Send counter-offer</button><button type="button" className={`${s.ghost} ${s.small}`} onClick={onCancel}>Cancel</button></div>
      <span className={s.muted}>The posted job is not changed. Each counter is a new numbered version.</span>
    </form>
  );
}

function AgreementCard({ a, side, conversationId, run, note }: { a: RecruitAgreementDto; side: Side; conversationId: string; run: Run; note: string | null }) {
  const act = (action: string, reason?: string) => run(() => recruitApi(`${conv(conversationId)}/agreements/${a.id}/action`, "POST", { action, reason }));
  const [rating, setRating] = useState(5);
  return (
    <div className={s.actionCard} role="group" aria-label="Confirmed agreement">
      <span className={s.sender}>FastQue · confirmed terms (version {a.version})</span>
      <div className={s.between}><b>✅ {a.kind === "SHIFT" ? "Confirmed shift" : "Employment summary"}</b><span className={`${s.badge} ${STATUS_TONE[a.status] ?? ""}`}>{statusText(a.status)}</span></div>
      {note && <span className={s.muted}>{note}</span>}
      <TermsTable t={a.terms} vacancies={null} expiresAt={null} />
      {a.paymentMarkedAt && <span className={s.muted}>Marked paid {whenLabel(a.paymentMarkedAt)}{a.paymentConfirmedAt ? ` · received confirmed ${whenLabel(a.paymentConfirmedAt)}` : " · waiting for the professional to confirm"}</span>}
      {a.cancelReason && <span className={s.muted}>Cancelled: {a.cancelReason}</span>}
      <div className={s.row}>
        {a.can.complete && <button className={`${s.btn} ${s.small}`} onClick={() => void act("COMPLETE")}>Mark completed</button>}
        {a.can.noShow && <button className={`${s.ghost} ${s.small}`} onClick={() => window.confirm("Record a no-show?") && void act("NO_SHOW")}>No-show</button>}
        {a.can.markPaid && <button className={`${s.btn} ${s.small}`} onClick={() => window.confirm(`Mark ${rupeesFromPaise(a.totalPaise)} as paid?`) && void act("MARK_PAID")}>Mark paid</button>}
        {a.can.confirmPayment && <button className={`${s.btn} ${s.small}`} onClick={() => void act("CONFIRM_PAYMENT")}>I received the payment</button>}
        {a.can.cancel && <button className={`${s.ghost} ${s.small}`} onClick={() => { const r = window.prompt("Reason for cancelling"); if (r?.trim()) void act("CANCEL", r.trim()); }}>Cancel</button>}
      </div>
      {a.can.feedback && (
        <div className={s.row}>
          <label className={s.field}>Your rating
            <select className={s.input} value={rating} onChange={(e) => setRating(Number(e.target.value))}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{"★".repeat(n)}</option>)}</select>
          </label>
          <button className={`${s.ghost} ${s.small}`} onClick={() => void run(() => recruitApi(`${conv(conversationId)}/agreements/${a.id}/feedback`, "POST", { rating, comment: window.prompt("A short comment (optional)") || undefined }), "Thanks for your feedback.")}>Leave feedback</button>
        </div>
      )}
      {a.myFeedback && <span className={s.muted}>Your feedback: {"★".repeat(a.myFeedback.rating)}{side === "SALON" ? "" : ""}</span>}
    </div>
  );
}

function InterviewCard({ i, side, conversationId, run }: { i: RecruitInterviewDto; side: Side; conversationId: string; run: Run }) {
  const [resched, setResched] = useState(false);
  const decide = (action: string, reason?: string) => run(() => recruitApi(`${conv(conversationId)}/interviews/${i.id}/decision`, "POST", { action, version: i.version, reason }));
  const mySide = side === "SALON" ? "SALON" : "PROFESSIONAL";
  return (
    <div className={s.actionCard} role="group" aria-label="Interview">
      <div className={s.between}><b>🤝 Interview · {i.modeLabel}</b><span className={`${s.badge} ${STATUS_TONE[i.status] ?? ""}`}>{statusText(i.status)} · v{i.version}</span></div>
      <div className={s.kv}>
        <div><span>When</span><b>{whenLabel(i.startsAt)}</b></div>
        <div><span>Length</span><b>{i.durationMinutes} min</b></div>
        {i.location && <div><span>Where</span><b>{i.location}</b></div>}
        <div><span>Proposed by</span><b>{i.proposedBy === mySide ? "You" : i.proposedBy === "SALON" ? "Salon" : "Professional"}</b></div>
      </div>
      {i.status === "PROPOSED" && !i.can.confirm && <span className={s.muted}>Waiting for the other side to confirm.</span>}
      <div className={s.row}>
        {i.can.confirm && <button className={`${s.btn} ${s.small}`} onClick={() => void decide("CONFIRM")}>Confirm</button>}
        {i.can.reschedule && <button className={`${s.ghost} ${s.small}`} onClick={() => setResched(true)}>{i.can.confirm ? "Propose another time" : "Reschedule"}</button>}
        {i.can.complete && <button className={`${s.ghost} ${s.small}`} onClick={() => void decide("COMPLETE")}>Mark done</button>}
        {i.can.cancel && <button className={`${s.ghost} ${s.small}`} onClick={() => window.confirm("Cancel the interview?") && void decide("CANCEL", window.prompt("Reason (optional)") || undefined)}>Cancel</button>}
      </div>
      {resched && <InterviewForm initial={i} onCancel={() => setResched(false)} onSubmit={(b) => run(() => recruitApi(`${conv(conversationId)}/interviews/${i.id}/reschedule`, "POST", b), "New time proposed.").then(() => setResched(false))} />}
    </div>
  );
}

function localInput(iso: string) {
  return new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 16);
}
export function InterviewForm({ initial, onSubmit, onCancel, video }: { initial?: Partial<RecruitInterviewDto>; onSubmit: (b: object) => Promise<void>; onCancel: () => void; video?: boolean }) {
  const [mode, setMode] = useState(initial?.mode ?? "IN_PERSON");
  const [at, setAt] = useState(initial?.startsAt ? localInput(initial.startsAt) : `${istDay(1)}T11:00`);
  const [dur, setDur] = useState(initial?.durationMinutes ?? 30);
  const [loc, setLoc] = useState(initial?.location ?? "");
  return (
    <form className={s.card} onSubmit={(e) => { e.preventDefault(); void onSubmit({ mode, startsAt: new Date(`${at}:00+05:30`).toISOString(), durationMinutes: dur, location: loc || undefined }); }}>
      <div className={s.row}>
        <label className={s.field}>How
          <select className={s.input} value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="IN_PERSON">In person</option>
            <option value="PHONE">Phone call</option>
            <option value="VIDEO" disabled={!video}>Video call{video ? "" : " (needs a video integration)"}</option>
          </select>
        </label>
        <label className={s.field}>When (IST)<input className={s.input} type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} required /></label>
        <label className={s.field}>Minutes<input className={s.input} type="number" min={10} max={240} value={dur} onChange={(e) => setDur(Number(e.target.value))} /></label>
      </div>
      {mode === "IN_PERSON" && <label className={s.field}>Where<input className={s.input} value={loc} onChange={(e) => setLoc(e.target.value)} placeholder="Salon address or meeting point" required /></label>}
      <div className={s.row}><button className={`${s.btn} ${s.small}`} type="submit">Send</button><button type="button" className={`${s.ghost} ${s.small}`} onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

/** The recruitment header strip: who you are talking to, with only the fields you may see. */
export function RecruitHeader({ conversationId, lastSeq }: { conversationId: string; lastSeq: number }) {
  const [c, setC] = useState<RecruitContextDto | null>(null);
  useEffect(() => {
    void recruitApi<RecruitContextDto>(`${conv(conversationId)}/context`).then(setC).catch(() => undefined);
  }, [conversationId, lastSeq]);
  if (!c) return null;
  const p = c.professional;
  return (
    // Collapsed to one line by default so the thread keeps its room on a phone; tap to expand.
    <details className={s.bookingCard} aria-label="Recruitment details">
      {c.viewerSide === "SALON" && p ? (
        <>
          <summary className={s.between} style={{ cursor: "pointer" }}>
            <b>{p.displayName} · {p.professionLabel}</b>
            <span className={s.row}>{p.badges.map((b) => <span key={b.kind} className={`${s.badge} ${b.kind === "UNAVAILABLE" ? "" : s.ok}`}>{b.kind === "NEXT_SHIFT" && b.at ? `Next shift ${whenLabel(b.at)}` : b.label}</span>)}</span>
          </summary>
          <div className={s.kv}>
            <div><span>Experience</span><b>{p.experienceYears} yr</b></div>
            {!!p.skills.length && <div><span>Skills</span><b>{p.skills.join(", ")}</b></div>}
            <div><span>Expected pay</span><b>{p.expectedPayPaise ? `${rupeesFromPaise(p.expectedPayPaise)}/${PAY_UNIT[p.expectedPayUnit ?? ""] ?? ""}` : "Not stated"}</b></div>
            <div><span>Verification</span><b>{p.phoneVerified ? "Phone verified" : "Not verified"}</b></div>
            <div><span>Completed shifts</span><b>{p.completedShifts}</b></div>
            {c.application && <div><span>Application</span><b>{statusText(c.application.status)}</b></div>}
            <div><span>Phone</span><b>{p.phone ?? "Shared only with their consent"}</b></div>
          </div>
          {p.portfolioUrl && <a className={s.muted} href={p.portfolioUrl} target="_blank" rel="noreferrer noopener nofollow">Portfolio ↗</a>}
        </>
      ) : (
        <>
          <summary className={s.between} style={{ cursor: "pointer" }}>
            <b>{c.salon.name}{c.salon.verified ? " ✓" : ""}</b>
            <span className={s.muted}>{c.activeJob?.title ?? c.categoryLabel}{c.salon.rating != null ? ` · ★ ${c.salon.rating}` : ""}</span>
          </summary>
          <div className={s.kv}>
            <div><span>Location</span><b>{[c.salon.locality, c.salon.city].filter(Boolean).join(", ") || c.salon.address}</b></div>
            {c.activeJob && <div><span>Job</span><b>{c.activeJob.title}</b></div>}
            {c.activeJob && <div><span>Offered pay</span><b>{rupeesFromPaise(c.activeJob.payMinPaise)}–{rupeesFromPaise(c.activeJob.payMaxPaise)}/{PAY_UNIT[c.activeJob.payUnit]}</b></div>}
            {c.activeJob?.hours && <div><span>Hours</span><b>{c.activeJob.hours}</b></div>}
          </div>
          {c.salon.profilePath && <Link className={s.muted} href={c.salon.profilePath}>View salon profile</Link>}
        </>
      )}
      <span className={s.muted}>{c.categoryLabel}</span>
    </details>
  );
}

/** Side panel: offer a shift or job, propose an interview, suggestions and the terms summary. */
export function RecruitPanel({ conversationId, side }: { conversationId: string; side: Side }) {
  const [salonId, setSalonId] = useState<string | null>(null);
  useEffect(() => {
    if (side === "SALON") void recruitApi<RecruitContextDto>(`${conv(conversationId)}/context`).then((c) => setSalonId(c.salon.id)).catch(() => undefined);
  }, [conversationId, side]);
  const [open, setOpen] = useState<null | "SHIFT" | "JOB" | "INTERVIEW">(null);
  const [shifts, setShifts] = useState<RecruitShiftDto[]>([]);
  const [summary, setSummary] = useState<{ confirmed: { line: string; version: number }[]; proposed: { line: string; version: number; proposedBy: string | null }[]; note: string } | null>(null);
  const [sugs, setSugs] = useState<{ id: string; payload: { date: string | null; startTime: string; endTime: string; totalPaise: number | null }; note: string }[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<Partial<RecruitShiftTerms> | null>(null);
  const load = useCallback(() => {
    void recruitApi<typeof summary>(`${conv(conversationId)}/summary`).then(setSummary).catch(() => undefined);
    if (side === "SALON") {
      void recruitApi<typeof sugs>(`${conv(conversationId)}/suggestions`).then(setSugs).catch(() => undefined);
      if (salonId) void recruitApi<RecruitShiftDto[]>(`salons/${salonId}/shifts`).then(setShifts).catch(() => undefined);
    }
  }, [conversationId, side, salonId]);
  useEffect(load, [load]);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg(ok);
      setOpen(null);
      load();
    } catch (e) {
      setMsg(connectErrorText(e));
    }
  };
  return (
    <aside className={s.panel} aria-label="Recruitment actions">
      <div className={s.panelBody}>
        {msg && <p className={s.banner} role="status">{msg}</p>}
        <b>Actions</b>
        <div className={s.row}>
          {side === "SALON" && <button className={`${s.btn} ${s.small}`} onClick={() => setOpen("SHIFT")}>Offer a shift</button>}
          {side === "SALON" && <button className={`${s.ghost} ${s.small}`} onClick={() => setOpen("JOB")}>Send job offer</button>}
          <button className={`${s.ghost} ${s.small}`} onClick={() => setOpen("INTERVIEW")}>{side === "SALON" ? "Schedule interview" : "Request interview"}</button>
        </div>
        {open === "SHIFT" && salonId && <ShiftOfferForm salonId={salonId} shifts={shifts} prefill={prefill} onCancel={() => setOpen(null)} onSend={(shiftId) => run(() => recruitApi(`${conv(conversationId)}/offers`, "POST", { kind: "SHIFT", shiftId }), "Shift offer sent.")} onCreated={load} />}
        {open === "JOB" && <JobOfferForm onCancel={() => setOpen(null)} onSend={(terms) => run(() => recruitApi(`${conv(conversationId)}/offers`, "POST", { kind: "EMPLOYMENT", terms }), "Job offer sent.")} />}
        {open === "INTERVIEW" && <InterviewForm onCancel={() => setOpen(null)} onSubmit={(b) => run(() => recruitApi(`${conv(conversationId)}/interviews`, "POST", b), "Interview proposed.")} />}
        {!!sugs.length && (
          <section className={s.card} aria-label="Suggestions">
            <b>Suggested from the chat</b>
            {sugs.map((x) => (
              <div key={x.id} className={s.row}>
                <span className={s.grow}>{x.payload.date ?? "Date?"} · {x.payload.startTime}–{x.payload.endTime}{x.payload.totalPaise ? ` · ${rupeesFromPaise(x.payload.totalPaise)}` : ""}</span>
                <button className={`${s.ghost} ${s.small}`} onClick={() => { setPrefill({ date: x.payload.date ?? istDay(1), startTime: x.payload.startTime, endTime: x.payload.endTime, totalPaise: x.payload.totalPaise ?? 0 }); setOpen("SHIFT"); }}>Review as offer</button>
                <button className={s.tool} onClick={() => void run(() => recruitApi(`${conv(conversationId)}/suggestions/${x.id}/dismiss`, "POST"), "Dismissed.")}>Dismiss</button>
              </div>
            ))}
            <span className={s.muted}>{sugs[0].note}</span>
          </section>
        )}
        {summary && (
          <section className={s.card} aria-label="Terms summary">
            <b>Terms summary</b>
            <span className={s.muted}>Confirmed</span>
            {summary.confirmed.length ? summary.confirmed.map((x, i) => <span key={i}>✅ {x.line} (v{x.version})</span>) : <span className={s.muted}>Nothing confirmed yet.</span>}
            <span className={s.muted}>Proposed, not agreed</span>
            {summary.proposed.length ? summary.proposed.map((x, i) => <span key={i}>⏳ {x.line} (v{x.version}{x.proposedBy ? `, by ${x.proposedBy === "SALON" ? "salon" : "professional"}` : ""})</span>) : <span className={s.muted}>No open proposals.</span>}
            <span className={s.muted}>{summary.note}</span>
          </section>
        )}
      </div>
    </aside>
  );
}

function ShiftOfferForm({ salonId, shifts, prefill, onSend, onCancel, onCreated }: { salonId: string; shifts: RecruitShiftDto[]; prefill: Partial<RecruitShiftTerms> | null; onSend: (shiftId: string) => Promise<void>; onCancel: () => void; onCreated: () => void }) {
  const open = shifts.filter((x) => x.status === "OPEN" && x.remaining > 0 && new Date(x.startsAt) > new Date());
  const [pick, setPick] = useState(open[0]?.id ?? "new");
  const [title, setTitle] = useState("Shift cover");
  const [date, setDate] = useState(prefill?.date ?? istDay(1));
  const [start, setStart] = useState(prefill?.startTime ?? "10:00");
  const [end, setEnd] = useState(prefill?.endTime ?? "15:00");
  const [total, setTotal] = useState((prefill?.totalPaise ?? 100_000) / 100);
  const [vac, setVac] = useState(1);
  const [report, setReport] = useState("");
  const [emergency, setEmergency] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    setErr(null);
    try {
      let id = pick;
      if (pick === "new") {
        const sh = await recruitApi<RecruitShiftDto>(`salons/${salonId}/shifts`, "POST", { title, vacancies: vac, emergencyReplacement: emergency, expiresInHours: 24, terms: { kind: "SHIFT", date, startTime: start, endTime: end, totalPaise: Math.round(total * 100), reportingTime: report || undefined } });
        id = sh.id;
        onCreated();
      }
      await onSend(id);
    } catch (e) {
      setErr(connectErrorText(e));
    }
  };
  return (
    <form className={s.card} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <label className={s.field}>Shift
        <select className={s.input} value={pick} onChange={(e) => setPick(e.target.value)}>
          {open.map((x) => <option key={x.id} value={x.id}>{x.title} · {x.line} · {x.remaining} left</option>)}
          <option value="new">New shift…</option>
        </select>
      </label>
      {pick === "new" && (
        <>
          <label className={s.field}>Title<input className={s.input} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} /></label>
          <div className={s.row}>
            <label className={s.field}>Date<input className={s.input} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label className={s.field}>Start<input className={s.input} type="time" value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <label className={s.field}>End<input className={s.input} type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
          </div>
          <div className={s.row}>
            <label className={s.field}>Guaranteed ₹<input className={s.input} type="number" min={0} value={total} onChange={(e) => setTotal(Number(e.target.value))} /></label>
            <label className={s.field}>Vacancies<input className={s.input} type="number" min={1} max={50} value={vac} onChange={(e) => setVac(Number(e.target.value))} /></label>
            <label className={s.field}>Report by<input className={s.input} type="time" value={report} onChange={(e) => setReport(e.target.value)} /></label>
          </div>
          <label className={s.row}><input type="checkbox" checked={emergency} onChange={(e) => setEmergency(e.target.checked)} /> Emergency replacement</label>
        </>
      )}
      {err && <p className={s.bannerError}>{err}</p>}
      <div className={s.row}><button className={`${s.btn} ${s.small}`} type="submit">Send offer</button><button type="button" className={`${s.ghost} ${s.small}`} onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function JobOfferForm({ onSend, onCancel }: { onSend: (t: RecruitTerms) => Promise<void>; onCancel: () => void }) {
  const [type, setType] = useState<"FULL_TIME" | "PART_TIME" | "FREELANCE">("FULL_TIME");
  const [pay, setPay] = useState(20000);
  const [unit, setUnit] = useState<"MONTH" | "DAY" | "HOUR">("MONTH");
  const [joining, setJoining] = useState(istDay(7));
  const [acc, setAcc] = useState(false);
  const [inc, setInc] = useState("");
  return (
    <form className={s.card} onSubmit={(e) => { e.preventDefault(); void onSend({ kind: "EMPLOYMENT", employmentType: type, payUnit: unit, payPaise: Math.round(pay * 100), days: [], joiningDate: joining, accommodation: acc, incentives: inc || undefined }); }}>
      <div className={s.row}>
        <label className={s.field}>Type<select className={s.input} value={type} onChange={(e) => setType(e.target.value as typeof type)}><option value="FULL_TIME">Full-time</option><option value="PART_TIME">Part-time</option><option value="FREELANCE">Freelance</option></select></label>
        <label className={s.field}>Pay ₹<input className={s.input} type="number" min={0} value={pay} onChange={(e) => setPay(Number(e.target.value))} /></label>
        <label className={s.field}>Per<select className={s.input} value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)}><option value="MONTH">month</option><option value="DAY">day</option><option value="HOUR">hour</option></select></label>
      </div>
      <div className={s.row}>
        <label className={s.field}>Joining<input className={s.input} type="date" value={joining} onChange={(e) => setJoining(e.target.value)} /></label>
        <label className={s.field}>Incentives<input className={s.input} value={inc} onChange={(e) => setInc(e.target.value)} maxLength={300} /></label>
      </div>
      <label className={s.row}><input type="checkbox" checked={acc} onChange={(e) => setAcc(e.target.checked)} /> Accommodation provided</label>
      <div className={s.row}><button className={`${s.btn} ${s.small}`} type="submit">Send job offer</button><button type="button" className={`${s.ghost} ${s.small}`} onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
