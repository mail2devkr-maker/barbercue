"use client";

import { useState } from "react";
import type { TalentMyHiring } from "@barbercue/shared";
import { ApiError } from "../../lib/api";
import { talentError, talentSend, useTalentCopy, useTalentLoad, word } from "../../lib/talent";
import { Ask, dateTime, OfferFacts, PlacementFacts, StartForm } from "./EmployerHiring";
import { Check, Empty, ErrorNote, JobCard, Skeletons } from "./TalentUi";
import s from "./talent.module.css";

/** The candidate's own hiring desk. Every confirmation here can be made by the candidate alone. */
export function MyHiring() {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const { data, error, reload, setData } = useTalentLoad<TalentMyHiring>("me/hiring");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState(false);
  const [own, setOwn] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Skeletons n={2} />;
  const act = async (path: string, body?: unknown) => {
    setBusy(true);
    setMsg(null);
    try {
      setData(await talentSend<TalentMyHiring>(`me/hiring/${path}`, body));
    } catch (e) {
      setMsg(talentError(e));
    } finally {
      setBusy(false);
    }
  };
  const invitation = async (id: string, accept: boolean, confirmCurrentEmployer = false) => {
    setMsg(null);
    try {
      await talentSend(`me/hiring/invitations/${id}/reply`, { accept, sharePhone: phone, confirmCurrentEmployer });
      setOwn(null);
      reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === "TALENT_CURRENT_EMPLOYER") setOwn(id);
      else setMsg(talentError(e));
    }
  };
  const offers = data.offers.filter((o) => o.status === "SENT");
  const past = data.offers.filter((o) => o.status !== "SENT");
  const empty = !data.invitations.length && !data.interviews.length && !data.offers.length && !data.placements.length && !data.assessments.length;
  return (
    <>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      {empty && <Empty>{t("nothingYet")}</Empty>}
      {data.invitations.length > 0 && <section><h2 className={s.h2}>{t("invitations")}</h2><div className={s.grid}>{data.invitations.map((i) => (
        <div key={i.id}><JobCard job={i.vacancy} />{i.message && <p className={s.msg}>{i.message}</p>}
          <Check label={t("sharePhone")} checked={phone} onChange={setPhone} />
          {own === i.id && <p className={`${s.msg} ${s.bad}`} role="alert">{t("yourEmployer")}</p>}
          <div className={s.row}><button type="button" className={`${s.btn} ${s.primary}`} onClick={() => void invitation(i.id, true, own === i.id)}>{own === i.id ? t("confirmApply") : t("apply")}</button><button type="button" className={s.btn} onClick={() => void invitation(i.id, false)}>{t("decline")}</button></div></div>
      ))}</div></section>}
      {offers.length > 0 && <section><h2 className={s.h2}>{t("offers")}</h2><div className={s.grid}>{offers.map((o) => (
        <article key={o.id} className={s.card}><h3>{o.title}</h3><p className={s.meta}>{o.employerName}</p><OfferFacts o={o} />
          <p className={s.meta}>{t("offerAdvice")}</p>
          <div className={s.row}><button type="button" className={`${s.btn} ${s.primary}`} disabled={busy} onClick={() => { if (window.confirm(`${t("acceptOffer")}: ${o.employerName}?`)) void act(`offers/${o.id}/reply`, { accept: true }); }}>{t("acceptOffer")}</button><Ask label={t("decline")} busy={busy} go={(reason) => act(`offers/${o.id}/reply`, { accept: false, reason })} /></div></article>
      ))}</div></section>}
      {data.placements.length > 0 && <section><h2 className={s.h2}>{t("joining")}</h2><div className={s.grid}>{data.placements.map((p) => (
        <article key={p.id} className={s.card}><p className={s.meta}>{p.employerName}</p><PlacementFacts p={p} />
          {["AWAITING_JOINING", "JOINED"].includes(p.status) && <StartForm busy={busy} save={(startDate) => act(`placements/${p.id}/start`, { startDate })} />}
          {p.status === "AWAITING_JOINING" && <Ask label={t("cancelJoining")} busy={busy} go={(reason) => act(`placements/${p.id}/cancel`, { reason })} />}</article>
      ))}</div></section>}
      {data.interviews.length > 0 && <section><h2 className={s.h2}>{t("interviews")}</h2><div className={s.grid}>{data.interviews.map((i) => {
        const started = new Date(i.startsAt).getTime() <= now;
        const reply = (r: string) => act(`interviews/${i.id}/reply`, { reply: r });
        return (
          <article key={i.id} className={s.card}>
            <div className={s.split}><h3>{i.title}</h3><span className={s.chip}>{word(i.status, hi)}</span></div>
            <p className={s.meta}>{i.employerName}</p><b>{dateTime(i.startsAt)} · {i.durationMinutes} min</b><p className={s.meta}>{word(i.mode, hi)} · {i.location}</p>
            {i.message && <p className={s.pre}>{i.message}</p>}{i.reason && <p className={s.msg}>{i.reason}</p>}
            {i.status === "SCHEDULED" && !started && <><span className={s.chip}>{word(i.reply === "PENDING" ? "SENT" : i.reply, hi)}</span><div className={s.row}><button type="button" className={`${s.btn} ${s.primary}`} disabled={busy || i.reply === "CONFIRMED"} onClick={() => void reply("CONFIRMED")}>{t("confirm")}</button><button type="button" className={s.btn} disabled={busy} onClick={() => void reply("RESCHEDULE_REQUESTED")}>{t("askOtherTime")}</button><button type="button" className={`${s.btn} ${s.danger}`} disabled={busy} onClick={() => { if (window.confirm(`${t("decline")}?`)) void reply("DECLINED"); }}>{t("decline")}</button></div></>}
            {started && ["SCHEDULED", "COMPLETED"].includes(i.status) && (i.attendedConfirmedAt ? <span className={`${s.chip} ${s.ok}`}>{t("iAttended")}</span> : <button type="button" className={s.btn} disabled={busy} onClick={() => void act(`interviews/${i.id}/attended`)}>{t("iAttended")}</button>)}
            {i.status === "NO_SHOW" && <Ask label={t("contest")} busy={busy} go={(reason) => act(`interviews/${i.id}/contest`, { reason })} />}
          </article>
        );
      })}</div></section>}
      {data.assessments.length > 0 && <section><h2 className={s.h2}>{t("assessments")}</h2><div className={s.grid}>{data.assessments.map((a) => <article key={a.id} className={s.card}><h3>{a.title}</h3><p className={s.meta}>{a.jobTitle} · {word(a.status, hi)}{a.scheduledAt ? ` · ${dateTime(a.scheduledAt)}` : ""}</p>{a.instructions && <p className={s.pre}>{a.instructions}</p>}</article>)}</div></section>}
      {past.length > 0 && <details><summary className={s.btn}>{t("ended")} ({past.length})</summary><div className={s.grid} style={{ marginTop: 12 }}>{past.map((o) => <article key={o.id} className={s.card}><h3>{o.title} · {o.employerName}</h3><OfferFacts o={o} /></article>)}</div></details>}
    </>
  );
}
