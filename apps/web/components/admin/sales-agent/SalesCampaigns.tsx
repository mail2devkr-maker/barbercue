"use client";

import { useState, type FormEvent } from "react";
import { LEAD_BUSINESS_CATEGORIES, SALES_LANGUAGES, type SalesLanguage } from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, Stat, Table, btn, btnBad, btnMain, day, num, useAction, words } from "../lead-intel/lead-ui";
import { LANGUAGE, dollars, percent, send, useSales, type SalesMe } from "./sales-ui";

interface Campaign { id: string; name: string; channel: string; status: string; statusReason: string | null; cities: string[]; language: SalesLanguage; dailyLimit: number; budgetUsd: number; startsAt: string; endsAt: string; _count?: { leads: number } }
interface Template { id: string; name: string; language: SalesLanguage; kind: "FIRST" | "FOLLOW_UP"; body: string; status: string; category: string }
interface Preview { campaign: Campaign; reach: number; withoutPermission: number; examples: Array<{ lead: string; city: string | null; text: string }>; problems: string[] }
interface Figures { campaign: Campaign; messages: number; delivered: number; read: number; failed: number; contacted: number; replied: number; interested: number; qualified: number; visits: number; onboarded: number; optedOut: number; costMicroUsd: number; byVariant: Array<{ template: string; contacted: number; replied: number; interested: number }> }
const list = (v: FormDataEntryValue | null) => String(v ?? "").split(",").map((x) => x.trim()).filter(Boolean);

export function SalesCampaigns({ me }: { me: SalesMe }) {
  const all = useSales<Campaign[]>("campaigns");
  const templates = useSales<Template[]>("templates");
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  return (
    <>
      <Card title="Campaigns" action={me.can.manage ? <button type="button" className={btn} onClick={() => setForm(!form)}>{form ? "Close" : "New campaign"}</button> : undefined}>
        <Problem text={all.error} />
        {form && <CampaignForm templates={templates.data ?? []} onSaved={(id) => { setForm(false); setOpen(id); void all.load(); }} />}
        {!all.data ? !all.error && <Loading /> : <Table empty="No campaign yet. A campaign writes only to owners who gave permission." head={["Name", "Status", "Where", "Dates", "Leads", ""]} rows={all.data.map((x) => [
          <span key="n">{x.name}<span className={s.sub}>{words(x.channel)} · {LANGUAGE[x.language]}</span></span>, <span key="s">{words(x.status)}{x.statusReason && <span className={s.sub}>{x.statusReason}</span>}</span>, x.cities.join(", ") || "All cities", `${day(x.startsAt)} to ${day(x.endsAt)}`, num(x._count?.leads ?? 0),
          <button key="o" type="button" className={btn} onClick={() => setOpen(open === x.id ? null : x.id)}>{open === x.id ? "Close" : "Open"}</button>,
        ])} />}
      </Card>
      {open && <One key={open} id={open} me={me} onChange={() => void all.load()} />}
      <Templates me={me} templates={templates} />
    </>
  );
}

function One({ id, me, onChange }: { id: string; me: SalesMe; onChange: () => void }) {
  const p = useSales<Preview>(`campaigns/${id}/preview`);
  const f = useSales<Figures>(`campaigns/${id}`);
  const act = useAction();
  const run = (action: string, done: string) => act.run(async () => { await send(`campaigns/${id}/action`, { action }); await Promise.all([p.load(), f.load()]); onChange(); return done; });
  if (!p.data || !f.data) return <Card title="Campaign"><Problem text={p.error ?? f.error} />{!p.error && !f.error && <Loading />}</Card>;
  const x = f.data;
  const st = x.campaign.status;
  return (
    <Card title={x.campaign.name} action={me.can.configure ? <span className={ui.rowWrap}>
      {st === "DRAFT" && <button type="button" className={btnMain} disabled={act.busy || p.data.problems.length > 0} onClick={() => window.confirm(me.mode === "SIMULATION" ? "Approve this campaign? In simulation nothing is sent." : `Approve? Up to ${p.data!.reach} real owners may get this message.`) && void run("approve", "Approved.")}>Approve</button>}
      {st === "RUNNING" && <button type="button" className={btnBad} disabled={act.busy} onClick={() => void run("pause", "Paused. Waiting messages are cancelled.")}>Pause</button>}
      {st === "PAUSED" && <button type="button" className={btnMain} disabled={act.busy} onClick={() => void run("resume", "Running again.")}>Resume</button>}
      {st !== "FINISHED" && <button type="button" className={btn} disabled={act.busy} onClick={() => window.confirm("End this campaign for good?") && void run("finish", "Ended.")}>End</button>}
    </span> : undefined}>
      {act.view}
      {p.data.problems.map((t) => <p key={t} className={s.warn}>{t}.</p>)}
      <div className={ui.statGrid}>
        <Stat label="Can be written to" value={num(p.data.reach)} hint={`${num(p.data.withoutPermission)} more match but gave no permission`} />
        <Stat label="Contacted" value={num(x.contacted)} hint={`${num(x.delivered)} of ${num(x.messages)} messages delivered, ${num(x.failed)} failed`} />
        <Stat label="Answered" value={num(x.replied)} hint={percent(x.replied, x.contacted)} />
        <Stat label="Interested" value={num(x.interested)} />
        <Stat label="Sales-ready" value={num(x.qualified)} />
        <Stat label="On FastQue" value={num(x.onboarded)} />
        <Stat label="Asked to stop" value={num(x.optedOut)} hint={percent(x.optedOut, x.contacted)} />
        <Stat label="Cost" value={dollars(x.costMicroUsd)} hint={`Limit US$${x.campaign.budgetUsd}`} />
      </div>
      {x.byVariant.length > 1 && <Table empty="" head={["Message", "Contacted", "Answered", "Interested"]} rows={x.byVariant.map((v) => [v.template, num(v.contacted), percent(v.replied, v.contacted), num(v.interested)])} />}
      {p.data.examples.length > 0 && <><h3 className={ui.cardTitle}>What the next owners would get</h3><ul className={s.list}>{p.data.examples.map((e, i) => <li key={i} className={s.item}><strong>{e.lead}</strong>{e.city && `, ${e.city}`}<p className={s.quote}>{e.text}</p></li>)}</ul></>}
    </Card>
  );
}

function CampaignForm({ templates, onSaved }: { templates: Template[]; onSaved: (id: string) => void }) {
  const act = useAction();
  const [language, setLanguage] = useState<SalesLanguage>("hinglish");
  const mine = templates.filter((t) => t.language === language);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    void act.run(async () => {
      const r = await send<Preview>("campaigns", {
        name: String(d.get("name")).trim(), channel: "WHATSAPP", cities: list(d.get("cities")), localities: list(d.get("localities")), categories: d.getAll("categories"), language, templates: d.getAll("first"), followUpTemplates: d.getAll("again"), dailyLimit: Number(d.get("daily")), budgetUsd: Number(d.get("budget")), monthlyBudgetUsd: Number(d.get("monthly")),
        startsAt: new Date(`${d.get("from")}T00:00:00+05:30`).toISOString(), endsAt: new Date(`${d.get("to")}T23:59:00+05:30`).toISOString(),
      });
      onSaved(r.campaign.id);
    });
  };
  const pick = (name: string, kind: Template["kind"], legend: string) => {
    const rows = mine.filter((t) => t.kind === kind);
    return <fieldset className={s.group}><legend>{legend}</legend>{rows.length ? rows.map((t) => <label key={t.id}><input type="checkbox" name={name} value={t.name} /> {t.name} ({words(t.status)})</label>) : <small>No template in this language yet. Add one below.</small>}</fieldset>;
  };
  return (
    <form onSubmit={submit} className={s.filters}>
      <label className={c.field}>Name<input name="name" required maxLength={120} /></label>
      <label className={c.field}>Language<select value={language} onChange={(e) => setLanguage(e.target.value as SalesLanguage)}>{SALES_LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE[l]}</option>)}</select></label>
      <label className={c.field}>Cities, with commas<input name="cities" placeholder="Empty: all" /></label>
      <label className={c.field}>Areas, with commas<input name="localities" placeholder="Empty: all" /></label>
      <label className={c.field}>First day<input type="date" name="from" required /></label>
      <label className={c.field}>Last day<input type="date" name="to" required /></label>
      <label className={c.field}>Messages per day<input type="number" name="daily" min={1} max={1000} defaultValue={10} required /></label>
      <label className={c.field}>Total budget, US$<input type="number" name="budget" min={0} step="0.01" required /></label>
      <label className={c.field}>Budget per month, US$<input type="number" name="monthly" min={0} step="0.01" required /></label>
      <fieldset className={s.group}><legend>Kinds of salon (none: all)</legend>{Object.entries(LEAD_BUSINESS_CATEGORIES).filter(([k]) => k !== "SUPPLIER" && k !== "OTHER").map(([k, v]) => <label key={k}><input type="checkbox" name="categories" value={k} /> {v}</label>)}</fieldset>
      {pick("first", "FIRST", "First message (two or more: A/B test, if switched on)")}
      {pick("again", "FOLLOW_UP", "Follow-ups, in this order")}
      <button className={btnMain} disabled={act.busy}>Save draft</button>
      {act.view}
    </form>
  );
}

function Templates({ me, templates }: { me: SalesMe; templates: { data: Template[] | null; error: string | null; load: () => Promise<void> } }) {
  const act = useAction();
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const d = new FormData(form);
    void act.run(async () => {
      await send("templates", { name: String(d.get("name")).trim(), language: d.get("language"), kind: d.get("kind"), body: String(d.get("body")).trim() });
      form.reset();
      await templates.load();
      return "Added. Now submit exactly the same name and text in WhatsApp Manager as a marketing template.";
    });
  };
  return (
    <Card title="WhatsApp templates" action={me.can.manage ? <button type="button" className={btn} disabled={act.busy} onClick={() => void act.run(async () => { await send("templates/sync"); await templates.load(); return "Checked with Meta."; })}>Check with Meta</button> : undefined}>
      <p className={ui.hint}>Meta has to approve the text of every first message and follow-up. Only approved marketing templates are ever sent.</p>
      {act.view}
      <Problem text={templates.error} />
      {!templates.data ? !templates.error && <Loading /> : <Table empty="No template yet." head={["Name", "Text", "Meta says"]} rows={templates.data.map((t) => [<span key="n">{t.name}<span className={s.sub}>{LANGUAGE[t.language]} · {t.kind === "FIRST" ? "First message" : "Follow-up"}</span></span>, t.body, words(t.status)])} />}
      {me.can.configure && (
        <details>
          <summary>Add a template</summary>
          <form onSubmit={add} className={s.filters} style={{ marginTop: 8 }}>
            <label className={c.field}>Name<input name="name" required pattern="[a-z0-9_]{3,100}" title="Small letters, digits and _" /></label>
            <label className={c.field}>Language<select name="language" defaultValue="hinglish">{SALES_LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE[l]}</option>)}</select></label>
            <label className={c.field}>Used as<select name="kind"><option value="FIRST">First message</option><option value="FOLLOW_UP">Follow-up</option></select></label>
            <label className={c.field} style={{ gridColumn: "1 / -1" }}>Text<textarea name="body" rows={4} required maxLength={1000} placeholder="Name FastQue, use {{1}} for the salon and {{2}} for the city, and say how to stop: STOP" /></label>
            <button className={btn} disabled={act.busy}>Add</button>
          </form>
        </details>
      )}
    </Card>
  );
}
