"use client";

import { useState, type FormEvent } from "react";
import { MKT_FEATURES, MKT_FEATURE_KEYS, MKT_LANGUAGES, MKT_LANGUAGE_NAMES, MKT_MODES, MKT_PILLARS, MKT_PILLAR_KEYS, MKT_PLATFORMS, MKT_PLATFORM_KEYS, MKT_TIERS, mktSettingsSchema, type MktLanguage, type MktMode, type MktPillar, type MktSettings } from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, Table, btn, btnMain, num, useAction, usd, when, words } from "../lead-intel/lead-ui";
import { Field, send, useMkt, type MktMe } from "./marketing-ui";
import m from "./marketing.module.css";

interface Conf {
  settings: MktSettings; mode: MktMode; stopped: boolean;
  platforms: Array<{ key: string; label: string; on: boolean; problem: string | null }>; services: Array<{ name: string; ok: boolean; text: string }>;
  checks: Array<{ key: string; ok: boolean; text: string }>; dead: Array<{ id: string; kind: string; lastError: string | null; createdAt: string }>;
  spent: { todayUsd: number; monthUsd: number; tokensToday: number; adsMonthUsd: number };
}
const MODES: MktMode[] = ["SIMULATION", "LIVE"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function MarketingControl({ me, onChange }: { me: MktMe; onChange: () => void }) {
  const { data: d, error, load } = useMkt<Conf>("settings");
  const act = useAction();
  if (!d) return error ? <Problem text={error} /> : <Loading />;
  const mode = (x: MktMode) => act.run(async () => {
    if (x === "LIVE" && !window.confirm("Go live? Approved posts in the calendar are then really published on the connected accounts.")) return;
    await send("mode", { mode: x });
    await load();
    onChange();
    return `${MKT_MODES[x]}.`;
  });
  return (
    <>
      <Card title="Mode">
        <div className={ui.rowWrap} role="group" aria-label="Mode">
          {MODES.map((x) => <button key={x} type="button" style={{ whiteSpace: "normal", height: "auto" }} aria-pressed={d.mode === x} className={d.mode === x ? btnMain : btn} disabled={!me.can.configure || act.busy || d.mode === x} onClick={() => void mode(x)}>{MKT_MODES[x]}</button>)}
        </div>
        {act.view}
        <p className={ui.hint}>Before anything real can be published:</p>
        <ul className={s.list}>{d.checks.map((x) => <li key={x.key}>{x.ok ? "✓" : "✗"} <span className={x.ok ? undefined : ui.hint}>{x.text}</span></li>)}</ul>
      </Card>
      <Settings key={JSON.stringify(d.settings)} v={d.settings} me={me} onSaved={() => { void load(); onChange(); }} />
      <Card title="Connections">
        <Table empty="" head={["Service", "State", "About"]} rows={[...d.services.map((x) => [x.name, x.ok ? "Ready" : "Not set up", x.text]), ...d.platforms.map((p) => [p.label, p.problem ? "Not set up" : p.on ? "Ready" : "Switched off", p.problem ?? (p.on ? "The keys are entered" : "Switch it on above")])]} />
        <p className={ui.hint}>&ldquo;Ready&rdquo; means the keys are entered. Only a first real post proves that a platform accepts them. Spent today {usd(d.spent.todayUsd)}, this month {usd(d.spent.monthUsd)}, adverts {usd(d.spent.adsMonthUsd)}; {num(d.spent.tokensToday)} model tokens today.</p>
      </Card>
      {d.dead.length > 0 && <Card title="Failed tasks"><Table empty="" head={["Task", "Problem", "Since", ""]} rows={d.dead.map((j) => [words(j.kind), j.lastError ?? "—", when(j.createdAt), me.can.manage ? <button key="r" type="button" className={btn} disabled={act.busy} onClick={() => void act.run(async () => { await send(`jobs/${j.id}/retry`); await load(); return "Tried again."; })}>Try again</button> : ""])} /></Card>}
    </>
  );
}

const NUMBERS: Array<[keyof MktSettings, string, number, number, string?]> = [
  ["ideasPerDay", "Ideas a day", 0, 100], ["shortlistPerDay", "Shortlisted a day", 0, 20], ["reelsPerDay", "Videos a day", 0, 10], ["graphicsPerDay", "Pictures a day", 0, 10], ["minScore", "Lowest score to pass", 50, 100], ["maxFixes", "Automatic corrections per video", 0, 5], ["experimentShare", "Share of experiments (%)", 0, 60], ["similarityLimit", "Too similar from (0.5 to 0.99)", 0.5, 0.99, "0.01"], ["retentionDays", "Keep comments and usage (days)", 30, 1095],
  ["dailyBudgetUsd", "AI services per day, US$", 0, 100_000, "0.01"], ["monthlyBudgetUsd", "AI services per month, US$", 0, 100_000, "0.01"], ["dailyModelTokens", "Model tokens a day", 0, 50_000_000], ["dailyImages", "AI pictures a day", 0, 200], ["dailyVideoSeconds", "AI video seconds a day", 0, 600], ["dailyNarrationUsd", "Paid voices per day, US$", 0, 100_000, "0.01"], ["adDailyUsd", "Adverts per day, US$", 0, 100_000, "0.01"], ["adMonthlyUsd", "Adverts per month, US$", 0, 100_000, "0.01"],
];
const PRICES: Array<[keyof MktSettings["prices"], string]> = [["imageUsd", "One AI picture, US$"], ["videoUsdPerSecond", "One second of AI video, US$"], ["narrationUsdPer1000Chars", "1,000 letters of paid voice, US$"], ["usdToInr", "Rupees for one US$"]];

function Settings({ v, me, onSaved }: { v: MktSettings; me: MktMe; onSaved: () => void }) {
  const act = useAction();
  const [features, setFeatures] = useState(v.features);
  const [mix, setMix] = useState(v.mix);
  const can = me.can.configure;
  const total = MKT_PILLAR_KEYS.reduce((n, k) => n + (mix[k] || 0), 0);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const n = (k: string) => Number(f.get(k));
    const list = (k: string) => String(f.get(k) ?? "").split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
    void act.run(async () => {
      const r = mktSettingsSchema.safeParse({
        ...v, features, mix, ...Object.fromEntries(NUMBERS.map(([k]) => [k, n(k)])), tier: f.get("tier"), languages: MKT_LANGUAGES.filter((k) => f.get(`lang.${k}`) === "on"), cities: list("cities"), trendFeeds: list("trendFeeds"), youtubeTopics: list("youtubeTopics"),
        week: DAYS.map((_, i) => f.get(`week.${i}`)), postHour: Object.fromEntries(MKT_PLATFORM_KEYS.map((k) => [k, n(`hour.${k}`)])), prices: Object.fromEntries(PRICES.map(([k]) => [k, String(f.get(`price.${k}`) ?? "").trim() ? n(`price.${k}`) : null])),
      });
      if (!r.success) return `Not saved. ${r.error.issues[0].message}`;
      if (!r.data.features.humanApproval && v.features.humanApproval && !window.confirm("Remove the approval by a person? Videos that pass the automatic review are then published without anyone looking at them.")) return;
      if (r.data.features.paidAds && !v.features.paidAds && !window.confirm("Allow paid adverts? Each one still needs an admin's approval and stays within your limits.")) return;
      await send("settings", r.data, "PUT");
      onSaved();
      return "Saved.";
    });
  };
  const box = (name: string, label: string, val: number | null, min: number, max: number, step?: string, optional = false) => <Field key={name} label={label}><input type="number" name={name} min={min} max={max} step={step} defaultValue={val ?? ""} readOnly={!can} required={!optional} /></Field>;
  return (
    <form onSubmit={submit}>
      <Card title="Switches and limits" action={can ? <button className={btnMain} disabled={act.busy}>Save</button> : undefined}>
        {act.view}
        <p className={ui.hint}>A switch works at once, also for tasks that already wait. Always on, without a switch: {me.alwaysOn.join(", ")}.</p>
        <fieldset className={s.group} disabled={!can}>
          <legend>What the agent may do</legend>
          <div className={m.switches} style={{ flexBasis: "100%" }}>{MKT_FEATURE_KEYS.map((k) => <label key={k} className={c.check}><input type="checkbox" role="switch" checked={features[k]} onChange={(e) => setFeatures((x) => ({ ...x, [k]: e.target.checked }))} /> {MKT_FEATURES[k].label}</label>)}</div>
        </fieldset>
        <div className={c.form}>
          <Field label="How videos are made"><select name="tier" defaultValue={v.tier} disabled={!can}>{Object.entries(MKT_TIERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <div className={ui.rowWrap}>{MKT_LANGUAGES.map((k) => <label key={k} className={c.check}><input type="checkbox" name={`lang.${k}`} disabled={!can} defaultChecked={v.languages.includes(k as MktLanguage)} /> {MKT_LANGUAGE_NAMES[k]}</label>)}</div>
          {NUMBERS.map(([k, l, a, b, st]) => box(k, l, v[k] as number, a, b, st))}
        </div>
        <fieldset className={s.group} disabled={!can}><legend>Mix of themes in % (now {total} of 100)</legend>{MKT_PILLAR_KEYS.map((k: MktPillar) => <label key={k} className={c.field}>{MKT_PILLARS[k].label}<input type="number" min={0} max={100} value={mix[k]} onChange={(e) => setMix((x) => ({ ...x, [k]: Number(e.target.value) }))} /></label>)}</fieldset>
        <fieldset className={s.group} disabled={!can} style={{ marginTop: 12 }}><legend>Theme of the day</legend>{DAYS.map((d, i) => <label key={d} className={c.field}>{d}<select name={`week.${i}`} defaultValue={v.week[i]}>{MKT_PILLAR_KEYS.map((k) => <option key={k} value={k}>{MKT_PILLARS[k].label}</option>)}</select></label>)}</fieldset>
        <fieldset className={s.group} disabled={!can} style={{ marginTop: 12 }}><legend>Hour of publishing (India)</legend>{MKT_PLATFORM_KEYS.map((k) => box(`hour.${k}`, MKT_PLATFORMS[k].label, v.postHour[k], 6, 23))}</fieldset>
        <fieldset className={s.group} disabled={!can} style={{ marginTop: 12 }}><legend>Prices of providers</legend>{PRICES.map(([k, l]) => box(`price.${k}`, l, v.prices[k], 0, 500, "any", true))}<small>Without a price nothing is bought from that provider, so the limits can always work.</small></fieldset>
        <div className={c.form}>
          <Field label="Cities" hint="With commas"><textarea name="cities" rows={3} defaultValue={v.cities.join(", ")} readOnly={!can} /></Field>
          <Field label="News feeds (RSS)" hint="One https link per line, only feeds whose terms allow it"><textarea name="trendFeeds" rows={3} defaultValue={v.trendFeeds.join("\n")} readOnly={!can} /></Field>
          <Field label="YouTube search topics" hint="One per line"><textarea name="youtubeTopics" rows={3} defaultValue={v.youtubeTopics.join("\n")} readOnly={!can} /></Field>
        </div>
      </Card>
    </form>
  );
}
