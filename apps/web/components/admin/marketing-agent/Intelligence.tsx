"use client";

import { type FormEvent } from "react";
import { LEAD_NEEDS, MKT_EVIDENCE, MKT_PERSONAS, type LeadNeed } from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, Table, btn, btnMain, day, useAction, when, words } from "../lead-intel/lead-ui";
import { Field, localTime, nameIn, send, useMkt, type MktMe } from "./marketing-ui";

interface Insight { id: string; topic: string; summary: string; source: string; url: string | null; evidence: string; observedOn: string; city: string | null; personas: string[]; need: LeadNeed | null; strength: number; relevance: number }
interface Learning { id: string; week: string; text: string; change: unknown; status: string; decidedAt: string | null; createdAt: string }

export function Intelligence({ me }: { me: MktMe }) {
  const list = useMkt<Insight[]>("insights");
  const lessons = useMkt<Learning[]>("learnings");
  const act = useAction();
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const v = (k: string) => String(f.get(k) ?? "").trim();
    void act.run(async () => {
      await send("insights", { topic: v("topic"), summary: v("summary"), source: v("source"), url: v("url") || null, observedOn: v("observedOn"), city: v("city") || null, need: v("need") || null, personas: v("persona") ? [v("persona")] : [], strength: Number(v("strength")), relevance: Number(v("relevance")) });
      form.reset();
      await list.load();
      return "Added.";
    });
  };
  return (
    <>
      <Card title="Suggestions from results" action={me.can.manage ? <button type="button" className={btn} disabled={act.busy} onClick={() => void act.run(async () => { const r = await send<{ made: number }>("learnings/run"); await lessons.load(); return r.made ? `${r.made} new suggestions.` : "Nothing new. There is not enough evidence yet, and the agent does not guess."; })}>Look again</button> : undefined}>
        {act.view}
        <Problem text={lessons.error} />
        {!lessons.data ? !lessons.error && <Loading /> : <Table empty="None yet. The agent looks once a week and speaks only when the numbers are large enough." head={["Week", "Suggestion", "State", ""]} rows={lessons.data.map((l) => [l.week, l.text, l.status === "OPEN" ? "Open" : `${words(l.status)} ${when(l.decidedAt)}`, l.status === "OPEN" && me.can.configure ? <span key="b" className={ui.rowWrap}><button type="button" className={btnMain} disabled={act.busy} onClick={() => void act.run(async () => { await send(`learnings/${l.id}`, { accept: true }); await lessons.load(); return l.change ? "Accepted. The settings are changed." : "Accepted."; })}>Accept</button><button type="button" className={btn} disabled={act.busy} onClick={() => void act.run(async () => { await send(`learnings/${l.id}`, { accept: false }); await lessons.load(); })}>No</button></span> : ""])} />}
        <p className={ui.hint}>Suggestions can change the mix of themes and the times. They can never change facts, offers, the brand or safety.</p>
      </Card>
      <Card title="What salon owners talk about" action={me.can.manage ? <button type="button" className={btn} disabled={act.busy} onClick={() => void act.run(async () => { const r = await send<{ added: number; failed: string[] }>("research"); await list.load(); return `${r.added} new observations.${r.failed.length ? ` Not read: ${r.failed.join("; ")}` : ""}`; })}>Read sources now</button> : undefined}>
        <Problem text={list.error} />
        {!list.data ? !list.error && <Loading /> : <Table empty="Nothing yet." head={["Topic", "Kind of evidence", "Source", "Seen", "Strength", "Relevance"]} rows={list.data.map((i) => [
          <span key="t"><strong>{i.topic}</strong><span className={s.sub}>{i.summary}</span><span className={s.sub}>{[i.city, i.need && LEAD_NEEDS[i.need]?.problem, i.personas.map((p) => nameIn(MKT_PERSONAS, p)).join(", ")].filter(Boolean).join(" · ")}</span></span>,
          <span key="e" className={`${ui.badge} ${i.evidence === "EVERGREEN" ? ui.badgeNeutral : i.evidence === "REPORTED" ? ui.badgeWarn : ui.badgeOk}`}>{nameIn(MKT_EVIDENCE, i.evidence)}</span>, i.url ? <a key="s" href={i.url} target="_blank" rel="noreferrer">{i.source}</a> : i.source, day(i.observedOn), `${i.strength} of 5`, `${i.relevance} of 5`,
        ])} />}
        {me.can.manage && (
          <details>
            <summary>Add something you heard or read</summary>
            <form onSubmit={add}>
              <div className={c.form}>
                <Field label="Topic"><input name="topic" required maxLength={160} /></Field>
                <Field label="What exactly" hint="No names or numbers of real people"><textarea name="summary" required maxLength={1000} rows={3} /></Field>
                <Field label="Source"><input name="source" required maxLength={200} placeholder="Sales visit in Indore" /></Field>
                <Field label="Link (optional)"><input name="url" type="url" placeholder="https://" /></Field>
                <Field label="Date"><input name="observedOn" type="date" required defaultValue={localTime(new Date()).slice(0, 10)} /></Field>
                <Field label="City (optional)"><input name="city" maxLength={80} /></Field>
                <Field label="Need"><select name="need"><option value="">None</option>{Object.entries(LEAD_NEEDS).map(([k, v]) => <option key={k} value={k}>{v.problem}</option>)}</select></Field>
                <Field label="Which owners"><select name="persona"><option value="">All</option>{Object.entries(MKT_PERSONAS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
                <Field label="Strength 1 to 5"><input name="strength" type="number" min={1} max={5} defaultValue={3} /></Field>
                <Field label="Relevance 1 to 5"><input name="relevance" type="number" min={1} max={5} defaultValue={3} /></Field>
              </div>
              <button className={btn} disabled={act.busy}>Add</button>
            </form>
          </details>
        )}
      </Card>
    </>
  );
}
