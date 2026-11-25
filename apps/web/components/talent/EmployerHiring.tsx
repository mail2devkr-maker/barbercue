"use client";

import { useEffect, useRef, useState } from "react";
import {
  TALENT_EMPLOYER_STAGE_NEXT, TALENT_OPEN_STAGES, TALENT_OUTCOMES, TALENT_PIPELINE, TALENT_PROFESSIONS, type TalentApplicationDetail, type TalentBoardCard, type TalentEmployerDto, type TalentEmployerVacancy, type TalentInterviewDto, type TalentManagedDto, type TalentOfferDto, type TalentPlacementDto, type TalentStage,
} from "@barbercue/shared";
import { date, experience, rupees, talentError, talentSend, toPaise, useTalentCopy, useTalentLoad, word } from "../../lib/talent";
import { Empty, ErrorNote, Field, ProfileBody, Skeletons } from "./TalentUi";
import s from "./talent.module.css";

export const dateTime = (iso: string) => new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const plus = (n: number) => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
const PRE_OFFER: TalentStage[] = ["UNDER_REVIEW", "SHORTLISTED", "INTERVIEW_COMPLETED", "SKILL_ASSESSMENT"];

/** Kanban board. Cards move through buttons (keyboard and phone friendly), never by accidental drag. */
export function Board({ e }: { e: TalentEmployerDto }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const [vacancy, setVacancy] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const { data: jobs } = useTalentLoad<TalentEmployerVacancy[]>(`employers/${e.id}/vacancies`);
  const { data, error, reload } = useTalentLoad<{ items: TalentBoardCard[]; truncated: boolean }>(`employers/${e.id}/board${vacancy ? `?vacancyId=${vacancy}` : ""}`);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Skeletons />;
  const of = (st: TalentStage) => data.items.filter((c) => c.stage === st);
  const ended = data.items.filter((c) => TALENT_OUTCOMES.includes(c.stage));
  const compared = data.items.filter((c) => picked.includes(c.id));
  const card = (c: TalentBoardCard) => (
    <article key={c.id} className={s.card}>
      <button type="button" className={s.cardLink} onClick={() => setOpen(c.id)}>{c.professional.fullName}</button>
      <p className={s.meta}>{c.vacancyTitle} · {experience(c.professional.experienceMonths, hi)}</p>
      {c.nextInterviewAt && <p className={s.meta}>{dateTime(c.nextInterviewAt)}</p>}
      {c.interviewRequestedAt && c.stage !== "INTERVIEW_SCHEDULED" && <span className={`${s.chip} ${s.hot}`}>{t("interviewRequested")}</span>}
      <label className={s.check}><input type="checkbox" checked={picked.includes(c.id)} disabled={!picked.includes(c.id) && picked.length >= 3} onChange={(ev) => setPicked(ev.target.checked ? [...picked, c.id] : picked.filter((x) => x !== c.id))} /> <span>{t("compare")}</span></label>
    </article>
  );
  return (
    <>
      <div className={s.form}><Field label={t("myVacancies")}><select value={vacancy} onChange={(ev) => { setVacancy(ev.target.value); setPicked([]); }}><option value="">{t("any")}</option>{jobs?.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</select></Field></div>
      {data.truncated && <p className={s.msg}>{t("boardLimit")}</p>}
      {compared.length > 1 && <Compare cards={compared} clear={() => setPicked([])} />}
      {data.items.length === 0 ? <Empty>0 {t("candidates")}</Empty> : (
        <div className={s.board} role="list" aria-label={t("board")}>
          {TALENT_PIPELINE.map((st) => (
            <section key={st} className={s.column} role="listitem" aria-label={word(st, hi)}>
              <h3>{word(st, hi)} <span className={s.meta}>{of(st).length}</span></h3>
              {of(st).map(card)}
            </section>
          ))}
        </div>
      )}
      {ended.length > 0 && <details><summary className={s.btn}>{t("ended")} ({ended.length})</summary><div className={s.grid} style={{ marginTop: 12 }}>{ended.map((c) => <div key={c.id}><span className={s.chip}>{word(c.stage, hi)}</span>{card(c)}</div>)}</div></details>}
      {open && <Detail e={e} id={open} close={() => { setOpen(null); reload(); }} />}
    </>
  );
}

function Compare({ cards, clear }: { cards: TalentBoardCard[]; clear: () => void }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const rows: [string, (c: TalentBoardCard) => string][] = [
    [t("stage"), (c) => word(c.stage, hi)], [t("experience"), (c) => experience(c.professional.experienceMonths, hi)], [t("where"), (c) => c.professional.city],
    [t("skills"), (c) => c.professional.skills.map((k) => `${k.name}${k.verified ? " ✓" : ""}`).join(", ") || "—"], [t("languages").split("(")[0], (c) => c.professional.languages.join(", ") || "—"],
    [t("availability"), (c) => c.professional.availability.map((a) => word(a, hi)).join(", ")], [t("salary"), (c) => (c.professional.expectedSalaryPaise ? rupees(c.professional.expectedSalaryPaise) : "—")],
  ];
  return (
    <section className={s.card}>
      <div className={s.split}><h2 className={s.h2}>{t("compare")}</h2><button type="button" className={s.btn} onClick={clear}>{t("clear")}</button></div>
      <div className={s.tableWrap}><table className={s.table}><thead><tr><th scope="col" /><>{cards.map((c) => <th key={c.id} scope="col">{c.professional.fullName}</th>)}</></tr></thead><tbody>{rows.map(([l, f]) => <tr key={l}><th scope="row">{l}</th>{cards.map((c) => <td key={c.id}>{f(c)}</td>)}</tr>)}</tbody></table></div>
    </section>
  );
}

type Run = (path: string, body?: unknown, method?: "POST" | "PUT") => Promise<boolean>;
function Detail({ e, id, close }: { e: TalentEmployerDto; id: string; close: () => void }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const ref = useRef<HTMLDialogElement>(null);
  const { data: d, error, setData, reload } = useTalentLoad<TalentApplicationDetail>(`employers/${e.id}/applications/${id}`);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const run: Run = async (path, body, method = "POST") => {
    setBusy(true);
    setMsg(null);
    try {
      setData(await talentSend<TalentApplicationDetail>(`employers/${e.id}/${path}`, body, method));
      return true;
    } catch (err) {
      setMsg(talentError(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const stage = async (to: TalentStage) => {
    try {
      await talentSend(`employers/${e.id}/applications/${id}/stage`, { stage: to });
      reload();
    } catch (err) {
      setMsg(talentError(err));
    }
  };
  return (
    <dialog ref={ref} className={s.dialog} onClose={close} aria-label={d?.card.professional.fullName ?? t("loading")}>
      <div className={s.split}><button type="button" className={s.btn} onClick={() => ref.current?.close()}>✕ {t("close")}</button>{d && <span className={`${s.chip} ${s.ok}`}>{word(d.card.stage, hi)}</span>}</div>
      {error ? <ErrorNote error={error} /> : !d ? <Skeletons n={1} /> : (
        <>
          <ProfileBody p={d.card.professional} open={false} />
          <p className={s.meta}>{d.card.vacancyTitle}</p>
          {d.card.note && <p className={s.msg}>{d.card.note}</p>}
          {d.card.phone && <a className={s.btn} href={`tel:${d.card.phone}`}>{d.card.phone}</a>}
          {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
          <div className={s.row}>{(TALENT_EMPLOYER_STAGE_NEXT[d.card.stage] ?? []).map((x) => <button key={x} type="button" className={s.btn} disabled={busy} onClick={() => void stage(x)}>→ {word(x, hi)}</button>)}</div>

          <section className={s.card}>
            <h2 className={s.h2}>{t("interviews")}</h2>
            {d.interviews.map((i) => <InterviewRow key={i.id} i={i} run={run} busy={busy} />)}
            {TALENT_OPEN_STAGES.includes(d.card.stage) && !d.interviews.some((i) => i.status === "SCHEDULED") && <InterviewForm label={t("schedule")} busy={busy} save={(b) => run(`applications/${id}/interviews`, b)} />}
          </section>

          <section className={s.card}>
            <h2 className={s.h2}>{t("assessments")}</h2>
            {d.assessments.map((a) => (
              <div key={a.id}>
                <b>{a.title}</b> <span className={s.chip}>{word(a.result ?? a.status, hi)}</span>
                {a.scores.map((x) => <p key={x.skill} className={s.meta}>{x.skill}: {x.score}/5</p>)}
                {a.note && <p className={s.meta}>{a.note}</p>}
                {a.status === "OPEN" && <ScoreForm busy={busy} save={(b) => run(`assessments/${a.id}/result`, b)} />}
              </div>
            ))}
            {TALENT_OPEN_STAGES.includes(d.card.stage) && d.card.stage !== "INTERVIEW_SCHEDULED" && <AssessForm busy={busy} save={(b) => run(`applications/${id}/assessments`, b)} />}
          </section>

          <section className={s.card}>
            <h2 className={s.h2}>{t("offers")}</h2>
            {d.offers.map((o) => <div key={o.id}><OfferFacts o={o} />{o.status === "SENT" && <Ask label={t("withdrawOffer")} busy={busy} go={(reason) => run(`offers/${o.id}/withdraw`, { reason })} />}</div>)}
            {PRE_OFFER.includes(d.card.stage) && <OfferForm busy={busy} save={(b) => run(`applications/${id}/offers`, b)} />}
          </section>

          {d.placement && (
            <section className={s.card}>
              <h2 className={s.h2}>{t("joining")}</h2>
              <PlacementFacts p={d.placement} />
              {["AWAITING_JOINING", "JOINED"].includes(d.placement.status) && <StartForm busy={busy} save={(startDate) => run(`applications/${id}/start`, { startDate })} />}
              {d.placement.status === "AWAITING_JOINING" && <Ask label={t("cancelJoining")} busy={busy} go={(reason) => run(`applications/${id}/cancel-joining`, { reason })} />}
            </section>
          )}

          <section className={s.card}>
            <h2 className={s.h2}>{t("privateNotes")}</h2>
            <p className={s.meta}>{t("selected")}</p>
            {d.notes.map((n) => <p key={n.id} className={s.pre}>{n.body} <span className={s.meta}>{dateTime(n.createdAt)}</span></p>)}
            <Field label={t("add")}><textarea value={note} maxLength={2000} onChange={(ev) => setNote(ev.target.value)} /></Field>
            <div><button type="button" className={s.btn} disabled={busy || !note.trim()} onClick={() => void run(`applications/${id}/notes`, { body: note }).then((k) => k && setNote(""))}>{t("add")}</button></div>
          </section>
          <ol className={s.timeline}>{d.history.map((h, i) => <li key={i}>{word(h.stage, hi)} · {dateTime(h.at)}</li>)}</ol>
        </>
      )}
    </dialog>
  );
}

/** A button that asks for the reason before acting. */
export function Ask({ label, go, busy }: { label: string; go: (reason: string) => unknown; busy?: boolean }) {
  const { t } = useTalentCopy();
  const [open, setOpen] = useState(false);
  const [r, setR] = useState("");
  if (!open) return <button type="button" className={`${s.btn} ${s.danger}`} disabled={busy} onClick={() => setOpen(true)}>{label}</button>;
  return (
    <form onSubmit={(ev) => { ev.preventDefault(); void go(r); setOpen(false); setR(""); }}>
      <Field label={`${label}: ${t("reason")}`}><input required minLength={5} maxLength={300} value={r} onChange={(ev) => setR(ev.target.value)} /></Field>
      <div className={s.row}><button className={`${s.btn} ${s.danger}`} disabled={busy}>{label}</button><button type="button" className={s.btn} onClick={() => setOpen(false)}>{t("back")}</button></div>
    </form>
  );
}

type Save = (b: object) => Promise<boolean>;
function InterviewForm({ label, save, busy }: { label: string; save: Save; busy: boolean }) {
  const { t } = useTalentCopy();
  const [f, setF] = useState({ at: "", minutes: "30", mode: "IN_PERSON", location: "", message: "" });
  return (
    <details><summary className={s.btn}>{label}</summary>
      <form className={s.form} style={{ marginTop: 12 }} onSubmit={(ev) => { ev.preventDefault(); void save({ startsAt: new Date(f.at).toISOString(), durationMinutes: Number(f.minutes), mode: f.mode, location: f.location, message: f.message || null }); }}>
        <Field label={t("when")}><input type="datetime-local" required value={f.at} onChange={(ev) => setF({ ...f, at: ev.target.value })} /></Field>
        <Field label={t("minutes")}><input type="number" min={10} max={480} required value={f.minutes} onChange={(ev) => setF({ ...f, minutes: ev.target.value })} /></Field>
        <Field label={t("mode")}><select value={f.mode} onChange={(ev) => setF({ ...f, mode: ev.target.value })}>{["IN_PERSON", "PHONE", "VIDEO"].map((m) => <option key={m} value={m}>{word(m)}</option>)}</select></Field>
        <Field label={t("place")}><input required minLength={3} maxLength={300} value={f.location} onChange={(ev) => setF({ ...f, location: ev.target.value })} /></Field>
        <Field label={t("messageToCandidate")} wide><textarea maxLength={600} value={f.message} onChange={(ev) => setF({ ...f, message: ev.target.value })} /></Field>
        <div><button className={`${s.btn} ${s.primary}`} disabled={busy}>{label}</button></div>
      </form>
    </details>
  );
}
function InterviewRow({ i, run, busy }: { i: TalentInterviewDto; run: Run; busy: boolean }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const [f, setF] = useState({ outcome: "COMPLETED", result: "PASS", note: "", reason: "" });
  return (
    <div>
      <b>{dateTime(i.startsAt)}</b> · {i.durationMinutes} min · {word(i.mode, hi)} · {i.location}
      <div className={s.chips}><span className={s.chip}>{word(i.status, hi)}</span>{i.status === "SCHEDULED" && <span className={s.chip}>{word(i.reply === "PENDING" ? "SENT" : i.reply, hi)}</span>}{i.result && <span className={s.chip}>{word(i.result, hi)}</span>}{i.attendedConfirmedAt && <span className={`${s.chip} ${s.ok}`}>{t("candidateAttended")}</span>}</div>
      {i.replyNote && <p className={s.meta}>{i.replyNote}</p>}{i.note && <p className={s.meta}>{i.note}</p>}{i.reason && <p className={s.meta}>{i.reason}</p>}
      {i.status === "SCHEDULED" && (
        <>
          <InterviewForm label={t("reschedule")} busy={busy} save={(b) => run(`interviews/${i.id}`, b, "PUT")} />
          <details><summary className={s.btn}>{t("recordOutcome")}</summary>
            <form className={s.form} style={{ marginTop: 12 }} onSubmit={(ev) => { ev.preventDefault(); void run(`interviews/${i.id}/close`, { outcome: f.outcome, result: f.outcome === "COMPLETED" ? f.result : null, note: f.note || null, reason: f.reason || null }); }}>
              <Field label={t("outcome")}><select value={f.outcome} onChange={(ev) => setF({ ...f, outcome: ev.target.value })}>{["COMPLETED", "CANCELLED", "NO_SHOW"].map((x) => <option key={x} value={x}>{word(x, hi)}</option>)}</select></Field>
              {f.outcome === "COMPLETED" ? <><Field label={t("result")}><select value={f.result} onChange={(ev) => setF({ ...f, result: ev.target.value })}>{["PASS", "HOLD", "FAIL"].map((x) => <option key={x} value={x}>{word(x, hi)}</option>)}</select></Field><Field label={t("privateNotes")} wide><textarea value={f.note} maxLength={1000} onChange={(ev) => setF({ ...f, note: ev.target.value })} /></Field></>
                : <Field label={`${t("reason")} (${t("candidateSees")})`}><input required maxLength={300} value={f.reason} onChange={(ev) => setF({ ...f, reason: ev.target.value })} /></Field>}
              <div><button className={`${s.btn} ${s.primary}`} disabled={busy}>{t("saveChanges")}</button></div>
            </form>
          </details>
        </>
      )}
    </div>
  );
}
function AssessForm({ save, busy }: { save: Save; busy: boolean }) {
  const { t } = useTalentCopy();
  const [f, setF] = useState({ title: "", at: "", instructions: "" });
  return (
    <details><summary className={s.btn}>{t("addAssessment")}</summary>
      <form className={s.form} style={{ marginTop: 12 }} onSubmit={(ev) => { ev.preventDefault(); void save({ title: f.title, scheduledAt: f.at ? new Date(f.at).toISOString() : null, instructions: f.instructions || null }); }}>
        <Field label={t("skills")}><input required minLength={3} maxLength={120} value={f.title} onChange={(ev) => setF({ ...f, title: ev.target.value })} /></Field>
        <Field label={t("when")}><input type="datetime-local" value={f.at} onChange={(ev) => setF({ ...f, at: ev.target.value })} /></Field>
        <Field label={t("messageToCandidate")} wide><textarea maxLength={1000} value={f.instructions} onChange={(ev) => setF({ ...f, instructions: ev.target.value })} /></Field>
        <div><button className={`${s.btn} ${s.primary}`} disabled={busy}>{t("add")}</button></div>
      </form>
    </details>
  );
}
function ScoreForm({ save, busy }: { save: Save; busy: boolean }) {
  const { t, lang } = useTalentCopy();
  const [f, setF] = useState({ skill: "", score: "3", result: "PASS", note: "" });
  return (
    <form className={s.form} onSubmit={(ev) => { ev.preventDefault(); void save({ scores: [{ skill: f.skill, score: Number(f.score) }], result: f.result, note: f.note || null }); }}>
      <Field label={t("skills")}><input required value={f.skill} maxLength={60} onChange={(ev) => setF({ ...f, skill: ev.target.value })} /></Field>
      <Field label="1–5"><input type="number" min={1} max={5} required value={f.score} onChange={(ev) => setF({ ...f, score: ev.target.value })} /></Field>
      <Field label={t("result")}><select value={f.result} onChange={(ev) => setF({ ...f, result: ev.target.value })}>{["PASS", "HOLD", "FAIL"].map((x) => <option key={x} value={x}>{word(x, lang === "hi")}</option>)}</select></Field>
      <Field label={t("privateNotes")}><input maxLength={1000} value={f.note} onChange={(ev) => setF({ ...f, note: ev.target.value })} /></Field>
      <div><button className={`${s.btn} ${s.primary}`} disabled={busy}>{t("saveChanges")}</button></div>
    </form>
  );
}
function OfferForm({ save, busy }: { save: Save; busy: boolean }) {
  const { t } = useTalentCopy();
  const [f, setF] = useState({ pay: "", payPeriod: "MONTH", commissionText: "", terms: "", workingHours: "", weeklyLeave: "", joiningDate: plus(7), replyBy: plus(3) });
  const inp = (k: keyof typeof f, label: string, x: React.InputHTMLAttributes<HTMLInputElement> = {}) => <Field label={label}><input value={f[k]} onChange={(ev) => setF({ ...f, [k]: ev.target.value })} {...x} /></Field>;
  return (
    <details><summary className={s.btn}>{t("makeOffer")}</summary>
      <form className={s.form} style={{ marginTop: 12 }} onSubmit={(ev) => { ev.preventDefault(); void save({ salaryPaise: toPaise(f.pay), payPeriod: f.payPeriod, commissionText: f.commissionText || null, terms: f.terms, workingHours: f.workingHours, weeklyLeave: f.weeklyLeave || null, joiningDate: f.joiningDate, replyBy: f.replyBy }); }}>
        {inp("pay", `${t("guaranteed")} (₹)`, { type: "number", min: 1, required: true })}
        <Field label="Per"><select value={f.payPeriod} onChange={(ev) => setF({ ...f, payPeriod: ev.target.value })}><option value="MONTH">Month</option><option value="DAY">Day</option><option value="HOUR">Hour</option></select></Field>
        {inp("commissionText", t("commission"), { maxLength: 200 })}{inp("workingHours", t("hours"), { required: true, minLength: 2 })}{inp("weeklyLeave", t("weeklyLeave"))}
        {inp("joiningDate", t("joining"), { type: "date", required: true, min: today() })}{inp("replyBy", t("replyBy"), { type: "date", required: true, min: today(), max: f.joiningDate })}
        <Field label={t("terms")} wide><textarea required minLength={10} maxLength={3000} value={f.terms} onChange={(ev) => setF({ ...f, terms: ev.target.value })} /></Field>
        <div><button className={`${s.btn} ${s.primary}`} disabled={busy}>{t("makeOffer")}</button></div>
      </form>
    </details>
  );
}
export function StartForm({ save, busy }: { save: (d: string) => unknown; busy: boolean }) {
  const { t } = useTalentCopy();
  const [d, setD] = useState(today());
  return <form className={s.row} onSubmit={(ev) => { ev.preventDefault(); void save(d); }}><Field label={t("startDate")}><input type="date" required max={today()} value={d} onChange={(ev) => setD(ev.target.value)} /></Field><button className={`${s.btn} ${s.primary}`} disabled={busy}>{t("confirmStart")}</button></form>;
}
export function OfferFacts({ o }: { o: TalentOfferDto }) {
  const { t, lang } = useTalentCopy();
  return (
    <>
      <div className={s.split}><span className={s.pay}>{rupees(o.salaryPaise)} / {o.payPeriod.toLowerCase()}</span><span className={`${s.chip} ${o.status === "ACCEPTED" ? s.ok : ""}`}>{word(o.status, lang === "hi")}</span></div>
      <p className={s.meta}>{t("joining")} {date(o.joiningDate)} · {t("replyBy")} {date(o.replyBy)} · {o.workingHours}{o.weeklyLeave ? ` · ${t("weeklyLeave")}: ${o.weeklyLeave}` : ""}</p>
      {o.commissionText && <p className={s.meta}>{t("commission")}: {o.commissionText}</p>}
      <p className={s.pre}>{o.terms}</p>
      {o.reason && <p className={s.meta}>{o.reason}</p>}
    </>
  );
}
export function PlacementFacts({ p }: { p: TalentPlacementDto }) {
  const { t, lang } = useTalentCopy();
  const differ = p.employerStartDate && p.professionalStartDate && p.employerStartDate !== p.professionalStartDate;
  return (
    <>
      <div className={s.split}><b>{p.candidateName} · {p.title}</b><span className={`${s.chip} ${p.status === "CONFIRMED" ? s.ok : ""}`}>{word(p.status, lang === "hi")}</span></div>
      <dl className={s.dl}>
        <div><dt>{t("joining")}</dt><dd>{date(p.plannedDate)}</dd></div>
        <div><dt>{t("employerSays")}</dt><dd>{p.employerStartDate ? date(p.employerStartDate) : "—"}</dd></div>
        <div><dt>{t("candidateSays")}</dt><dd>{p.professionalStartDate ? date(p.professionalStartDate) : "—"}</dd></div>
        {p.replacementUntil && <div><dt>{t("replacementUntil")}</dt><dd>{date(p.replacementUntil)}</dd></div>}
      </dl>
      {differ && <p className={s.msg}>{t("datesDiffer")}</p>}
      {p.reason && <p className={s.meta}>{p.reason}</p>}
    </>
  );
}

interface Lists { interviews: TalentInterviewDto[]; offers: TalentOfferDto[]; placements: TalentPlacementDto[] }
export function HiringLists({ e, show }: { e: TalentEmployerDto; show: keyof Lists }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const { data, error, reload } = useTalentLoad<Lists>(`employers/${e.id}/hiring`);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Skeletons n={2} />;
  if (!data[show].length) return <Empty>{t("nothingYet")}</Empty>;
  return (
    <>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      <div className={s.grid}>
        {show === "interviews" && data.interviews.map((i) => <article key={i.id} className={s.card}><div className={s.split}><h3>{i.candidateName}</h3><span className={s.chip}>{word(i.status, hi)}</span></div><p className={s.meta}>{i.title}</p><b>{dateTime(i.startsAt)}</b>{i.status === "SCHEDULED" && <p className={s.meta}>{word(i.reply === "PENDING" ? "SENT" : i.reply, hi)}</p>}<div><button type="button" className={s.btn} onClick={() => setOpen(i.applicationId)}>{t("openCandidate")}</button></div></article>)}
        {show === "offers" && data.offers.map((o) => <article key={o.id} className={s.card}><h3>{o.candidateName} · {o.title}</h3><OfferFacts o={o} /><div><button type="button" className={s.btn} onClick={() => setOpen(o.applicationId)}>{t("openCandidate")}</button></div></article>)}
        {show === "placements" && data.placements.map((p) => (
          <article key={p.id} className={s.card}><PlacementFacts p={p} /><div className={s.row}><button type="button" className={s.btn} onClick={() => setOpen(p.applicationId)}>{t("openCandidate")}</button>
            {p.status === "CONFIRMED" && p.replacementUntil && p.replacementUntil >= today() && <Ask label={t("askReplacement")} go={(reason) => talentSend(`employers/${e.id}/placements/${p.id}/replacement`, { reason }).then(reload).catch((x) => setMsg(talentError(x)))} />}</div></article>
        ))}
      </div>
      {open && <Detail e={e} id={open} close={() => { setOpen(null); reload(); }} />}
    </>
  );
}

export function Assisted({ e }: { e: TalentEmployerDto }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const { data, error, reload } = useTalentLoad<TalentManagedDto[]>(`employers/${e.id}/managed`);
  const { data: jobs } = useTalentLoad<TalentEmployerVacancy[]>(`employers/${e.id}/vacancies`);
  const [msg, setMsg] = useState<string | null>(null);
  const [f, setF] = useState({ profession: "", requirement: "", count: "1", city: e.city, min: "", max: "", joiningDate: "", vacancyId: "" });
  const inp = (k: keyof typeof f, label: string, x: React.InputHTMLAttributes<HTMLInputElement> = {}) => <Field label={label}><input value={f[k]} onChange={(ev) => setF({ ...f, [k]: ev.target.value })} {...x} /></Field>;
  return (
    <>
      <p className={s.msg}>{t("assistedIntro")}</p>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons n={1} /> : <div className={s.grid}>{data.map((r) => (
        <article key={r.id} className={s.card}>
          <div className={s.split}><h3>{TALENT_PROFESSIONS.find((p) => p[0] === r.profession)?.[hi ? 2 : 1]} × {r.count}</h3><span className={s.chip}>{word(r.status, hi)}</span></div>
          <p className={s.pre}>{r.requirement}</p>
          <p className={s.meta}>{r.city} · {r.recruiterName ?? t("recruiterSoon")} · {r.filled}/{r.count} {word("CONFIRMED", hi)}</p>
          <p className={s.meta}>{r.feePaise ? `${t("fee")}: ${rupees(r.feePaise)}` : t("noFee")} · {r.replacementDays ? `${r.replacementDays} ${t("days")} (${word(r.replacementCost, hi)})` : t("noReplacement")}</p>
          <ol className={s.timeline}>{r.history.filter((h) => h.to).map((h, i) => <li key={i}>{word(h.to!, hi)} · {dateTime(h.at)}</li>)}</ol>
          {!["FULFILLED", "REPLACEMENT", "CANCELLED"].includes(r.status) && <Ask label={t("cancelRequest")} go={(reason) => talentSend(`employers/${e.id}/managed/${r.id}/cancel`, { reason }).then(reload).catch((x) => setMsg(talentError(x)))} />}
        </article>
      ))}</div>}
      <form className={s.card} onSubmit={(ev) => {
        ev.preventDefault();
        setMsg(null);
        talentSend(`employers/${e.id}/managed`, { profession: f.profession, requirement: f.requirement, count: Number(f.count), city: f.city, salaryMinPaise: toPaise(f.min), salaryMaxPaise: toPaise(f.max), joiningDate: f.joiningDate || null, vacancyId: f.vacancyId || null })
          .then(() => { setF({ ...f, requirement: "", vacancyId: "" }); reload(); }).catch((x) => setMsg(talentError(x)));
      }}>
        <h2 className={s.h2}>{t("askAssisted")}</h2>
        <div className={s.form}>
          <Field label={t("profession")}><select required value={f.profession} onChange={(ev) => setF({ ...f, profession: ev.target.value })}><option value="">…</option>{TALENT_PROFESSIONS.map((p) => <option key={p[0]} value={p[0]}>{p[hi ? 2 : 1]}</option>)}</select></Field>
          {inp("count", t("openings"), { type: "number", min: 1, max: 50, required: true })}{inp("city", t("city"), { required: true })}{inp("joiningDate", t("joining"), { type: "date", min: today() })}
          {inp("min", `${t("guaranteed")} ₹ min`, { type: "number", min: 1, required: true })}{inp("max", "₹ max", { type: "number", min: 1 })}
          <Field label={t("myVacancies")}><select value={f.vacancyId} onChange={(ev) => setF({ ...f, vacancyId: ev.target.value })}><option value="">—</option>{jobs?.filter((j) => j.status === "ACTIVE").map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</select></Field>
          <Field label={t("description")} wide><textarea required minLength={20} maxLength={3000} value={f.requirement} onChange={(ev) => setF({ ...f, requirement: ev.target.value })} /></Field>
        </div>
        <div><button className={`${s.btn} ${s.primary}`} disabled={e.status !== "APPROVED"}>{t("askAssisted")}</button></div>
      </form>
    </>
  );
}

/** Invite a professional found in search. They decide; nothing is shared until they accept. */
export function InviteButton({ e, professionalId }: { e: TalentEmployerDto; professionalId: string }) {
  const { t } = useTalentCopy();
  const { data: jobs } = useTalentLoad<TalentEmployerVacancy[]>(`employers/${e.id}/vacancies`);
  return <InviteForm jobs={(jobs ?? []).filter((j) => j.status === "ACTIVE")} send={(vacancyId) => talentSend(`employers/${e.id}/invitations`, { professionalId, vacancyId })} label={t("invite")} />;
}
export function InviteForm({ jobs, send, label }: { jobs: { id: string; title: string }[]; send: (vacancyId: string) => Promise<unknown>; label: string }) {
  const { t } = useTalentCopy();
  const [v, setV] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!jobs.length) return null;
  return (
    <div className={s.row}>
      <select aria-label={t("myVacancies")} value={v} onChange={(ev) => setV(ev.target.value)} style={{ maxWidth: 220 }}><option value="">{t("myVacancies")}…</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</select>
      <button type="button" className={s.btn} disabled={!v || msg?.ok} onClick={() => send(v).then(() => setMsg({ ok: true, text: t("invited") })).catch((x) => setMsg({ ok: false, text: talentError(x) }))}>{label}</button>
      {msg && <span className={s.meta} role="status">{msg.text}</span>}
    </div>
  );
}
