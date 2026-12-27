"use client";

import { useState } from "react";
import { MKT_EMOTIONS, MKT_FORMATS, MKT_IDEA_STATES, MKT_LANGUAGE_NAMES, MKT_PERSONAS, MKT_PILLARS } from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, btn, btnMain, num, useAction } from "../lead-intel/lead-ui";
import { Field, Pages, Pick, htmlLang, lang, nameIn, send, useMkt, type MktMe } from "./marketing-ui";
import m from "./marketing.module.css";

interface Idea { id: string; title: string; concept: string; hook: string; persona: string; pillar: string; format: string; emotion: string; language: string; city: string | null; origin: string; experimental: boolean; score: number; scoreParts: Record<string, number | string>; state: string; reason: string | null; similarity: number; ready: boolean }
const PARTS: Record<string, string> = { hook: "Hook", audience: "Fits these owners", originality: "New", demand: "Salons ask for it", mix: "Balance of themes", results: "Results so far" };

export function IdeaLab({ me, onVideo }: { me: MktMe; onVideo: (id: string) => void }) {
  const [f, setF] = useState({ state: "", pillar: "", persona: "", language: "", q: "", ready: "" });
  const [page, setPage] = useState(1);
  const set = (k: keyof typeof f) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setPage(1); };
  const query = new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), page: String(page) });
  const list = useMkt<{ total: number; pages: number; rows: Idea[] }>(`ideas?${query}`);
  const act = useAction();
  const [brief, setBrief] = useState("");
  const [count, setCount] = useState(20);
  const decide = (i: Idea, action: string) => act.run(async () => {
    const reason = action === "reject" ? window.prompt("Why not? The agent learns from it.")?.trim() : undefined;
    if (action === "reject" && !reason) return;
    await send(`ideas/${i.id}`, { action, reason });
    await list.load();
    return action === "alternative" ? "Three other ways to tell it are in the list." : undefined;
  });
  return (
    <>
      {me.can.manage && (
        <Card title="New ideas">
          <div className={s.filters}>
            <Field label="How many"><input type="number" min={1} max={40} value={count} onChange={(e) => setCount(Number(e.target.value))} /></Field>
            <Field label="Wish (optional)" hint="Used when a language model is connected"><input value={brief} maxLength={600} onChange={(e) => setBrief(e.target.value)} placeholder="For example: Diwali rush in Indore" /></Field>
            <button type="button" className={btnMain} disabled={act.busy} onClick={() => void act.run(async () => {
              const r = await send<{ made: number; fresh: number; byModel: number }>("ideas/generate", { count, brief: brief.trim() || null, ...(f.persona ? { persona: f.persona } : {}), ...(f.pillar ? { pillar: f.pillar } : {}), ...(f.language ? { language: f.language } : {}) });
              await list.load();
              return `${r.fresh} new ideas${r.made > r.fresh ? `, ${r.made - r.fresh} were too close to earlier ones` : ""}. ${r.byModel ? `${r.byModel} by the language model.` : "Made from the built-in story blocks."}`;
            })}>Find ideas</button>
          </div>
          <p className={ui.hint}>The filters below also apply here: choose a theme, owner or language first to get ideas for exactly that.</p>
        </Card>
      )}
      <Card title={`Ideas${list.data ? ` (${num(list.data.total)})` : ""}`}>
        <div className={s.filters}>
          <Pick label="State" any="All" value={f.state} onChange={set("state")} options={MKT_IDEA_STATES} />
          <Pick label="Theme" any="All" value={f.pillar} onChange={set("pillar")} options={MKT_PILLARS} />
          <Pick label="For whom" any="Everyone" value={f.persona} onChange={set("persona")} options={MKT_PERSONAS} />
          <Pick label="Language" any="All" value={f.language} onChange={set("language")} options={MKT_LANGUAGE_NAMES} />
          <label className={c.check}><input type="checkbox" checked={!!f.ready} onChange={(e) => set("ready")(e.target.checked ? "1" : "")} /> Can be written now</label>
          <label className={c.field}>Find<input value={f.q} maxLength={100} onChange={(e) => set("q")(e.target.value)} /></label>
        </div>
        {act.view}
        <Problem text={list.error} />
        {!list.data ? !list.error && <Loading /> : !list.data.rows.length ? <p className={ui.hint}>No idea fits these filters.</p> : (
          <div className={m.cards}>
            {list.data.rows.map((i) => (
              <article key={i.id} className={m.idea}>
                <div className={ui.rowWrap}>
                  <span className={`${ui.badge} ${ui.badgeBrand}`}>{i.origin === "SEED" && !i.score ? "Not scored yet" : `${i.score} points`}</span>
                  <span className={`${ui.badge} ${i.state === "REJECTED" ? ui.badgeBad : ui.badgeNeutral}`}>{nameIn(MKT_IDEA_STATES, i.state)}</span>
                  {i.experimental && <span className={`${ui.badge} ${ui.badgeInfo}`}>Experiment</span>}
                </div>
                <h3 lang={htmlLang(i.language)}>{i.title}</h3>
                <p>{i.concept}</p>
                <p className={m.hook} lang={htmlLang(i.language)}>&ldquo;{i.hook}&rdquo;</p>
                <span className={s.sub}>{[nameIn(MKT_PILLARS, i.pillar), nameIn(MKT_FORMATS, i.format), nameIn(MKT_PERSONAS, i.persona), nameIn(MKT_EMOTIONS, i.emotion), lang(i.language), i.city].filter(Boolean).join(" · ")}</span>
                {i.reason && <span className={s.sub}>{i.reason}</span>}
                {!!i.score && <details><summary>Why these points</summary><ul className={s.sub}>{Object.entries(i.scoreParts).filter(([, v]) => typeof v === "number").map(([k, v]) => <li key={k}>{PARTS[k] ?? k}: {v}</li>)}</ul></details>}
                <span className={s.sub}>{i.ready ? "Can be written now" : "Needs a language model, or a person who writes it"}</span>
                {me.can.manage && (
                  <div className={ui.rowWrap}>
                    {i.state !== "REJECTED" && <button type="button" className={i.ready ? btnMain : btn} disabled={act.busy} onClick={() => void act.run(async () => onVideo((await send<{ id: string }>(`ideas/${i.id}/write`)).id))}>Write script</button>}
                    {["NEW", "SHORTLISTED"].includes(i.state) && <button type="button" className={btn} disabled={act.busy} onClick={() => void decide(i, "approve")}>Take it</button>}
                    {!["REJECTED", "USED"].includes(i.state) && <button type="button" className={btn} disabled={act.busy} onClick={() => void decide(i, "reject")}>No</button>}
                    <button type="button" className={btn} disabled={act.busy} onClick={() => void decide(i, "alternative")}>Others like it</button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
        <Pages page={page} pages={list.data?.pages ?? 1} onPage={setPage} />
      </Card>
    </>
  );
}
