"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  LEAD_BUSINESS_CATEGORIES, LEAD_FREQUENCIES, LEAD_KEYWORD_CATEGORIES, LEAD_OUTCOMES, LEAD_SCORE_DIMENSIONS, LEAD_SCORE_DIMENSION_KEYS,
  type LeadBusinessCategory, type LeadKeywordCategory, type LeadMeDto, type LeadOutcome, type LeadScoreWeights, type LeadSettings,
} from "@barbercue/shared";
import { apiFetch, ApiError } from "../../../lib/api";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "./lead-intel.module.css";
import { API, Card, Loading, Problem, Stat, State, Table, btn, btnBad, btnMain, call, num, sourceLabel, usd, useAction, useLead, when, words } from "./lead-ui";

interface Area {
  id: string; name: string; city: string; state: string; country: string; district: string | null; pinCodes: string[]; lat: number; lng: number; radiusKm: number; enabled: boolean; priority: number; frequency: string; hourIst: number; nextRunAt: string | null; _count?: { prospects: number };
}
interface SourceRow {
  source: string; label: string; kind: string; cost: string; note: string; needs: string | null; connected: boolean; enabled: boolean;
}
const COST: Record<string, string> = { FREE: "Free", FREE_QUOTA: "Free within limits", PAID: "Paid", CONTRACT: "Contract needed", AD_SPEND: "Your ad spend" };

// ---------- Control centre ----------

export function ControlTab({ me, onChange }: { me: LeadMeDto; onChange: () => void }) {
  const conf = useLead<{ settings: LeadSettings; paused: boolean; sources: SourceRow[]; ai: { on: boolean; note: string } }>("settings");
  const areas = useLead<Area[]>("areas");
  const act = useAction();
  const [picked, setPicked] = useState<string[]>([]);
  const [edit, setEdit] = useState<Area | "new" | null>(null);
  const start = () => act.run(async () => { await call("runs", picked.length ? { areaIds: picked } : {}); return "Started. The first results appear within a minute; follow it under Monitoring."; });
  const pause = () => act.run(async () => {
    const reason = me.paused ? null : window.prompt("Why are you pausing the agent? (optional)");
    if (!me.paused && reason === null) return;
    await call("pause", { paused: !me.paused, reason: reason || null }, "PUT");
    onChange();
    return me.paused ? "The agent is running again." : "Paused. Nothing new starts.";
  });
  const toggle = (a: Area) => act.run(async () => { await saveArea(a.id, { ...a, enabled: !a.enabled }); await areas.load(); });
  return (
    <>
      <Card title="Agent" action={<span className={ui.rowWrap}>
        {me.can.manage && <button type="button" className={btnMain} disabled={act.busy || me.paused} onClick={() => void start()}>{picked.length ? `Run ${picked.length} area${picked.length > 1 ? "s" : ""} now` : "Run now"}</button>}
        {me.can.configure && <button type="button" className={me.paused ? btn : btnBad} disabled={act.busy} onClick={() => void pause()}>{me.paused ? "Resume" : "Pause"}</button>}
      </span>}>
        <p>{me.paused ? "Paused." : me.schedulerOn ? "Runs by itself at the times below." : "Automatic runs are switched off on the server. “Run now” works."}</p>
        {act.view}
      </Card>
      <Card title="Areas" action={me.can.configure ? <button type="button" className={btn} onClick={() => setEdit("new")}>Add an area</button> : undefined}>
        <Problem text={areas.error} />
        {edit && <AreaForm key={edit === "new" ? "new" : edit.id} area={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void areas.load(); }} />}
        {!areas.data ? !areas.error && <Loading /> : <Table empty="No area yet." head={["", "Area", "Runs", "Next run", "Leads", ""]} rows={areas.data.map((a) => [
          <input key="p" type="checkbox" aria-label={`Run ${a.name}`} checked={picked.includes(a.id)} onChange={() => setPicked((p) => (p.includes(a.id) ? p.filter((x) => x !== a.id) : [...p, a.id]))} />,
          <span key="n">{a.name}<span className={s.sub}>{a.city}, {a.state} · {a.radiusKm} km around the centre</span></span>,
          a.enabled ? (a.frequency === "HOURLY" ? "Every hour" : a.frequency === "MANUAL" ? "Only by hand" : `${a.frequency === "DAILY" ? "Every day" : "Every Monday"}, ${a.hourIst}:00`) : "Off",
          a.enabled && me.schedulerOn ? when(a.nextRunAt) : "—", num(a._count?.prospects ?? 0),
          me.can.configure ? <span key="a" className={ui.rowWrap}><button type="button" className={btn} disabled={act.busy} onClick={() => void toggle(a)}>{a.enabled ? "Turn off" : "Turn on"}</button><button type="button" className={btn} onClick={() => setEdit(a)}>Change</button></span> : null,
        ])} />}
      </Card>
      <Problem text={conf.error} />
      {conf.data && <Settings key={JSON.stringify(conf.data.settings)} value={conf.data.settings} sources={conf.data.sources} ai={conf.data.ai} can={me.can.configure} onSaved={() => { void conf.load(); onChange(); }} />}
      {me.can.configure && <ImportCard />}
      {me.can.configure && <History />}
    </>
  );
}

const saveArea = (id: string | null, a: Omit<Area, "id" | "nextRunAt">) =>
  call(id ? `areas/${id}` : "areas", { name: a.name, city: a.city, state: a.state, country: a.country, district: a.district, pinCodes: a.pinCodes, lat: a.lat, lng: a.lng, radiusKm: a.radiusKm, enabled: a.enabled, priority: a.priority, frequency: a.frequency, hourIst: a.hourIst }, id ? "PUT" : "POST");

function AreaForm({ area, onClose, onSaved }: { area: Area | null; onClose: () => void; onSaved: () => void }) {
  const act = useAction();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const t = (k: string) => String(d.get(k) ?? "").trim();
    void act.run(async () => {
      await saveArea(area?.id ?? null, { name: t("name"), city: t("city"), state: t("state"), country: area?.country ?? "IN", district: t("district") || null, pinCodes: t("pinCodes").split(/[\s,]+/).filter(Boolean), lat: Number(t("lat")), lng: Number(t("lng")), radiusKm: Number(t("radiusKm")), enabled: d.get("enabled") === "on", priority: Number(t("priority")), frequency: t("frequency"), hourIst: Number(t("hourIst")) });
      onSaved();
    });
  };
  return (
    <form className={c.form} onSubmit={submit}>
      <label className={c.field}>Area name<input name="name" required maxLength={120} defaultValue={area?.name} /></label>
      <label className={c.field}>City<input name="city" required maxLength={80} defaultValue={area?.city} /></label>
      <label className={c.field}>State<input name="state" required maxLength={80} defaultValue={area?.state} /></label>
      <label className={c.field}>District<input name="district" maxLength={80} defaultValue={area?.district ?? ""} /></label>
      <label className={c.field}>Centre: latitude<input name="lat" type="number" step="any" min={-90} max={90} required defaultValue={area?.lat} /></label>
      <label className={c.field}>Centre: longitude<input name="lng" type="number" step="any" min={-180} max={180} required defaultValue={area?.lng} /></label>
      <label className={c.field}>Radius in km<input name="radiusKm" type="number" step="any" min={1} max={50} required defaultValue={area?.radiusKm ?? 10} /></label>
      <label className={c.field}>PIN codes<input name="pinCodes" maxLength={400} defaultValue={area?.pinCodes.join(", ")} /></label>
      <label className={c.field}>How often<select name="frequency" defaultValue={area?.frequency ?? "DAILY"}>{LEAD_FREQUENCIES.map((f) => <option key={f} value={f}>{{ HOURLY: "Every hour", DAILY: "Every day", WEEKLY: "Every Monday", MANUAL: "Only by hand" }[f]}</option>)}</select></label>
      <label className={c.field}>Hour (India time)<input name="hourIst" type="number" min={0} max={23} required defaultValue={area?.hourIst ?? 6} /></label>
      <label className={c.field}>Order (1 is first)<input name="priority" type="number" min={1} max={100} required defaultValue={area?.priority ?? 50} /></label>
      <label className={c.check}><input name="enabled" type="checkbox" defaultChecked={area?.enabled ?? true} /> Turned on</label>
      <div className={ui.rowWrap}><button type="submit" className={btnMain} disabled={act.busy}>Save area</button><button type="button" className={btn} onClick={onClose}>Cancel</button></div>
      {act.view}
    </form>
  );
}

function Settings({ value, sources, ai, can, onSaved }: { value: LeadSettings; sources: SourceRow[]; ai: { on: boolean; note: string }; can: boolean; onSaved: () => void }) {
  const [v, setV] = useState(value);
  const act = useAction();
  const number = (k: "dailyTargetPerCity" | "minScore" | "aiMaxPerRun" | "dailyBudgetUsd" | "monthlyBudgetUsd" | "signalRetentionDays" | "rejectedRetentionDays", label: string, min: number, max: number, hint?: string) => (
    <label className={c.field}>{label}<input type="number" step={k.endsWith("Usd") ? "0.01" : 1} min={min} max={max} disabled={!can} value={v[k]} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })} />{hint && <small>{hint}</small>}</label>
  );
  const setSource = (name: keyof LeadSettings["sources"], patch: Partial<LeadSettings["sources"]["OSM"]>) => setV({ ...v, sources: { ...v.sources, [name]: { ...v.sources[name], ...patch } } });
  return (
    <Card title="Sources and settings">
      <Table empty="" head={["Source", "Cost", "Connected", "Use it", "Requests a day"]} rows={sources.map((x) => {
        const name = x.source as keyof LeadSettings["sources"];
        const own = v.sources[name];
        return [
          <span key="n">{x.label}<span className={s.sub}>{x.note}</span>{!x.connected && x.needs && <span className={s.sub}>Needs on the server: {x.needs}</span>}</span>,
          COST[x.cost] ?? x.cost,
          x.connected ? <span key="c" className={`${ui.badge} ${ui.badgeOk}`}>Ready</span> : <span key="c" className={`${ui.badge} ${ui.badgeNeutral}`}>Not connected</span>,
          own ? <input key="e" type="checkbox" aria-label={`Use ${x.label}`} disabled={!can || (!x.connected && !own.enabled)} checked={own.enabled} onChange={(e) => setSource(name, { enabled: e.target.checked })} /> : x.kind === "INBOUND" ? (x.enabled ? "Receiving" : "Off on the server") : "By hand",
          own ? <input key="r" className={c.input} type="number" min={0} max={10000} aria-label={`${x.label}: requests a day`} disabled={!can} value={own.dailyRequests} onChange={(e) => setSource(name, { dailyRequests: Number(e.target.value) })} /> : "—",
        ];
      })} />
      <form className={c.form} onSubmit={(e) => { e.preventDefault(); void act.run(async () => { await call("settings", v, "PUT"); onSaved(); return "Saved."; }); }}>
        {number("dailyTargetPerCity", "Aim per city and day", 1, 1000, "An aim only")}
        {number("minScore", "Qualified from score", 0, 100)}
        {number("dailyBudgetUsd", "Spending limit a day, US$", 0, 100, "0 = no paid call is ever made")}
        {number("monthlyBudgetUsd", "Spending limit a month, US$", 0, 1000)}
        {number("signalRetentionDays", "Keep posts for days", 7, 365, "YouTube, Instagram, Reddit: 30 at most")}
        {number("rejectedRetentionDays", "Keep rejected leads for days", 30, 730)}
        <fieldset className={s.group}><legend>Business types</legend>{(Object.keys(LEAD_BUSINESS_CATEGORIES) as LeadBusinessCategory[]).map((k) => <label key={k} className={c.check}><input type="checkbox" disabled={!can} checked={v.categories.includes(k)} onChange={(e) => setV({ ...v, categories: e.target.checked ? [...v.categories, k] : v.categories.filter((x) => x !== k) })} /> {LEAD_BUSINESS_CATEGORIES[k]}</label>)}</fieldset>
        <fieldset className={s.group}><legend>Languages to search</legend>{(["en", "hi", "hinglish"] as const).map((k) => <label key={k} className={c.check}><input type="checkbox" disabled={!can} checked={v.languages.includes(k)} onChange={(e) => setV({ ...v, languages: e.target.checked ? [...v.languages, k] : v.languages.filter((x) => x !== k) })} /> {{ en: "English", hi: "Hindi", hinglish: "Hinglish" }[k]}</label>)}</fieldset>
        <fieldset className={s.group}><legend>IRISH AI</legend><label className={c.check}><input type="checkbox" disabled={!can} checked={v.aiEnabled} onChange={(e) => setV({ ...v, aiEnabled: e.target.checked })} /> Read unclear posts with AI</label><small>{ai.note}</small>{number("aiMaxPerRun", "Posts per run at most", 0, 500)}</fieldset>
        {can && <button type="submit" className={btnMain} disabled={act.busy || !v.categories.length || !v.languages.length}>Save settings</button>}
      </form>
      {act.view}
    </Card>
  );
}

function ImportCard() {
  const act = useAction();
  return (
    <Card title="Import a list">
      <p className={ui.hint}>A .csv or .xlsx file from an association, supplier, franchise or your own field team. The first row needs a “Salon name” column; Phone, Owner name, City, Address, Latitude and Longitude are read when present.</p>
      <form className={c.form} onSubmit={(e) => {
        e.preventDefault();
        const el = e.currentTarget;
        const body = new FormData(el);
        for (const k of ["sourceUrl", "city"]) if (!body.get(k)) body.delete(k);
        void act.run(async () => {
          const r = await apiFetch<{ found: number; created: number; duplicates: number; existingSalons: number; rejected: number }>(`${API}/import`, { method: "POST", body });
          el.reset();
          return `${r.created} new leads, ${r.duplicates} already known, ${r.existingSalons} already on FastQue, ${r.rejected} rows not usable.`;
        });
      }}>
        <label className={c.field}>File<input name="file" type="file" accept=".csv,.xlsx" required /></label>
        <label className={c.field}>Whose list is it?<input name="sourceName" required maxLength={120} /></label>
        <label className={c.field}>Link, if any<input name="sourceUrl" type="url" maxLength={500} /></label>
        <label className={c.field}>City for all rows<input name="city" maxLength={80} /></label>
        <label className={c.check}><input name="mayUse" value="true" type="checkbox" required /> FastQue may use this list for sales</label>
        <button type="submit" className={btn} disabled={act.busy}>Import</button>
      </form>
      {act.view}
    </Card>
  );
}

function History() {
  const { data, error } = useLead<Array<{ id: string; summary: string; createdAt: string }>>("history");
  return <Card title="Who changed what"><Problem text={error} />{data && <Table empty="Nothing yet." head={["When", "What"]} rows={data.slice(0, 30).map((x) => [when(x.createdAt), x.summary])} />}</Card>;
}

// ---------- Keywords ----------

interface Keyword {
  id: string; phrase: string; category: LeadKeywordCategory; language: string; status: string; origin: string; reason: string | null; lastSearchedAt: string | null; posts: number; dismissed: number; leads: number; qualified: number; onboarded: number;
}
export function KeywordsTab({ me }: { me: LeadMeDto }) {
  const { data, error, load } = useLead<Keyword[]>("keywords");
  const act = useAction();
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const set = (k: Keyword, status: string) => act.run(async () => { await call(`keywords/${k.id}`, { status }, "PUT"); await load(); });
  if (!data) return error ? <Problem text={error} /> : <Loading />;
  const suggested = data.filter((k) => k.status === "SUGGESTED");
  const rows = data.filter((k) => k.status !== "SUGGESTED" && (!cat || k.category === cat) && (!q || k.phrase.includes(q.toLowerCase())));
  return (
    <>
      <Card title={`Suggested phrases (${suggested.length})`}>
        <p className={ui.hint}>Phrases the agent keeps seeing in useful posts. It uses one only after you approve it.</p>
        <Table empty="No suggestions yet. They come from useful posts." head={["Phrase", "Why", ""]} rows={suggested.map((k) => [k.phrase, k.reason, me.can.configure ? <span key="a" className={ui.rowWrap}><button type="button" className={btnMain} disabled={act.busy} onClick={() => void set(k, "ACTIVE")}>Approve</button><button type="button" className={btn} disabled={act.busy} onClick={() => void set(k, "REJECTED")}>Reject</button></span> : null])} />
      </Card>
      <Card title={`Keyword library (${num(data.filter((k) => k.status === "ACTIVE").length)} in use)`}>
        {me.can.configure && (
          <form className={c.form} onSubmit={(e) => { e.preventDefault(); const el = e.currentTarget; const d = new FormData(el); void act.run(async () => { const r = await call<{ added: number; skipped: number }>("keywords", { phrases: String(d.get("phrases")).split("\n").map((x) => x.trim()).filter(Boolean), category: d.get("category") }); el.reset(); await load(); return `${r.added} added${r.skipped ? `, ${r.skipped} were already there` : ""}.`; }); }}>
            <label className={c.field}>New phrases, one per line<textarea name="phrases" rows={2} required /></label>
            <label className={c.field}>Group<select name="category">{Object.entries(LEAD_KEYWORD_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <button type="submit" className={btn} disabled={act.busy}>Add</button>
          </form>
        )}
        {act.view}
        <div className={s.filters}>
          <label className={c.field}>Search<input value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <label className={c.field}>Group<select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All</option>{Object.entries(LEAD_KEYWORD_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </div>
        <Table empty="No phrase matches." head={["Phrase", "Group", "Posts", "Not useful", "Leads", "Qualified", "Onboarded", ""]} rows={rows.slice(0, all ? undefined : 50).map((k) => [<span key="p">{k.phrase}{k.status !== "ACTIVE" && <span className={s.sub}>{words(k.status)}</span>}</span>, LEAD_KEYWORD_CATEGORIES[k.category], k.posts, k.dismissed, k.leads, k.qualified, k.onboarded, me.can.configure ? <button key="b" type="button" className={btn} disabled={act.busy} onClick={() => void set(k, k.status === "ACTIVE" ? "DISABLED" : "ACTIVE")}>{k.status === "ACTIVE" ? "Turn off" : "Turn on"}</button> : null])} />
        {!all && rows.length > 50 && <button type="button" className={btn} onClick={() => setAll(true)}>Show all {rows.length}</button>}
      </Card>
    </>
  );
}

// ---------- Enquiries and ads ----------

interface AdRow {
  source: string; campaign: string | null; name: string | null; impressions: number | null; clicks: number | null; spend: number | null; currency: string | null; forms: number; leads: number; qualified: number; onboarded: number; costPerLead: number | null; costPerQualified: number | null;
}
export function AdsTab() {
  const { data, error } = useLead<{ status: Record<string, { on: boolean; missing: string[] }>; rows: AdRow[] }>("campaigns");
  if (!data) return error ? <Problem text={error} /> : <Loading />;
  const n = (x: number | null) => (x == null ? "Not known" : num(x));
  const money = (x: number | null, cur: string | null) => (x == null ? "Not known" : `${cur ?? ""} ${num(x)}`);
  const NAMES: Record<string, string> = { ENQUIRY: "FastQue enquiry form", META_LEAD_ADS: "Facebook and Instagram lead ads", GOOGLE_LEAD_FORM: "Google Ads lead form", META_AD_REPORT: "Meta ad figures (views, clicks, spend)" };
  return (
    <>
      <Card title="Connections">
        <Table empty="" head={["What", "State", "Still needed on the server"]} rows={Object.entries(data.status).map(([k, v]) => [NAMES[k] ?? k, <span key="s" className={`${ui.badge} ${v.on ? ui.badgeOk : ui.badgeNeutral}`}>{v.on ? "On" : "Not connected"}</span>, v.on ? "—" : v.missing.join(", ") || "Switch it on"])} />
        <p className={ui.hint}>FastQue only receives forms and reads figures here. It cannot start, change or pay for an ad.</p>
      </Card>
      <Card title="Campaigns, last 90 days">
        <Table empty="No enquiry or ad form has arrived yet." head={["Campaign", "Views", "Clicks", "Spend", "Forms", "Leads", "Qualified", "Onboarded", "Cost per lead", "Cost per qualified"]} rows={data.rows.map((r) => [<span key="n">{r.name ?? r.campaign ?? "No campaign"}<span className={s.sub}>{sourceLabel(r.source)}</span></span>, n(r.impressions), n(r.clicks), money(r.spend, r.currency), r.forms, r.leads, r.qualified, r.onboarded, money(r.costPerLead, r.currency), money(r.costPerQualified, r.currency)])} />
      </Card>
    </>
  );
}

// ---------- Results and scoring ----------

interface Group {
  name: string;
  total: number;
  useful: number;
  notUseful: number;
}
interface Model {
  version: number; weights: LeadScoreWeights; note: string; status: string; createdAt: string; evaluation: { candidate?: { auc: number | null; positives: number; negatives: number } } | null;
}
interface Quality {
  outcomes: number; usefulPercent: number | null; ownerCorrectPercent: number | null; contactCorrectPercent: number | null; onboardedPercent: number | null; byOutcome: Group[]; bySource: Group[]; byCity: Group[]; byIntent: Group[]; models: Model[];
}
export function ResultsTab({ me }: { me: LeadMeDto }) {
  const { data: d, error, load } = useLead<Quality>("quality");
  const act = useAction();
  const active = d?.models.find((m) => m.status === "ACTIVE");
  const [w, setW] = useState<LeadScoreWeights | null>(null);
  if (!d) return error ? <Problem text={error} /> : <Loading />;
  const weights = w ?? active?.weights;
  const total = weights ? Object.values(weights).reduce((a, b) => a + b, 0) : 0;
  const pc = (n: number | null) => (n == null ? "No results yet" : `${n}%`);
  const group = (title: string, rows: Group[]) => <div><h3 className={ui.cardTitle}>{title}</h3><Table empty="No results yet." head={["", "Results", "Useful", "Not useful"]} rows={rows.map((g) => [title === "By result" ? (LEAD_OUTCOMES[g.name as LeadOutcome] ?? g.name) : g.name, g.total, g.useful, g.notUseful])} /></div>;
  const use = (version: number) => act.run(async () => {
    const go = (acceptUntested: boolean) => call<{ rescored: number }>(`scoring/${version}/activate`, acceptUntested ? { acceptUntested } : {});
    let r;
    try {
      r = await go(false);
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== "LEAD_INTEL_UNTESTED" || !window.confirm(`${e.message}\n\nUse version ${version} without a test?`)) throw e;
      r = await go(true);
    }
    await load();
    return `Version ${version} is in use. ${num(r.rescored)} leads were scored again.`;
  });
  return (
    <>
      <Card title="What sales found out">
        <div className={ui.statGrid}>
          <Stat label="Leads with a result" value={num(d.outcomes)} />
          <Stat label="Useful" value={pc(d.usefulPercent)} />
          <Stat label="Owner was right" value={pc(d.ownerCorrectPercent)} />
          <Stat label="Contact was right" value={pc(d.contactCorrectPercent)} />
          <Stat label="Onboarded" value={pc(d.onboardedPercent)} />
        </div>
        <p className={ui.hint}>From the results your team enters and from the CRM. These are the only measure of real accuracy.</p>
        <div className={s.two}>{group("By result", d.byOutcome)}{group("By source", d.bySource)}{group("By city", d.byCity)}{group("By intent", d.byIntent)}</div>
      </Card>
      <Card title="Scoring versions">
        {act.view}
        <Table empty="" head={["Version", "Weights", "Test on real results", "State", ""]} rows={d.models.map((m) => [<span key="v">{m.version}<span className={s.sub}>{m.note}</span></span>, LEAD_SCORE_DIMENSION_KEYS.map((k) => m.weights[k]).join(" / "), m.evaluation?.candidate ? (m.evaluation.candidate.auc == null ? `Too few results (${m.evaluation.candidate.positives} useful, ${m.evaluation.candidate.negatives} not)` : `${Math.round(m.evaluation.candidate.auc * 100)}% of pairs in the right order`) : "—", words(m.status), me.can.configure && m.status !== "ACTIVE" ? <button key="u" type="button" className={btn} disabled={act.busy} onClick={() => void use(m.version)}>Use this version</button> : null])} />
        {me.can.configure && weights && (
          <form className={c.form} onSubmit={(e) => { e.preventDefault(); const note = String(new FormData(e.currentTarget).get("note")).trim(); void act.run(async () => { const r = await call<{ version: number }>("scoring", { weights, note }); setW(null); await load(); return `Version ${r.version} was saved. It is not in use yet.`; }); }}>
            {LEAD_SCORE_DIMENSION_KEYS.map((k) => <label key={k} className={c.field}>{LEAD_SCORE_DIMENSIONS[k]}<input type="number" min={0} max={100} value={weights[k]} onChange={(e) => setW({ ...weights, [k]: Number(e.target.value) })} /></label>)}
            <label className={c.field}>What changed<input name="note" required maxLength={200} /></label>
            <button type="submit" className={btn} disabled={act.busy || total !== 100}>{total === 100 ? "Save as a new version" : `Adds up to ${total}, must be 100`}</button>
          </form>
        )}
      </Card>
    </>
  );
}

// ---------- Monitoring ----------

interface Task {
  id: string; source: string; status: string; attempts: number; counts: Record<string, number>; note: string | null; nextAttemptAt: string; area: { name: string } | null;
}
interface Run {
  id: string; trigger: string; status: string; startedAt: string; finishedAt: string | null; tasks: Task[];
}
interface Monitor {
  running: Run | null; lastSuccessAt: string | null; next: { name: string; nextRunAt: string } | null; schedulerOn: boolean; runs: Run[];
  sources: Array<{ source: string; label: string; found: number; accepted: number; rejected: number; duplicates: number; requests: number; megabytes: number; costUsd: number; failures: number; rateLimited: number }>;
  ai: { calls: number; inputTokens: number; outputTokens: number; costUsd: number };
  spending: { todayUsd: number; monthUsd: number; dailyLimitUsd: number; monthlyLimitUsd: number };
}
const COUNT: Record<string, string> = { found: "found", created: "new", updated: "updated", duplicates: "joined", toReview: "to check", existingSalons: "already on FastQue", inCrm: "in the CRM", closed: "closed", rejected: "left out", blocked: "asked us not to read", unreachable: "not reachable", owners: "owner names", outcomes: "sales results", phrases: "new phrases", deleted: "deleted by age" };
const counts = (x: Record<string, number>) => Object.entries(x).filter(([k, v]) => v && COUNT[k]).map(([k, v]) => `${num(v)} ${COUNT[k]}`).join(", ") || "—";

function RunView({ r, me, act, reload }: { r: Run; me: LeadMeDto; act: ReturnType<typeof useAction>; reload: () => Promise<void> }) {
  return <Table empty="" head={["Step", "State", "Result", ""]} rows={r.tasks.map((t) => [`${sourceLabel(t.source)}${t.area ? `, ${t.area.name}` : ""}`, <State key="s" s={t.status} />, <span key="c">{counts(t.counts)}{t.note && <span className={s.sub}>{t.note}{t.status === "RETRY" ? `. Next try ${when(t.nextAttemptAt)}` : ""}</span>}</span>, me.can.manage && t.status === "FAILED" ? <button key="r" type="button" className={btn} disabled={act.busy} onClick={() => void act.run(async () => { await call(`tasks/${t.id}/retry`); await reload(); return "Trying again."; })}>Try again</button> : null])} />;
}

export function MonitoringTab({ me }: { me: LeadMeDto }) {
  const { data: d, error, load } = useLead<Monitor>("monitoring");
  const act = useAction();
  const [open, setOpen] = useState<string | null>(null);
  const running = !!d?.running;
  // Refresh only while something is running and somebody is looking.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 5000);
    return () => clearInterval(t);
  }, [running, load]);
  if (!d) return error ? <Problem text={error} /> : <Loading />;
  return (
    <>
      <Card title="Now" action={d.running ? me.can.manage && <button type="button" className={btnBad} disabled={act.busy} onClick={() => void act.run(async () => { await call(`runs/${d.running!.id}/cancel`); await load(); return "Cancelled."; })}>Cancel the run</button> : <button type="button" className={btn} onClick={() => void load()}>Refresh</button>}>
        {act.view}
        {d.running ? <><p>Running since {when(d.running.startedAt)}.</p><RunView r={d.running} me={me} act={act} reload={load} /></> : <p>Nothing is running.</p>}
        <div className={ui.statGrid}>
          <Stat label="Last complete run" value={when(d.lastSuccessAt)} />
          <Stat label="Next run" value={d.next ? when(d.next.nextRunAt) : "Not planned"} hint={d.next?.name ?? (d.schedulerOn ? undefined : "Automatic runs are off on the server")} />
          <Stat label="Spent today" value={usd(d.spending.todayUsd)} hint={`Limit ${usd(d.spending.dailyLimitUsd)}`} />
          <Stat label="Spent this month" value={usd(d.spending.monthUsd)} hint={`Limit ${usd(d.spending.monthlyLimitUsd)}`} />
          <Stat label="IRISH AI calls, 30 days" value={num(d.ai.calls)} hint={`${num(d.ai.inputTokens + d.ai.outputTokens)} tokens, ${usd(d.ai.costUsd)}`} />
        </div>
      </Card>
      <Card title="Sources, last 30 days">
        <Table empty="No run yet." head={["Source", "Found", "New", "Left out", "Joined", "Requests", "Data", "Failures", "Asked to slow down", "Cost"]} rows={d.sources.map((x) => [x.label, num(x.found), num(x.accepted), num(x.rejected), num(x.duplicates), num(x.requests), `${x.megabytes} MB`, x.failures, x.rateLimited, usd(x.costUsd)])} />
      </Card>
      <Card title="Runs">
        <Table empty="No run yet." head={["Started", "By", "State", "New leads", "Took", ""]} rows={d.runs.map((r) => [when(r.startedAt), r.trigger === "SCHEDULE" ? "Timer" : "A person", <State key="s" s={r.status} />, num(r.tasks.reduce((n, t) => n + (t.counts.created ?? 0), 0)), r.finishedAt ? `${Math.max(1, Math.round((new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime()) / 1000))} s` : "—", <button key="o" type="button" className={btn} aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? "Hide steps" : "Steps"}</button>])} />
        {d.runs.filter((r) => r.id === open).map((r) => <RunView key={r.id} r={r} me={me} act={act} reload={load} />)}
      </Card>
    </>
  );
}
