"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CONCIERGE_FEATURE_LABEL, CONCIERGE_FEATURES, CONCIERGE_FOLLOW_UP_KINDS, CONCIERGE_FOLLOW_UP_LABEL, CONCIERGE_FOLLOW_UPS, CONCIERGE_PERSONALITIES, CONCIERGE_PERSONALITY_LABEL,
  type ConciergeFeature, type ConciergeFlags, type ConciergeSettingsDto, type ConciergeSettingsPatch, type ConciergeWaAccountDto,
} from "@barbercue/shared";
import { cgApi, cgError } from "../../lib/concierge";
import { Inbox } from "./Inbox";
import { money, Numbers, Stats, type ConciergeNumbers } from "./numbers";
import { WhatsAppConnect, type WaSetup } from "./WhatsAppConnect";
import s from "./concierge.module.css";

interface Faq { id: string; question: string; answer: string; approved: boolean }
interface Style { id: string; name: string; kind: string; serviceIds: string[]; approved: boolean }
interface Overview {
  settings: ConciergeSettingsDto; inRollout: boolean; flags: ConciergeFlags; platformFeatures: Record<ConciergeFeature, boolean>; whatsapp: { setup: WaSetup; accounts: ConciergeWaAccountDto[] };
  faqs: Faq[]; unanswered: { id: string; question: string; times: number }[]; styles: Style[]; services: { id: string; name: string }[]; photos: { id: string; url: string; altText: string | null }[]; branches: { id: string; name: string }[];
}
interface Month { replies: number; replyLimit: number; tokens: number; modelPaise: number; whatsappPaise: number; whatsappMessages: number; whatsappUnpriced: number; totalPaise: number; budgetPaise: number | null }
type Insight = ConciergeNumbers & { month: Month; trendingStyles: { name: string; customers: number }[]; minStyleCustomers: number };

const TABS = [["inbox", "Live chats"], ["numbers", "Results"], ["settings", "Settings"], ["whatsapp", "WhatsApp"], ["answers", "Answers"], ["styles", "Styles"], ["ask", "Ask about my salon"]] as const;
const KINDS = { HAIRCUT: "Haircut", HAIRSTYLE: "Hairstyle", BEARD: "Beard", NAILS: "Nails", MAKEUP: "Make-up", BEAUTY: "Beauty" };

export function OwnerConcierge({ salonId }: { salonId: string }) {
  const base = `salons/${salonId}`;
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("inbox");
  const [o, setO] = useState<Overview | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(() => cgApi<Overview>(base).then(setO).catch((e) => setNote(cgError(e))), [base]);
  useEffect(() => { void load(); }, [load]);

  const act = async (work: () => Promise<unknown>, done: string) => {
    setNote(null);
    try { await work(); setNote(done); await load(); return true; } catch (e) { setNote(cgError(e)); return false; }
  };
  const save = (p: ConciergeSettingsPatch) => act(() => cgApi(`${base}/settings`, "PATCH", p), "Saved.");
  if (!o) return <main className={`${s.root} ${s.dark} ${s.page}`}><h1>AI Concierge</h1><p className={s.muted}>{note ?? "Loading…"}</p></main>;
  const on = o.settings.enabled && !o.settings.paused;

  return (
    <main className={`${s.root} ${s.dark} ${s.page}`}>
      <div className={s.between}>
        <div><h1>AI Concierge</h1><p className={s.muted}>{!o.inRollout ? "FastQue has not opened this for your salon yet." : on ? "Answering customers now." : o.settings.enabled ? "Paused: customers see that a person will answer." : "Switched off."}</p></div>
        <div className={s.actions}>
          {o.settings.enabled && <button type="button" className={s.btn} onClick={() => void save({ paused: !o.settings.paused })}>{o.settings.paused ? "Resume" : "Pause"}</button>}
          <button type="button" className={`${s.btn} ${o.settings.enabled ? "" : s.primary}`} disabled={!o.inRollout && !o.settings.enabled} onClick={() => void save({ enabled: !o.settings.enabled })}>{o.settings.enabled ? "Switch off" : "Switch on"}</button>
        </div>
      </div>
      <nav className={s.tabs} aria-label="AI Concierge sections">{TABS.map(([id, l]) => <button key={id} type="button" className={`${s.btn} ${tab === id ? s.primary : ""}`} aria-pressed={tab === id} onClick={() => { setTab(id); setNote(null); }}>{l}</button>)}</nav>
      {note && <p className={s.note} role="status">{note}</p>}
      {tab === "inbox" && <Inbox base={`${base}/inbox`} photos />}
      {tab === "numbers" && <Results base={base} />}
      {tab === "settings" && <Settings o={o} save={save} />}
      {tab === "whatsapp" && <WhatsAppConnect salonId={salonId} setup={o.whatsapp.setup} accounts={o.whatsapp.accounts} branches={o.branches} onChange={() => void load()} />}
      {tab === "answers" && <Answers o={o} base={base} act={act} />}
      {tab === "styles" && <Styles o={o} base={base} act={act} />}
      {tab === "ask" && <Ask base={base} />}
    </main>
  );
}

function Results({ base }: { base: string }) {
  const [days, setDays] = useState(30);
  const [n, setN] = useState<Insight | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { cgApi<Insight>(`${base}/insights?days=${days}`).then(setN).catch((e) => setError(cgError(e))); }, [base, days]);
  if (!n) return <p className={s.muted}>{error ?? "Loading…"}</p>;
  const m = n.month;
  return (
    <>
      <div className={s.actions}>{[7, 30, 90].map((d) => <button key={d} type="button" className={`${s.btn} ${d === days ? s.primary : ""}`} aria-pressed={d === days} onClick={() => setDays(d)}>{d} days</button>)}</div>
      <Numbers n={n} />
      <section className={s.box}><h2>Styles customers look at</h2>{n.trendingStyles.length ? n.trendingStyles.map((x) => <div key={x.name} className={s.between}><span>{x.name}</span><b>{x.customers} customers</b></div>) : <p className={s.muted}>Shown once at least {n.minStyleCustomers} different customers have looked at a style.</p>}</section>
      <h2>This month</h2>
      <Stats rows={[
        ["Answers used", `${m.replies} of ${m.replyLimit}`],
        ["Cost so far", money(m.totalPaise), m.budgetPaise === null ? "No limit set" : `Your limit ${money(m.budgetPaise)}`],
        ["AI model", money(m.modelPaise), `${m.tokens} tokens`],
        ["WhatsApp", m.whatsappUnpriced && !m.whatsappPaise ? "Not known" : money(m.whatsappPaise), m.whatsappUnpriced ? `${m.whatsappUnpriced} messages have no price yet` : `${m.whatsappMessages} messages`],
      ]} />
    </>
  );
}

function Settings({ o, save }: { o: Overview; save: (p: ConciergeSettingsPatch) => Promise<boolean> }) {
  const v = o.settings;
  const pick = <K extends keyof ConciergeSettingsDto>(k: K, label: string, options: [string, string][]) => (
    <label className={s.field}>{label}<select className={s.input} value={String(v[k])} onChange={(e) => void save({ [k]: e.target.value } as ConciergeSettingsPatch)}>{options.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select></label>
  );
  const num = (k: "inactiveDays" | "maxMarketingPerMonth" | "alertAtPercent" | "retentionDays", label: string) => (
    <label className={s.field}>{label}<input key={v[k]} className={s.input} type="number" inputMode="numeric" defaultValue={v[k]} onBlur={(e) => { if (Number(e.target.value) !== v[k]) void save({ [k]: Number(e.target.value) }); }} /></label>
  );
  return (
    <div className={s.grid}>
      <section className={s.box}><h2>How it speaks</h2>
        <label className={s.field}>Name<input key={v.assistantName} className={s.input} maxLength={40} defaultValue={v.assistantName} onBlur={(e) => { if (e.target.value.trim() !== v.assistantName) void save({ assistantName: e.target.value }); }} /></label>
        <label className={s.field}>First message<textarea key={v.greeting} className={s.input} rows={2} maxLength={300} defaultValue={v.greeting ?? ""} placeholder="Leave empty to use the standard greeting" onBlur={(e) => { const g = e.target.value.trim() || null; if (g !== v.greeting) void save({ greeting: g }); }} /></label>
        <p className={s.muted}>Customers are always told that it is an automated assistant.</p>
        {pick("personality", "Style of speaking", CONCIERGE_PERSONALITIES.map((p) => [p, CONCIERGE_PERSONALITY_LABEL[p]]))}
        {pick("language", "Language", [["AUTO", "Same as the customer"], ["en", "English"], ["hi", "Hindi"], ["hinglish", "Hinglish"]])}
        {pick("replyLength", "Length of answers", [["SHORT", "Short"], ["NORMAL", "Normal"]])}
        {pick("emoji", "Emoji", [["NONE", "None"], ["LIGHT", "A few"]])}
        {pick("upsellLevel", "Suggest extra services", [["OFF", "Never"], ["LOW", "Once, only cheaper extras"], ["NORMAL", "Once"]])}
      </section>
      <section className={s.box}><h2>What it may do</h2>
        <label className={s.check}><input type="checkbox" checked={v.websiteEnabled} onChange={(e) => void save({ websiteEnabled: e.target.checked })} /> Show the chat on my FastQue page</label>
        {CONCIERGE_FEATURES.map((f) => <label key={f} className={s.check}><input type="checkbox" checked={v.features[f] && o.platformFeatures[f]} disabled={!o.platformFeatures[f]} onChange={(e) => void save({ features: { [f]: e.target.checked } })} /> <span>{CONCIERGE_FEATURE_LABEL[f]}{!o.platformFeatures[f] && <span className={s.muted}> (off for all salons)</span>}</span></label>)}
      </section>
      <section className={s.box}><h2>Messages it may start on WhatsApp</h2>
        {!o.flags.CONCIERGE_PROACTIVE_ENABLED && <p className={s.note}>FastQue has not switched on these messages yet. Your choices are saved for later.</p>}
        {CONCIERGE_FOLLOW_UP_KINDS.map((k) => <label key={k} className={s.check}><input type="checkbox" checked={v.followUps[k]} onChange={(e) => void save({ followUps: { [k]: e.target.checked } })} /> <span>{CONCIERGE_FOLLOW_UP_LABEL[k]}{CONCIERGE_FOLLOW_UPS[k] === "MARKETING" && <span className={s.muted}> (only customers who agreed)</span>}</span></label>)}
        {num("maxMarketingPerMonth", "Most offers one customer gets in a month")}
        {num("inactiveDays", "Days without a visit before writing")}
      </section>
      <section className={s.box}><h2>Limits and privacy</h2>
        <label className={s.field}>Monthly limit in rupees (empty = no limit)<input key={String(v.monthlyBudgetPaise)} className={s.input} type="number" min={0} defaultValue={v.monthlyBudgetPaise === null ? "" : v.monthlyBudgetPaise / 100} onBlur={(e) => { const p = e.target.value === "" ? null : Math.round(Number(e.target.value) * 100); if (p !== v.monthlyBudgetPaise) void save({ monthlyBudgetPaise: p }); }} /></label>
        {num("alertAtPercent", "Tell me when this much is used (%)")}
        {num("retentionDays", "Delete chats after this many days")}
        <label className={s.check}><input type="checkbox" checked={v.notifyEscalations} onChange={(e) => void save({ notifyEscalations: e.target.checked })} /> Notify me when a customer needs a person</label>
      </section>
    </div>
  );
}

type Act = (work: () => Promise<unknown>, done: string) => Promise<boolean>;

function Answers({ o, base, act }: { o: Overview; base: string; act: Act }) {
  const [f, setF] = useState<Partial<Faq>>({});
  const save = async () => {
    const body = { question: f.question, answer: f.answer, approved: f.approved ?? true };
    if (await act(() => cgApi(`${base}/faqs${f.id ? `/${f.id}` : ""}`, f.id ? "PATCH" : "POST", body), "Saved.")) setF({});
  };
  return (
    <div className={s.grid}>
      <section className={s.box}><h2>{f.id ? "Change this answer" : "Add an answer"}</h2>
        <p className={s.muted}>The assistant answers from these words, also when a customer asks in another way or language. It never answers from its own guess.</p>
        <label className={s.field}>Question<input className={s.input} maxLength={200} value={f.question ?? ""} onChange={(e) => setF({ ...f, question: e.target.value })} placeholder="Is there parking?" /></label>
        <label className={s.field}>Answer<textarea id="cg-answer" className={s.input} rows={3} maxLength={700} value={f.answer ?? ""} onChange={(e) => setF({ ...f, answer: e.target.value })} /></label>
        <label className={s.check}><input type="checkbox" checked={f.approved ?? true} onChange={(e) => setF({ ...f, approved: e.target.checked })} /> Use it now</label>
        <div className={s.actions}><button type="button" className={`${s.btn} ${s.primary}`} disabled={!f.question?.trim() || !f.answer?.trim()} onClick={() => void save()}>Save</button>{f.id && <button type="button" className={s.btn} onClick={() => setF({})}>Cancel</button>}</div>
      </section>
      {o.unanswered.length > 0 && <section className={s.box}><h2>Questions it could not answer</h2>
        <p className={s.muted}>Asked by customers in the last 30 days. Answer once, and the assistant uses your answer from then on, in the customer&apos;s language.</p>
        {o.unanswered.map((q) => <div key={q.id} className={s.card}><span>{q.question}{q.times > 1 && <span className={s.muted}> · asked {q.times} times</span>}</span><div className={s.actions}><button type="button" className={s.btn} onClick={() => { setF({ question: q.question }); document.getElementById("cg-answer")?.focus(); }}>Answer</button><button type="button" className={s.btn} onClick={() => void act(() => cgApi(`${base}/unanswered/${q.id}`, "DELETE"), "Removed.")}>Ignore</button></div></div>)}
      </section>}
      {o.faqs.map((q) => <section key={q.id} className={s.box}><div className={s.between}><h2>{q.question}</h2>{!q.approved && <span className={s.badge}>Not used</span>}</div><p className={s.muted}>{q.answer}</p><div className={s.actions}><button type="button" className={s.btn} onClick={() => setF(q)}>Change</button><button type="button" className={s.btn} onClick={() => { if (window.confirm("Delete this answer?")) void act(() => cgApi(`${base}/faqs/${q.id}`, "DELETE"), "Deleted."); }}>Delete</button></div></section>)}
    </div>
  );
}

function Styles({ o, base, act }: { o: Overview; base: string; act: Act }) {
  const [f, setF] = useState({ name: "", kind: "HAIRCUT", serviceId: "", photoId: "", description: "" });
  const add = async () => {
    const body = { name: f.name, kind: f.kind, description: f.description.trim() || null, photoId: f.photoId || null, serviceIds: [f.serviceId] };
    if (await act(() => cgApi(`${base}/styles`, "POST", body), "Saved.")) setF({ ...f, name: "", photoId: "", description: "" });
  };
  return (
    <div className={s.grid}>
      <section className={s.box}><h2>Add a style</h2>
        <p className={s.muted}>Only styles you add here are shown to customers, each with one of your own services and photos.</p>
        <label className={s.field}>Name<input className={s.input} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className={s.field}>Kind<select className={s.input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className={s.field}>Service to book<select className={s.input} value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: e.target.value })}><option value="">Choose a service</option>{o.services.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label className={s.field}>Photo from your gallery<select className={s.input} value={f.photoId} onChange={(e) => setF({ ...f, photoId: e.target.value })}><option value="">No photo</option>{o.photos.map((p, i) => <option key={p.id} value={p.id}>{p.altText || `Photo ${i + 1}`}</option>)}</select></label>
        <label className={s.field}>Description<textarea className={s.input} rows={2} maxLength={300} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
        <div className={s.actions}><button type="button" className={`${s.btn} ${s.primary}`} disabled={!f.name.trim() || !f.serviceId} onClick={() => void add()}>Add style</button></div>
      </section>
      {o.styles.map((x) => <section key={x.id} className={s.box}><h2>{x.name}</h2><p className={s.muted}>{KINDS[x.kind as keyof typeof KINDS] ?? x.kind} · {x.serviceIds.map((id) => o.services.find((v) => v.id === id)?.name ?? "service removed").join(", ")}</p><div className={s.actions}><button type="button" className={s.btn} onClick={() => { if (window.confirm(`Delete ${x.name}?`)) void act(() => cgApi(`${base}/styles/${x.id}`, "DELETE"), "Deleted."); }}>Delete</button></div></section>)}
    </div>
  );
}

function Ask({ base }: { base: string }) {
  const [q, setQ] = useState("");
  const [log, setLog] = useState<{ q: string; a: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    const question = q.trim();
    if (!question) return;
    setBusy(true);
    const a = await cgApi<{ answer: string }>(`${base}/ask`, "POST", { question }).then((r) => r.answer).catch(cgError);
    setLog((l) => [{ q: question, a }, ...l]);
    setQ("");
    setBusy(false);
  };
  return (
    <section className={s.box}><h2>Ask about my salon</h2>
      <p className={s.muted}>Only you see these answers. It reads your figures and changes nothing.</p>
      <form className={s.compose} onSubmit={(e) => { e.preventDefault(); void ask(); }}><label className={s.srOnly} htmlFor="cg-ask">Your question</label><input id="cg-ask" className={s.input} maxLength={400} value={q} onChange={(e) => setQ(e.target.value)} placeholder="How many appointments today?" /><button type="submit" className={`${s.btn} ${s.primary}`} disabled={busy || q.trim().length < 2}>Ask</button></form>
      {log.map((l, i) => <div key={log.length - i} className={s.card}><strong>{l.q}</strong><span style={{ whiteSpace: "pre-wrap" }}>{l.a}</span></div>)}
    </section>
  );
}
