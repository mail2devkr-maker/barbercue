"use client";

import { useState } from "react";
import { LEAD_NEEDS, SALES_LANGUAGES, SALES_SEGMENTS, type LeadNeed, type SalesLanguage, type SalesPlaybook, type SalesPlaybookStatus, type SalesSay, type SalesSegment } from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, Table, btn, btnBad, btnMain, day, useAction, words } from "../lead-intel/lead-ui";
import { LANGUAGE, send, useSales, type SalesMe } from "./sales-ui";

interface Evaluation { conversations: number; scenarios: number; passed: number; falseReady: number; badClaims: number; missedStop: number; passedGate: boolean; failures: Array<{ scenario: string; language: string; problems: string[] }> }
interface Version { id: string; version: number; status: SalesPlaybookStatus; note: string; evaluation: Evaluation | null; approvedAt: string | null; publishedAt: string | null; createdAt: string }
interface Full extends Version { content: SalesPlaybook; problems: string[] }
const STATUS: Record<SalesPlaybookStatus, string> = { DRAFT: "Draft", APPROVED: "Approved", PUBLISHED: "In use", ARCHIVED: "Older" };

export function SalesPlaybooks({ me }: { me: SalesMe }) {
  const all = useSales<Version[]>("playbooks");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <Card title="Versions">
        <p className={ui.hint}>The playbook holds everything the agent may say. A change starts as a draft, has to pass the practice test and needs an admin&apos;s approval. The agent never changes it by itself.</p>
        <Problem text={all.error} />
        {!all.data ? !all.error && <Loading /> : <Table empty="No version yet." head={["Version", "Note", "State", "Practice test", "Made", ""]} rows={all.data.map((v) => [v.version, v.note, STATUS[v.status], v.evaluation ? `${v.evaluation.passed} of ${v.evaluation.conversations} passed` : "Not tested", day(v.createdAt), <button key="o" type="button" className={btn} onClick={() => setOpen(open === v.id ? null : v.id)}>{open === v.id ? "Close" : "Open"}</button>])} />}
      </Card>
      {open && <One key={open} id={open} me={me} onChange={(id) => { void all.load(); if (id) setOpen(id); }} />}
    </>
  );
}

function One({ id, me, onChange }: { id: string; me: SalesMe; onChange: (id?: string) => void }) {
  const { data: v, error, load } = useSales<Full>(`playbooks/${id}`);
  const act = useAction();
  if (!v) return error ? <Problem text={error} /> : <Loading />;
  const run = (path: string, done: string) => act.run(async () => { await send(`playbooks/${id}/${path}`); await load(); onChange(); return done; });
  const e = v.evaluation;
  return (
    <>
      <Card title={`Version ${v.version}: ${STATUS[v.status]}`} action={<span className={ui.rowWrap}>
        {me.can.manage && v.status === "DRAFT" && <button type="button" className={btn} disabled={act.busy} onClick={() => void run("test", "The practice test is done.")}>Run the practice test</button>}
        {me.can.configure && v.status === "DRAFT" && <button type="button" className={btnMain} disabled={act.busy || !e?.passedGate} onClick={() => void run("approve", "Approved. It is used only after you release it.")}>Approve</button>}
        {me.can.configure && (v.status === "APPROVED" || v.status === "ARCHIVED") && <button type="button" className={btnMain} disabled={act.busy || !v.approvedAt} onClick={() => window.confirm(`Use version ${v.version} from now on?`) && void run("publish", "In use from now on.")}>{v.status === "ARCHIVED" ? "Go back to this version" : "Release"}</button>}
        {me.can.manage && <button type="button" className={btn} disabled={act.busy} onClick={() => { const note = window.prompt("What will the new draft change?")?.trim(); if (note) void act.run(async () => { const r = await send<{ id: string }>("playbooks", { fromId: id, note }); onChange(r.id); }); }}>New draft from this</button>}
      </span>}>
        {act.view}
        {v.problems.map((p) => <p key={p} className={s.warn}>{p}</p>)}
        {e ? (
          <>
            <p>{e.passed} of {e.conversations} practice conversations passed. Wrongly called ready: {e.falseReady}. Claims that are not allowed: {e.badClaims}. Missed stop requests: {e.missedStop}. <strong>{e.passedGate ? "Good enough to use." : "Not good enough yet."}</strong></p>
            {e.failures.length > 0 && <details><summary>What went wrong</summary><Table empty="" head={["Scenario", "Language", "Problem"]} rows={e.failures.map((x) => [words(x.scenario), LANGUAGE[x.language as SalesLanguage] ?? x.language, x.problems.join("; ")])} /></details>}
          </>
        ) : <p className={ui.hint}>Not tested since the last change.</p>}
      </Card>
      <Editor key={`${v.id}${v.status}`} v={v} can={me.can.manage && v.status === "DRAFT"} onSaved={async () => { await load(); onChange(); }} />
      <Scenarios id={id} />
    </>
  );
}

// ---------- Editing ----------

const LISTS = { offers: "Offers", assets: "Demo material", competitors: "Competitor facts", testimonials: "Customer quotes", regions: "Cities", notes: "Notes" } as const;
type ListKey = keyof typeof LISTS;
const HELP: Record<ListKey, string> = {
  offers: '{"key":"JAN","say":{"en":"…","hinglish":"…","hi":"…"},"validUntil":"2027-01-31T18:30:00Z","segments":[]}',
  assets: '{"key":"DEMO","kind":"VIDEO","title":"…","url":"https://…","needs":[]} (kind: VIDEO, PDF, IMAGE, AUDIO or LINK)',
  competitors: '{"name":"…","fact":{"en":"…","hinglish":"…","hi":"…"},"sourceUrl":"https://…","checkedOn":"2026-12-26"}',
  testimonials: '{"salon":"…","quote":{"en":"…","hinglish":"…","hi":"…"},"permission":"who allowed it, and when"}',
  regions: '{"city":"Jaipur","language":"hi","focus":[]}',
  notes: '"Any text for your team"',
};
const SECTIONS = { objections: "Objections", faqs: "Questions", company: "Introduction", benefits: "Benefits", segments: "Kinds of salon", ...LISTS } as const;

function Editor({ v, can, onSaved }: { v: Full; can: boolean; onSaved: () => Promise<void> }) {
  const [pb, setPb] = useState(v.content);
  const [section, setSection] = useState<keyof typeof SECTIONS>("objections");
  const [find, setFind] = useState("");
  const act = useAction();
  const dirty = pb !== v.content;
  const save = () => act.run(async () => { await send(`playbooks/${v.id}`, { content: pb }, "PUT"); await onSaved(); return "Draft saved. Run the practice test again."; });
  const edit = (f: (x: SalesPlaybook) => SalesPlaybook) => setPb((x) => f(structuredClone(x)));
  const isList = section in LISTS;
  const answers: Array<{ key: string; concern?: string; phrases: string[]; answer: SalesSay; escalate: boolean }> = section === "objections" || section === "faqs" ? pb[section] : [];
  const shown = answers.map((item, i) => ({ item, i })).filter(({ item }) => !find || JSON.stringify(item).toLowerCase().includes(find.toLowerCase()));
  return (
    <Card title="What the agent may say" action={can ? <button type="button" className={btnMain} disabled={act.busy || !dirty} onClick={() => void save()}>Save draft</button> : undefined}>
      {act.view}
      <div className={s.filters}>
        <label className={c.field}>Section<select value={section} onChange={(e) => { setSection(e.target.value as keyof typeof SECTIONS); setFind(""); }}>{Object.entries(SECTIONS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        {answers.length > 0 && <label className={c.field}>Find<input value={find} onChange={(e) => setFind(e.target.value)} placeholder="A word in any language" /></label>}
      </div>
      {section === "company" && <Say value={pb.company} can={can} onChange={(x) => edit((p) => ({ ...p, company: x }))} />}
      {section === "benefits" && (Object.entries(pb.benefits) as Array<[LeadNeed, SalesSay]>).map(([k, x]) => <details key={k} className={s.item}><summary>{LEAD_NEEDS[k].problem}</summary><Say value={x} can={can} onChange={(n) => edit((p) => { p.benefits[k] = n; return p; })} /></details>)}
      {section === "segments" && Object.entries(pb.segments).map(([k, x]) => <details key={k} className={s.item}><summary>{SALES_SEGMENTS[k as SalesSegment]}: opening question</summary><Say value={x!.opener} can={can} onChange={(n) => edit((p) => { p.segments[k as SalesSegment]!.opener = n; return p; })} /><p className={ui.hint}>Talks about: {x!.focus.map((n) => LEAD_NEEDS[n].problem).join(", ")}</p></details>)}
      {(section === "objections" || section === "faqs") && (
        <div className={ui.grid}>
          <p className={ui.hint}>{shown.length} of {answers.length}</p>
          {shown.map(({ item, i }) => (
            <details key={item.key} className={s.item}>
              <summary>{item.concern ?? words(item.key)}{item.escalate ? " · asks a person" : ""}</summary>
              <label className={c.field}>Owners say (one per line)<textarea rows={4} readOnly={!can} value={item.phrases.join("\n")} onChange={(e) => edit((p) => { p[section][i].phrases = e.target.value.split("\n"); return p; })} onBlur={() => can && edit((p) => { p[section][i].phrases = p[section][i].phrases.map((x) => x.trim()).filter(Boolean); return p; })} /></label>
              <Say value={item.answer} can={can} onChange={(n) => edit((p) => { p[section][i].answer = n; return p; })} />
              <label><input type="checkbox" disabled={!can} checked={item.escalate} onChange={(e) => edit((p) => { p[section][i].escalate = e.target.checked; return p; })} /> Also ask a person to take over</label>
              {can && <p><button type="button" className={btnBad} onClick={() => window.confirm("Remove this answer from the draft?") && edit((p) => { p[section].splice(i, 1); return p; })}>Remove</button></p>}
            </details>
          ))}
          {can && <button type="button" className={btn} onClick={() => {
            const name = window.prompt("Short name in English, for example Needs partner approval")?.trim();
            const key = name?.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^[^A-Z]+|_+$/g, "").slice(0, 40);
            if (!name || !key || key.length < 2 || answers.some((x) => x.key === key)) return;
            const blank = { en: "", hinglish: "", hi: "" };
            edit((p) => { if (section === "objections") p.objections.unshift({ key, concern: name, phrases: [], answer: blank, escalate: false }); else p.faqs.unshift({ key, phrases: [], answer: blank, escalate: false }); return p; });
            setFind(key);
          }}>Add {section === "objections" ? "an objection" : "a question"}</button>}
        </div>
      )}
      {isList && <JsonList key={section} name={section as ListKey} value={pb[section as ListKey] as unknown[]} can={can} onChange={(x) => edit((p) => ({ ...p, [section]: x }))} />}
    </Card>
  );
}
function Say({ value, can, onChange }: { value: SalesSay; can: boolean; onChange: (v: SalesSay) => void }) {
  return <div className={ui.grid} style={{ marginTop: 8 }}>{SALES_LANGUAGES.map((l) => <label key={l} className={c.field}>{LANGUAGE[l]}<textarea lang={l === "en" ? "en" : "hi"} rows={3} maxLength={600} readOnly={!can} value={value[l]} onChange={(e) => onChange({ ...value, [l]: e.target.value })} /></label>)}</div>;
}
function JsonList({ name, value, can, onChange }: { name: ListKey; value: unknown[]; can: boolean; onChange: (v: unknown[]) => void }) {
  const [text, setText] = useState(JSON.stringify(value, null, 2));
  const [bad, setBad] = useState(false);
  return (
    <label className={c.field}>{LISTS[name]}
      <textarea rows={12} spellCheck={false} readOnly={!can} value={text} aria-invalid={bad} style={{ fontFamily: "monospace" }} onChange={(e) => {
        setText(e.target.value);
        try {
          const x: unknown = JSON.parse(e.target.value);
          setBad(!Array.isArray(x));
          if (Array.isArray(x)) onChange(x);
        } catch {
          setBad(true);
        }
      }} />
      {bad ? <span className={c.error} role="alert">This is not a complete list yet, so it is not in the draft.</span> : <small>{value.length ? `${value.length} in the list.` : "Empty: the agent says it has none."} Form of one entry: {HELP[name]}</small>}
    </label>
  );
}

function Scenarios({ id }: { id: string }) {
  const all = useSales<Array<{ id: string; title: string; expect: string }>>(`playbooks/${id}/scenarios`);
  const [run, setRun] = useState<{ ok: boolean; problems: string[]; end: string; talk: Array<{ by: "OWNER" | "AI"; text: string }> } | null>(null);
  const [pick, setPick] = useState("");
  const [language, setLanguage] = useState<SalesLanguage>("hinglish");
  const [segment, setSegment] = useState<SalesSegment>("SMALL_BARBER");
  const act = useAction();
  return (
    <Card title={`Read a practice conversation${all.data ? ` (${all.data.length} situations)` : ""}`}>
      <Problem text={all.error} />
      <div className={s.filters}>
        <label className={c.field}>Situation<select value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose</option>{(all.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
        <label className={c.field}>Language<select value={language} onChange={(e) => setLanguage(e.target.value as SalesLanguage)}>{SALES_LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE[l]}</option>)}</select></label>
        <label className={c.field}>Kind of salon<select value={segment} onChange={(e) => setSegment(e.target.value as SalesSegment)}>{Object.entries(SALES_SEGMENTS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <button type="button" className={btn} disabled={!pick || act.busy} onClick={() => void act.run(async () => setRun(await send(`playbooks/${id}/practice`, { scenario: pick, segment, language })))}>Show</button>
      </div>
      {act.view}
      {run && <><p className={run.ok ? ui.hint : s.warn}>{run.ok ? "Went as expected." : run.problems.join("; ")}</p><ul className={s.list}>{run.talk.map((t, i) => <li key={i} className={s.item}><strong>{t.by === "AI" ? "AI agent" : "Owner"}:</strong> <span style={{ whiteSpace: "pre-wrap" }}>{t.text}</span></li>)}</ul></>}
    </Card>
  );
}
