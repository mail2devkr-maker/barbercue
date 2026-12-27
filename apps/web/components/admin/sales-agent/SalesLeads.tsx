"use client";

import { useState, type FormEvent } from "react";
import {
  SALES_BANDS, SALES_CHANNELS, SALES_FACTORS, SALES_GATE, SALES_LANGUAGES, SALES_SEGMENTS, SALES_STAGES, SALES_STATUSES, SALES_OUTCOMES,
  type SalesBand, type SalesBrief, type SalesFactor, type SalesGateKey, type SalesLanguage, type SalesOutcome, type SalesSegment, type SalesStage, type SalesStatus,
} from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, Table, btn, btnBad, btnMain, day, num, useAction, when, words } from "../lead-intel/lead-ui";
import { LANGUAGE, SalesBandBadge, dollars, send, useSales, type SalesMe } from "./sales-ui";

interface Row {
  id: string; name: string; ownerName: string | null; phone: string | null; city: string | null; locality: string | null; segment: SalesSegment; language: SalesLanguage; status: SalesStatus; statusReason: string | null; stage: SalesStage; score: number; band: SalesBand; source: string;
  humanControl: boolean; waitingForPerson: boolean; nextFollowUpAt: string | null; meetingAt: string | null; employee: string | null; last: { text: string; direction: "IN" | "OUT"; createdAt: string } | null;
}
type Filters = Partial<Record<"status" | "band" | "city" | "locality" | "source" | "minScore" | "channel" | "waiting" | "due" | "interested", string>>;

export function SalesLeads({ me, onOpen, practice = false }: { me: SalesMe; onOpen: (id: string) => void; practice?: boolean }) {
  const [f, setF] = useState<Filters>({});
  const [q, setQ] = useState("");
  const [find, setFind] = useState("");
  const [sort, setSort] = useState("recent");
  const [page, setPage] = useState(1);
  const act = useAction();
  const query = new URLSearchParams({ simulated: String(practice), sort, page: String(page), limit: "25", ...(find ? { q: find } : {}), ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) });
  const list = useSales<{ total: number; rows: Row[] }>(`leads?${query}`);
  const set = (k: keyof Filters) => (v: string) => { setPage(1); setF((x) => ({ ...x, [k]: v })); };
  const pickup = () => act.run(async () => {
    const r = await send<{ taken: Partial<Record<SalesStatus, number>> }>("leads/pickup");
    await list.load();
    const parts = Object.entries(r.taken).map(([k, n]) => `${n} ${(SALES_STATUSES[k as SalesStatus] ?? k).toLowerCase()}`);
    return parts.length ? `Taken from Lead Intelligence: ${parts.join(", ")}.` : "No new leads at or above the minimum score.";
  });
  const choice = (label: string, k: keyof Filters, options: Array<[string, string]>) => (
    <label className={c.field}>{label}<select value={f[k] ?? ""} onChange={(e) => set(k)(e.target.value)}><option value="">All</option>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
  );
  const field = (label: string, k: keyof Filters, type = "text") => <label className={c.field}>{label}<input type={type} maxLength={80} value={f[k] ?? ""} onChange={(e) => set(k)(e.target.value)} /></label>;
  const rows = list.data?.rows ?? [];
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / 25));
  return (
    <>
      {practice && me.can.manage && <NewPractice onOpen={onOpen} />}
      <Card title={practice ? "Practice talks" : "Leads"} action={!practice && me.can.manage ? <button type="button" className={btn} disabled={act.busy} onClick={() => void pickup()}>Take new leads now</button> : undefined}>
        {act.view}
        {!practice && (
          <form className={s.filters} onSubmit={(e) => { e.preventDefault(); setPage(1); setFind(q.trim()); }}>
            <label className={c.field}>Search<input value={q} maxLength={120} placeholder="Salon, owner or phone, then Enter" onChange={(e) => setQ(e.target.value)} /></label>
            <label className={c.field}>Order<select value={sort} onChange={(e) => setSort(e.target.value)}><option value="recent">Latest first</option><option value="score">Highest score</option><option value="followUp">Next follow-up</option><option value="name">Name</option></select></label>
            {choice("Status", "status", Object.entries(SALES_STATUSES))}
            {choice("Class", "band", Object.entries(SALES_BANDS))}
            {choice("Needs a person", "waiting", [["true", "Yes"]])}
            {choice("Follow-up due", "due", [["true", "Within a day"]])}
            {choice("Interested", "interested", [["true", "Said so"]])}
            {choice("Channel", "channel", SALES_CHANNELS.map((x) => [x, words(x)]))}
            {field("City", "city")}
            {field("Area", "locality")}
            {field("Source", "source")}
            {field("Score from", "minScore", "number")}
          </form>
        )}
        <Problem text={list.error} />
        {!list.data ? !list.error && <Loading /> : !rows.length ? <p className={ui.hint}>{practice ? "No practice talk yet. Write a first message above." : "No leads match."}</p> : (
          <div className={c.tableWrap}>
            <table className={`${c.table} ${s.cards}`}>
              <thead><tr>{["Salon", "Place", "Score", "Status", "Last message", "Next", "Salesperson"].map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td data-label="Salon"><span><button type="button" className={s.nameBtn} onClick={() => onOpen(r.id)}>{r.name}</button><span className={s.sub}>{[r.ownerName, r.phone, SALES_SEGMENTS[r.segment]].filter(Boolean).join(" · ")}</span></span></td>
                    <td data-label="Place">{[r.locality, r.city].filter(Boolean).join(", ") || "—"}</td>
                    <td data-label="Score"><span><span className={s.score}>{r.score}</span> <SalesBandBadge band={r.band} /></span></td>
                    <td data-label="Status"><span>{SALES_STATUSES[r.status] ?? r.status}<span className={s.sub}>{r.waitingForPerson ? "Waits for a person" : r.humanControl ? "A person answers" : r.status === "IN_CONVERSATION" ? SALES_STAGES[r.stage] : r.statusReason}</span></span></td>
                    <td data-label="Last message"><span>{r.last ? r.last.text.slice(0, 90) : "—"}{r.last && <span className={s.sub}>{r.last.direction === "IN" ? "Owner" : "FastQue"} · {when(r.last.createdAt)}</span>}</span></td>
                    <td data-label="Next">{r.meetingAt ? `Visit ${when(r.meetingAt)}` : r.nextFollowUpAt ? `Follow-up ${day(r.nextFollowUpAt)}` : "—"}</td>
                    <td data-label="Salesperson">{r.employee ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && <div className={ui.rowWrap}><button type="button" className={btn} disabled={page <= 1} onClick={() => setPage(page - 1)}>Back</button><span className={ui.hint}>Page {page} of {pages}, {num(list.data?.total ?? 0)} leads</span><button type="button" className={btn} disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></div>}
      </Card>
    </>
  );
}

function NewPractice({ onOpen }: { onOpen: (id: string) => void }) {
  const act = useAction();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    void act.run(async () => {
      const r = await send<{ id: string }>("practice", { text: String(d.get("text")).trim(), segment: d.get("segment"), language: d.get("language") });
      onOpen(r.id);
    });
  };
  return (
    <Card title="Play the salon owner">
      <p className={ui.hint}>Write what an owner might say and see how the agent answers. A practice talk can never reach a real person and is not counted anywhere.</p>
      <form className={s.filters} onSubmit={submit}>
        <label className={c.field}>First message<input name="text" required maxLength={1000} defaultValue="Namaste, FastQue kya hai?" /></label>
        <label className={c.field}>Kind of salon<select name="segment" defaultValue="SMALL_BARBER">{Object.entries(SALES_SEGMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className={c.field}>Language<select name="language" defaultValue="hinglish">{SALES_LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE[l]}</option>)}</select></label>
        <button className={btnMain} disabled={act.busy}>Start</button>
      </form>
      {act.view}
    </Card>
  );
}

// ---------- One lead ----------

interface Msg { id: string; direction: "IN" | "OUT"; author: string; purpose: string; channel: string; text: string; status: string; error: string | null; createdAt: string; usedModel: boolean }
interface Detail extends Omit<Row, "score" | "last"> {
  simulated: boolean; email: string | null; addressLine: string | null; summary: string | null; messages: Msg[]; attempts: number; assignedEmployeeId: string | null; acceptedAt: string | null; brief: SalesBrief | null; outcome: SalesOutcome | null; joinSent: boolean; joinOpenedAt: string | null; costMicroUsd: number;
  score: { score: number; band: SalesBand; parts: Array<{ factor: SalesFactor; points: number; max: number; quote: string | null }> };
  gate: { ready: boolean; checks: Array<{ key: SalesGateKey; ok: boolean }> };
  consents: Array<{ id: string; channel: string; method: string; wording: string; capturedAt: string; expiresAt: string; withdrawnAt: string | null }>;
  objections: Array<{ id: string; key: string; quote: string; status: string }>;
  events: Array<{ id: string; type: string; summary: string; createdAt: string }>;
  research: { facts?: Record<string, string | number | boolean>; unknown?: string[] };
}
const SENT: Record<string, string> = { SIMULATED: "Simulated, not sent", WAITING: "Waits for approval", QUEUED: "Waits to be sent", SENDING: "Being sent", SENT: "Sent", DELIVERED: "Delivered", READ: "Read", FAILED: "Failed", BLOCKED: "Held back", CANCELLED: "Cancelled" };

export function SalesLead({ id, me, onBack }: { id: string; me: SalesMe; onBack: () => void }) {
  const { data: d, error, load } = useSales<Detail>(`leads/${id}`);
  const act = useAction();
  const [text, setText] = useState("");
  const control = (body: Record<string, unknown>, done: string) => act.run(async () => { await send(`leads/${id}/control`, body); await load(); return done; });
  if (!d) return error ? <Problem text={error} /> : <Loading />;
  const can = me.can.manage;
  const stopped = d.status === "OPTED_OUT";
  const say = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    void act.run(async () => {
      if (d.simulated) await send("practice", { leadId: id, text: text.trim() });
      else await send(`leads/${id}/message`, { text: text.trim() });
      setText("");
      await load();
      return d.simulated ? undefined : "Saved. The agent stays silent until you hand the talk back.";
    });
  };
  const ask = (question: string) => window.prompt(question)?.trim();
  return (
    <>
      <div className={ui.rowWrap}>
        <button type="button" className={btn} onClick={onBack}>← Back</button>
        <button type="button" className={btn} onClick={() => void load()}>Refresh</button>
        {can && !stopped && !d.simulated && (
          <>
            {d.humanControl ? !d.assignedEmployeeId && <button type="button" className={btnMain} disabled={act.busy} onClick={() => void control({ action: "resume" }, "The agent answers again.")}>Hand back to the agent</button> : <button type="button" className={btn} disabled={act.busy} onClick={() => void control({ action: "pause" }, "You have taken over. The agent is silent.")}>Take over</button>}
            <button type="button" className={btnBad} disabled={act.busy} onClick={() => { const reason = ask("The owner asked FastQue to stop? This is final and applies to every FastQue channel. Write what they said."); if (reason) void control({ action: "optOut", reason }, "Nobody will write to this owner again."); }}>Owner asked to stop</button>
          </>
        )}
      </div>
      {act.view}
      <Card title={d.name} action={<span className={ui.rowWrap}><SalesBandBadge band={d.score.band} /><span className={s.score}>{d.score.score}</span></span>}>
        <dl className={s.facts}>
          <div><dt>Status</dt><dd>{d.simulated ? "Practice" : SALES_STATUSES[d.status]}{d.statusReason && <span className={s.sub}>{d.statusReason}</span>}</dd></div>
          <div><dt>Owner</dt><dd>{d.ownerName ?? "Not known"}</dd></div>
          <div><dt>Phone</dt><dd>{d.phone ? <a href={`tel:${d.phone}`}>{d.phone}</a> : "None"}</dd></div>
          <div><dt>Address</dt><dd>{[d.addressLine, d.locality, d.city].filter(Boolean).join(", ") || "Not known"}</dd></div>
          <div><dt>Kind of salon</dt><dd>{SALES_SEGMENTS[d.segment]}</dd></div>
          <div><dt>Language</dt><dd>{LANGUAGE[d.language]}</dd></div>
          <div><dt>Stage</dt><dd>{SALES_STAGES[d.stage] ?? d.stage}</dd></div>
          <div><dt>Visit</dt><dd>{d.meetingAt ? when(d.meetingAt) : "Not agreed"}{d.employee && <span className={s.sub}>{d.employee}{d.acceptedAt ? ", accepted" : ", not accepted yet"}</span>}</dd></div>
          <div><dt>Result</dt><dd>{d.outcome ? SALES_OUTCOMES[d.outcome] : "—"}</dd></div>
          <div><dt>Joining link</dt><dd>{d.joinOpenedAt ? `Opened ${when(d.joinOpenedAt)}` : d.joinSent ? "Sent, not opened" : "Not sent"}</dd></div>
          <div><dt>Cost so far</dt><dd>{dollars(d.costMicroUsd)}</dd></div>
        </dl>
        {d.summary && <p className={s.note}>{d.summary}</p>}
      </Card>
      <div className={s.two}>
        <Card title="Conversation">
          {!d.messages.length ? <p className={ui.hint}>No message yet.</p> : (
            <ul className={s.list} aria-label="Messages">
              {d.messages.map((m) => (
                <li key={m.id} className={s.item} style={{ marginInlineStart: m.direction === "OUT" ? 28 : 0, marginInlineEnd: m.direction === "IN" ? 28 : 0 }}>
                  <strong>{m.direction === "IN" ? "Owner" : m.author === "HUMAN" ? "FastQue team" : "AI agent"}</strong>
                  <span style={{ display: "block", whiteSpace: "pre-wrap" }}>{m.text}</span>
                  <span className={s.sub}>{when(m.createdAt)}{m.direction === "OUT" && ` · ${SENT[m.status] ?? m.status}`}{m.error && `: ${m.error}`}</span>
                </li>
              ))}
            </ul>
          )}
          {can && !stopped && (
            <form onSubmit={say} className={ui.rowWrap} style={{ marginTop: 10 }}>
              <label className={c.field} style={{ flex: "1 1 220px" }}>{d.simulated ? "Answer as the owner" : "Write as FastQue"}<textarea rows={2} maxLength={d.simulated ? 1000 : 1500} value={text} onChange={(e) => setText(e.target.value)} /></label>
              <button className={btnMain} disabled={act.busy || !text.trim()}>Send</button>
            </form>
          )}
          {!d.simulated && <p className={ui.hint}>A free message is possible only within 24 hours after the owner last wrote. That is WhatsApp&apos;s rule.</p>}
        </Card>
        <div className={ui.grid}>
          <Card title="Score and proof">
            {d.score.parts.map((p) => (
              <div key={p.factor} className={s.part}><span>{SALES_FACTORS[p.factor].label}</span><strong>{p.points}/{p.max}</strong><small>{p.quote ? `“${p.quote}”` : "No proof yet"}</small></div>
            ))}
          </Card>
          <Card title={d.gate.ready ? "Ready for a visit" : "Not ready for a visit"}>
            <ul className={s.list}>{d.gate.checks.map((x) => <li key={x.key}>{x.ok ? "✓" : "✗"} <span className={x.ok ? undefined : ui.hint}>{SALES_GATE[x.key]}</span></li>)}</ul>
            <p className={ui.hint}>All ten have to hold. A high score alone never sends anybody.</p>
          </Card>
        </div>
        {!d.simulated && can && !stopped && <Visit d={d} control={control} busy={act.busy} />}
        {!d.simulated && <Consents d={d} can={can && !stopped} onSaved={load} />}
        {d.brief && <Card title="Briefing for the visit"><Brief b={d.brief} /></Card>}
        <Card title="Objections"><Table empty="None raised." head={["Objection", "Their words", "State"]} rows={d.objections.map((o) => [words(o.key), `“${o.quote}”`, o.status === "RESOLVED" ? "Settled" : "Open"])} /></Card>
        {!d.simulated && <Card title="Salon research"><Table empty="Nothing known." head={["Fact", "Value"]} rows={Object.entries(d.research.facts ?? {}).map(([k, v]) => [k, String(v)])} />{!!d.research.unknown?.length && <p className={ui.hint}>Not known: {d.research.unknown.join(", ")}.</p>}</Card>}
        <Card title="History"><Table empty="Nothing yet." head={["When", "What"]} rows={d.events.map((e) => [when(e.createdAt), e.summary])} /></Card>
      </div>
    </>
  );
}

function Visit({ d, control, busy }: { d: Detail; control: (b: Record<string, unknown>, done: string) => Promise<void>; busy: boolean }) {
  const people = useSales<Array<{ id: string; name: string; why: string[] }>>(`leads/${d.id}/people`);
  const [who, setWho] = useState("");
  const missing = d.score.parts.filter((p) => !p.points);
  const override = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const at = String(f.get("at") ?? "");
    void control({ action: "override", reason: String(f.get("reason")).trim(), factors: f.getAll("factor"), ...(at ? { meetingAt: new Date(`${at}:00+05:30`).toISOString() } : {}) }, "Saved in your name.");
  };
  return (
    <Card title="Give to a salesperson">
      <div className={ui.rowWrap}>
        <select className={c.input} aria-label="Salesperson" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose a salesperson</option>{(people.data ?? []).map((p, i) => <option key={p.id} value={p.id}>{i === 0 ? "Best match: " : ""}{p.name} ({p.why.join(", ")})</option>)}</select>
        <button type="button" className={btnMain} disabled={busy || !who} onClick={() => void control({ action: "assign", employeeId: who }, "Given. The salesperson has the briefing.")}>{d.assignedEmployeeId ? "Give to somebody else" : "Give the lead"}</button>
      </div>
      <Problem text={people.error} />
      {people.data && !people.data.length && <p className={ui.hint}>No salesperson is free for this lead.</p>}
      {!d.gate.ready && missing.length > 0 && (
        <details>
          <summary>I know something the agent does not</summary>
          <form onSubmit={override} className={ui.grid} style={{ marginTop: 8 }}>
            <fieldset className={s.group}><legend>Confirmed by me</legend>{missing.map((p) => <label key={p.factor}><input type="checkbox" name="factor" value={p.factor} /> {SALES_FACTORS[p.factor].label}</label>)}</fieldset>
            <label className={c.field}>Visit agreed for (India time)<input type="datetime-local" name="at" /></label>
            <label className={c.field}>How do you know?<input name="reason" required minLength={3} maxLength={300} /></label>
            <button className={btn} disabled={busy}>Save in my name</button>
          </form>
        </details>
      )}
    </Card>
  );
}

const METHOD: Record<string, string> = { ENQUIRY: "FastQue enquiry form", IN_PERSON: "In person", PHONE: "By phone", WEB_FORM: "Web form", WRITTEN: "In writing" };
function Consents({ d, can, onSaved }: { d: Detail; can: boolean; onSaved: () => Promise<void> }) {
  const act = useAction();
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    void act.run(async () => {
      await send(`leads/${d.id}/consent`, { channel: f.get("channel"), method: f.get("method"), wording: String(f.get("wording")).trim(), capturedAt: new Date(`${f.get("on")}T00:00:00+05:30`).toISOString() });
      form.reset();
      await onSaved();
      return "Permission recorded in your name.";
    });
  };
  return (
    <Card title="Permission to write">
      <Table empty="None. A phone number found in public is not permission." head={["Channel", "How", "Words", "Valid until"]} rows={d.consents.map((x) => [words(x.channel), `${METHOD[x.method] ?? x.method}, ${day(x.capturedAt)}`, x.wording, x.withdrawnAt ? "Withdrawn" : day(x.expiresAt)])} />
      {can && (
        <details>
          <summary>Record a permission</summary>
          <form onSubmit={save} className={s.filters} style={{ marginTop: 8 }}>
            <label className={c.field}>Channel<select name="channel">{SALES_CHANNELS.map((x) => <option key={x} value={x}>{words(x)}</option>)}</select></label>
            <label className={c.field}>How<select name="method">{["IN_PERSON", "PHONE", "WRITTEN", "WEB_FORM"].map((x) => <option key={x} value={x}>{METHOD[x]}</option>)}</select></label>
            <label className={c.field}>Date<input type="date" name="on" required /></label>
            <label className={c.field}>What did the owner agree to?<input name="wording" required maxLength={600} /></label>
            <button className={btn} disabled={act.busy}>Save</button>
          </form>
        </details>
      )}
      {act.view}
    </Card>
  );
}

export function Brief({ b }: { b: SalesBrief }) {
  const part = (title: string, x: string | string[]) => (x.length ? <div><dt>{title}</dt><dd>{Array.isArray(x) ? <ul style={{ margin: 0, paddingInlineStart: 18 }}>{x.map((v, i) => <li key={i}>{v}</li>)}</ul> : x}</dd></div> : null);
  return (
    <dl className={s.facts}>
      {part("Why they are interested", b.why)}
      {part("What they expect", b.expects)}
      {part("Worries", b.concerns)}
      {part("Already told", b.communicated)}
      {part("Show", b.show)}
      {part("May ask", b.mayAsk)}
      {part("Offers allowed", b.offers)}
      {part("How to start", b.approach)}
      {part("Goal", b.target)}
      {part("Uses today", b.competitor ?? "")}
      {part("Language", LANGUAGE[b.language] ?? b.language)}
    </dl>
  );
}
