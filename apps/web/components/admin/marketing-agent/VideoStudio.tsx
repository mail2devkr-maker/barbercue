"use client";

import { useEffect, useState } from "react";
import { MKT_CONTENT_STATES, MKT_CTAS, MKT_EMOTIONS, MKT_FORMATS, MKT_FRAMEWORKS, MKT_GATES, MKT_LANGUAGE_NAMES, MKT_PERSONAS, MKT_PILLARS, MKT_PLATFORMS, MKT_PLATFORM_KEYS, MKT_RATIOS, MKT_RUBRIC, MKT_TIERS, type MktCta, type MktFactor, type MktGate, type MktLanguage, type MktReview, type MktScene, type MktScript } from "@barbercue/shared";
import { apiFetchBlob } from "../../../lib/api";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, Table, btn, btnBad, btnMain, num, useAction, usd, when, words } from "../lead-intel/lead-ui";
import { ContentState, Field, MKT_API, Many, Pages, Pick, PostState, fileUrl, fromLocal, htmlLang, lang, localTime, nameIn, send, useMkt, type MktMe } from "./marketing-ui";
import m from "./marketing.module.css";

interface Row { id: string; title: string; hook: string; kind: string; language: string; city: string | null; state: string; stateReason: string | null; progress: number; cover: string | null; seconds: number | null; score: number | null; version: number }
export function VideoStudio({ me, id, onOpen }: { me: MktMe; id: string | null; onOpen: (id: string | null) => void }) {
  return id ? <Film me={me} id={id} onOpen={onOpen} /> : <List onOpen={onOpen} />;
}
function List({ onOpen }: { onOpen: (id: string) => void }) {
  const [state, setState] = useState("");
  const [language, setLanguage] = useState("");
  const [page, setPage] = useState(1);
  const list = useMkt<{ total: number; pages: number; rows: Row[] }>(`contents?${new URLSearchParams({ ...(state ? { state } : {}), ...(language ? { language } : {}), page: String(page) })}`);
  return (
    <Card title={`Videos and pictures${list.data ? ` (${num(list.data.total)})` : ""}`}>
      <div className={s.filters}>
        <Pick label="State" any="All" value={state} onChange={(v) => { setState(v); setPage(1); }} options={MKT_CONTENT_STATES} />
        <Pick label="Language" any="All" value={language} onChange={(v) => { setLanguage(v); setPage(1); }} options={MKT_LANGUAGE_NAMES} />
      </div>
      <Problem text={list.error} />
      {!list.data ? !list.error && <Loading /> : !list.data.rows.length ? <p className={ui.hint}>Nothing here yet. Open the idea lab and write a script.</p> : (
        <div className={m.films}>
          {list.data.rows.map((r) => (
            <button key={r.id} type="button" className={m.film} onClick={() => onOpen(r.id)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- signed, expiring link */}
              {r.cover ? <img className={m.cover} src={fileUrl(r.cover)} alt="" loading="lazy" /> : <span className={m.cover}>{r.state === "PRODUCING" ? `${r.progress}%` : "Script only"}</span>}
              <strong lang={htmlLang(r.language)}>{r.title}</strong>
              <span><ContentState s={r.state} /></span>
              <span className={s.sub}>{[r.kind === "GRAPHIC" ? "Picture" : r.seconds ? `${Math.round(r.seconds)} s` : null, lang(r.language), r.city, r.score === null ? null : `${r.score} points`].filter(Boolean).join(" · ")}</span>
            </button>
          ))}
        </div>
      )}
      <Pages page={page} pages={list.data?.pages ?? 1} onPage={setPage} />
    </Card>
  );
}

interface Detail {
  id: string; title: string; kind: string; code: string; state: string; stateReason: string | null; progress: number; version: number; approvedVersion: number | null; approvedAt: string | null; tier: string; origin: string; fixes: number; costUsd: number; script: MktScript; problems: string[];
  versions: Array<{ version: number; note: string; createdAt: string }>;
  renders: Array<{ id: string; version: number; ratio: string; seconds: number; bytes: number; video: string | null; cover: string; download: string; subtitles: boolean }>;
  reviews: Array<MktReview & { id: string; version: number; passed: boolean; createdAt: string }>;
  posts: Array<{ id: string; platform: string; at: string; status: string; url: string | null; error: string | null }>;
  job: { status: string; progress: number; lastError: string | null } | null;
  variants: Array<{ id: string; title: string; language: string; city: string | null; state: string }>;
}
function Film({ me, id, onOpen }: { me: MktMe; id: string; onOpen: (id: string | null) => void }) {
  const { data: d, error, load } = useMkt<Detail>(`contents/${id}`);
  const act = useAction();
  const [draft, setDraft] = useState<MktScript | null>(null);
  const [ratio, setRatio] = useState<string | null>(null);
  const producing = d?.state === "PRODUCING";
  useEffect(() => {
    if (!producing) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [producing, load]);
  if (!d) return error ? <><Problem text={error} /><button type="button" className={btn} onClick={() => onOpen(null)}>Back to all videos</button></> : <Loading />;
  const script = draft ?? d.script;
  const mine = d.renders.filter((r) => r.version === d.version);
  const film = mine.find((r) => r.ratio === ratio) ?? mine[0];
  const review = d.reviews.find((r) => r.version === d.version);
  const can = me.can.manage && !producing && !["ARCHIVED"].includes(d.state);
  const run = (path: string, body: unknown, done?: string) => act.run(async () => { await send(`contents/${id}/${path}`, body); await load(); return done; });
  const low = !!review && !review.passed && Object.values(review.gates).every((g) => g.ok);
  return (
    <>
      <Card title={d.title} action={<button type="button" className={btn} onClick={() => onOpen(null)}>All videos</button>}>
        <div className={ui.rowWrap}><ContentState s={d.state} /><span className={ui.hint}>Version {d.version} · {lang(script.language)}{script.city ? ` · ${script.city}` : ""} · link code {d.code} · provider cost {usd(d.costUsd)}</span></div>
        {d.stateReason && <p className={s.warn}>{d.stateReason}</p>}
        {d.problems.length > 0 && <div className={s.warn} role="alert"><strong>Has to be corrected before a video can be made:</strong><ul>{d.problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
        {act.view}
        <div className={ui.rowWrap} style={{ marginTop: 10 }}>
          {can && ["READY", "NEEDS_WORK"].includes(d.state) && film && (
            <>
              <button type="button" className={btnMain} disabled={act.busy || (!review?.passed && !(low && me.can.configure))} onClick={() => {
                const note = low ? window.prompt("The score is low. Why is it good enough?")?.trim() : undefined;
                if (low && !note) return;
                void run("decision", { approve: true, note }, "Approved. You can put it in the calendar now.");
              }}>Approve this version</button>
              <button type="button" className={btnBad} disabled={act.busy} onClick={() => { const note = window.prompt("What is wrong?")?.trim(); if (note) void run("decision", { approve: false, note }, "Rejected."); }}>Reject</button>
            </>
          )}
          {producing && me.can.manage && <button type="button" className={btnBad} disabled={act.busy} onClick={() => void run("cancel", {}, "Cancelled.")}>Cancel production</button>}
          {can && <button type="button" className={btn} disabled={act.busy} onClick={() => window.confirm("Put this in the archive? Planned posts are cancelled.") && void run("archive", {}, "Archived.")}>Archive</button>}
        </div>
        {producing && <div style={{ marginTop: 12 }}><p className={ui.hint}>In production: {d.progress}%{d.job?.lastError ? `. ${d.job.lastError}` : ""}</p><div className={m.meter} role="progressbar" aria-valuenow={d.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Video production"><span style={{ width: `${d.progress}%` }} /></div></div>}
      </Card>
      <div className={m.editor}>
        <div className={m.player}>
          {film ? (
            <>
              {/* Captions are part of the picture; the same words are offered as a file. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {film.video ? <video key={film.id} controls playsInline preload="metadata" poster={fileUrl(film.cover)} src={fileUrl(film.video)} /> : <img src={fileUrl(film.cover)} alt={script.cover} />}
              {mine.length > 1 && <div className={ui.rowWrap}>{mine.map((r) => <button key={r.id} type="button" className={r === film ? btnMain : btn} onClick={() => setRatio(r.ratio)}>{r.ratio}</button>)}</div>}
              <div className={ui.rowWrap}>
                <a className={btn} href={fileUrl(film.download)} download>Download</a>
                {film.video && <button type="button" className={btn} disabled={act.busy} onClick={() => void act.run(async () => {
                  const { blob } = await apiFetchBlob(`${MKT_API}/contents/${id}/subtitles`);
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(blob);
                  a.download = `fastque-${d.code}.srt`;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                })}>Subtitles</button>}
              </div>
              <p className={ui.hint}>{film.video ? `${film.seconds.toFixed(1)} seconds, ` : ""}{(film.bytes / 1e6).toFixed(1)} MB</p>
            </>
          ) : <span className={m.cover}>No video of this version yet</span>}
        </div>
        <div className={ui.grid}>
          {can && !draft && <Produce id={id} d={d} busy={act.busy} onStart={(b) => void run("produce", b, "Production started. You can leave this page.")} />}
          {review && <Review r={review} />}
          {d.state === "APPROVED" && me.can.manage && <Schedule d={d} onDone={() => void load()} />}
          <ScriptCard script={script} draft={!!draft} can={can} busy={act.busy} onEdit={setDraft} onStart={() => setDraft(structuredClone(d.script))} onCancel={() => setDraft(null)} onSave={() => void act.run(async () => {
            const note = window.prompt("What did you change?")?.trim();
            if (!note) return;
            await send(`contents/${id}`, { script: draft, note }, "PUT");
            setDraft(null);
            await load();
            return "Saved as a new version. Make the video again and approve it.";
          })} onScene={d.state !== "SCRIPT" && can ? (scene) => void run("produce", { ratios: mine.length ? mine.map((r) => r.ratio) : ["9:16"], scene }, "This scene is made again; the rest is reused.") : undefined} />
          <Variants d={d} me={me} onOpen={onOpen} />
          <Card title="Posts and versions">
            <Table empty="Not in the calendar yet." head={["Where", "When", "State", "Note"]} rows={d.posts.map((p) => [MKT_PLATFORMS[p.platform as keyof typeof MKT_PLATFORMS].label, when(p.at), <PostState key="s" s={p.status} />, p.url ? <a key="u" href={p.url} target="_blank" rel="noreferrer">Open</a> : (p.error ?? "—")])} />
            <Table empty="" head={["Version", "Change", "When"]} rows={d.versions.map((v) => [v.version, v.note, when(v.createdAt)])} />
          </Card>
        </div>
      </div>
    </>
  );
}

function Produce({ id, d, busy, onStart }: { id: string; d: Detail; busy: boolean; onStart: (b: unknown) => void }) {
  const [tier, setTier] = useState(d.tier || "ECONOMY");
  const [ratios, setRatios] = useState<string[]>(d.kind === "GRAPHIC" ? ["4:5"] : ["9:16"]);
  const est = useMkt<{ usd: number; inr: number | null; images: number; clips: number; note: string }>(`contents/${id}/estimate?tier=${tier}`);
  return (
    <Card title={d.renders.length ? "Make it again" : "Make the video"}>
      <Pick label="Way of making it" value={tier} onChange={setTier} options={MKT_TIERS} />
      <div style={{ margin: "10px 0" }}><Many label="Shapes" value={ratios} onChange={setRatios} options={{ "9:16": "9:16 Reels, Shorts", "1:1": "1:1 Feed", "4:5": "4:5 Feed", "16:9": "16:9 Website" } satisfies Record<keyof typeof MKT_RATIOS, string>} /></div>
      <p className={ui.hint}>{est.data ? `Provider cost: ${usd(est.data.usd)}${est.data.inr ? ` (about ₹${est.data.inr})` : ""}. ${est.data.note}.` : (est.error ?? "Working out the cost…")}</p>
      <button type="button" className={btnMain} disabled={busy || !ratios.length || d.problems.length > 0} onClick={() => onStart({ tier, ratios })}>Start production</button>
    </Card>
  );
}
function Review({ r }: { r: Detail["reviews"][number] }) {
  return (
    <Card title={`Review: ${r.score} of 100 points${r.passed ? "" : ", not passed"}`}>
      <p className={ui.hint}>{r.method === "RULES" ? "Measured in the finished file: picture, sound, speech, subtitles, code and claims. Taste needs you: watch it once with sound." : "Measured in the finished file, and looked at by a language model. The lower points count."}</p>
      {(Object.entries(r.gates) as Array<[MktGate, { ok: boolean; note: string }]>).map(([k, g]) => <div key={k} className={m.gate}><span className={`${ui.badge} ${g.ok ? ui.badgeOk : ui.badgeBad}`}>{g.ok ? "OK" : "Not OK"}</span><span>{MKT_GATES[k]}</span><small>{g.note}</small></div>)}
      <details style={{ marginTop: 10 }}><summary>Points</summary><Table empty="" head={["Part", "Points", "Why"]} rows={(Object.entries(r.factors) as Array<[MktFactor, { points: number; note: string }]>).map(([k, f]) => [MKT_RUBRIC[k].label, `${f.points} / ${MKT_RUBRIC[k].max}`, f.note])} /></details>
      {r.problems.length > 0 && <ul className={s.list} style={{ marginTop: 10 }}>{r.problems.map((p, i) => <li key={i} className={s.item}>{p.scene ? `Scene ${p.scene.slice(1)}: ` : ""}{p.text}</li>)}</ul>}
    </Card>
  );
}
function Schedule({ d, onDone }: { d: Detail; onDone: () => void }) {
  const [platforms, setPlatforms] = useState<string[]>(["INSTAGRAM", "FACEBOOK", "YOUTUBE"]);
  const [at, setAt] = useState(() => localTime(new Date(Date.now() + 3_600_000)));
  const list = useMkt<Array<{ key: string; label: string; on: boolean; problem: string | null }>>("platforms");
  const act = useAction();
  return (
    <Card title="Put it in the calendar">
      <Many label="Where" value={platforms} onChange={setPlatforms} options={Object.fromEntries(MKT_PLATFORM_KEYS.filter((k) => k !== "WHATSAPP").map((k) => [k, MKT_PLATFORMS[k].label]))} />
      {list.data?.filter((p) => platforms.includes(p.key) && (p.problem || !p.on)).map((p) => <p key={p.key} className={ui.hint}>{p.label}: {p.on ? `${p.problem}. The post will wait for you to publish it by hand.` : "switched off in the settings."}</p>)}
      <div className={s.filters} style={{ marginTop: 10 }}>
        <Field label="When (India)"><input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></Field>
        <button type="button" className={btnMain} disabled={act.busy || !platforms.length || !at} onClick={() => void act.run(async () => { await send("posts", { contentId: d.id, platforms, at: fromLocal(at) }); onDone(); return "Planned."; })}>Plan it</button>
      </div>
      {act.view}
    </Card>
  );
}
function Variants({ d, me, onOpen }: { d: Detail; me: MktMe; onOpen: (id: string) => void }) {
  const [language, setLanguage] = useState("");
  const [city, setCity] = useState("");
  const act = useAction();
  return (
    <Card title="Other languages and cities">
      <Table empty="None yet." head={["Title", "Language", "City", "State"]} rows={d.variants.map((v) => [<button key="o" type="button" className={s.nameBtn} onClick={() => onOpen(v.id)}>{v.title}</button>, lang(v.language), v.city ?? "—", <ContentState key="s" s={v.state} />])} />
      {me.can.manage && (
        <div className={s.filters}>
          <Pick label="Language" any="Same" value={language} onChange={setLanguage} options={MKT_LANGUAGE_NAMES} />
          <Field label="City"><input value={city} maxLength={80} onChange={(e) => setCity(e.target.value)} placeholder="Indore" /></Field>
          <button type="button" className={btn} disabled={act.busy || (!language && !city.trim())} onClick={() => void act.run(async () => onOpen((await send<{ id: string }>(`contents/${d.id}/variant`, { ...(language ? { language } : {}), ...(city.trim() ? { city: city.trim() } : {}) })).id))}>Make a version</button>
        </div>
      )}
      {act.view}
      <p className={ui.hint}>Each version has its own link, review and approval.</p>
    </Card>
  );
}

// ---------- Script and storyboard ----------

function ScriptCard({ script: x, draft, can, busy, onEdit, onStart, onSave, onCancel, onScene }: { script: MktScript; draft: boolean; can: boolean; busy: boolean; onEdit: (s: MktScript) => void; onStart: () => void; onSave: () => void; onCancel: () => void; onScene?: (id: string) => void }) {
  const [raw, setRaw] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const set = (f: (s: MktScript) => void) => { const n = structuredClone(x); f(n); onEdit(n); };
  const l = htmlLang(x.language);
  return (
    <Card title="Script and storyboard" action={can ? (draft ? <span className={ui.rowWrap}><button type="button" className={btnMain} disabled={busy || bad} onClick={onSave}>Save as new version</button><button type="button" className={btn} onClick={() => { setRaw(null); setBad(false); onCancel(); }}>Discard</button></span> : <button type="button" className={btn} onClick={onStart}>Edit</button>) : undefined}>
      <dl className={s.facts}>
        {([["For whom", nameIn(MKT_PERSONAS, x.persona)], ["Theme", nameIn(MKT_PILLARS, x.pillar)], ["Told as", nameIn(MKT_FORMATS, x.format)], ["Method", nameIn(MKT_FRAMEWORKS, x.framework)], ["Feeling", nameIn(MKT_EMOTIONS, x.emotion)], ["Aim", x.objective], ["Story", x.fictional ? "Made up, and says so on screen" : "Facts"]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <div className={ui.grid} style={{ marginTop: 14 }}>
        {draft ? (
          <div className={c.form}>
            <Field label="Title"><input lang={l} value={x.title} maxLength={120} onChange={(e) => set((n) => void (n.title = e.target.value))} /></Field>
            <Field label="Hook (first seconds)"><input lang={l} value={x.hook} maxLength={160} onChange={(e) => set((n) => void (n.hook = e.target.value))} /></Field>
            <Field label="Words on the cover"><input lang={l} value={x.cover} maxLength={60} onChange={(e) => set((n) => void (n.cover = e.target.value))} /></Field>
            <Pick label="Call to action" value={x.cta.kind} onChange={(v) => set((n) => void (n.cta = { kind: v as MktCta, text: MKT_CTAS[v as MktCta].say[n.language as MktLanguage] }))} options={MKT_CTAS} />
          </div>
        ) : <p className={m.hook} lang={l}>&ldquo;{x.hook}&rdquo;</p>}
        {x.scenes.map((k, i) => <Scene key={k.id} k={k} lang={l} draft={draft} busy={busy} onChange={(f) => set((n) => f(n.scenes[i]))} onScene={onScene} />)}
        <p className={ui.hint} lang={l}>End card: {x.cta.text}</p>
        {!draft && Object.entries(x.captions).slice(0, 1).map(([p, t]) => <div key={p} className={s.item} lang={l} style={{ whiteSpace: "pre-wrap" }}>{t}{"\n\n"}{x.hashtags.join(" ")}</div>)}
        {!draft && x.facts.length > 0 && <Table empty="" head={["What it says about FastQue", "Approved fact"]} rows={x.facts.map((f) => [f.claim, f.source])} />}
        {draft && (
          <details>
            <summary>Everything as text (for scenes, camera and pictures)</summary>
            <textarea aria-label="Script as JSON" className={c.input} rows={18} spellCheck={false} style={{ width: "100%", fontFamily: "monospace" }} value={raw ?? JSON.stringify(x, null, 2)} aria-invalid={bad} onChange={(e) => {
              setRaw(e.target.value);
              try {
                onEdit(JSON.parse(e.target.value) as MktScript);
                setBad(false);
              } catch {
                setBad(true);
              }
            }} onBlur={() => !bad && setRaw(null)} />
            {bad && <span className={c.error} role="alert">Not complete yet, so it cannot be saved.</span>}
          </details>
        )}
      </div>
    </Card>
  );
}
function Scene({ k, lang: l, draft, busy, onChange, onScene }: { k: MktScene; lang: string; draft: boolean; busy: boolean; onChange: (f: (s: MktScene) => void) => void; onScene?: (id: string) => void }) {
  return (
    <section className={m.scene} aria-label={`Scene ${k.id.slice(1)}`}>
      <div className={ui.rowWrap} style={{ justifyContent: "space-between" }}>
        <h3>Scene {k.id.slice(1)}</h3>
        {onScene && !draft && k.asset?.startsWith("ai-") && <button type="button" className={btn} disabled={busy} onClick={() => onScene(k.id)}>Make only this again</button>}
      </div>
      <span className={s.sub}>{[words(k.kind), k.kind === "ACT" ? words(k.set) : k.asset, words(k.time), words(k.shot), words(k.move), k.cast.map((a) => `${a.who} (${words(a.action).toLowerCase()}, ${words(a.mood).toLowerCase()})`).join(", "), k.sound !== "NONE" ? `sound: ${words(k.sound).toLowerCase()}` : null].filter(Boolean).join(" · ")}</span>
      {k.direction && <p className={ui.hint}>{k.direction}</p>}
      {draft ? <Field label="Big words on the picture"><input lang={l} value={k.words ?? ""} maxLength={120} onChange={(e) => onChange((n) => { if (e.target.value) n.words = e.target.value; else delete n.words; })} /></Field> : k.words && <p lang={l}><strong>{k.words}</strong></p>}
      {k.points.length > 0 && !draft && <ul lang={l}>{k.points.map((p) => <li key={p}>{p}</li>)}</ul>}
      {draft && k.points.map((p, i) => <Field key={i} label={`Point ${i + 1}`}><input lang={l} value={p} maxLength={80} onChange={(e) => onChange((n) => void (n.points[i] = e.target.value))} /></Field>)}
      {k.lines.map((x, i) => (
        <div key={i} className={m.line}>
          <b>{x.who === "NARRATOR" ? "Narrator" : x.who}</b>
          {draft ? <span style={{ display: "grid", gap: 6 }}><textarea aria-label={`Line ${i + 1}`} lang={l} rows={2} maxLength={260} value={x.text} onChange={(e) => onChange((n) => void (n.lines[i].text = e.target.value))} />{(x.say !== undefined || l === "hi-Latn") && <textarea aria-label={`Line ${i + 1} as spoken`} lang="hi" rows={2} maxLength={400} placeholder="Spoken form in Devanagari" value={x.say ?? ""} onChange={(e) => onChange((n) => { if (e.target.value) n.lines[i].say = e.target.value; else delete n.lines[i].say; })} />}</span> : <span lang={l}>{x.text}</span>}
        </div>
      ))}
    </section>
  );
}
