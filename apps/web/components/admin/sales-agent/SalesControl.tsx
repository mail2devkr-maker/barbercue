"use client";

import { useState, type FormEvent } from "react";
import { SALES_CHANNELS, SALES_FACTORS, SALES_FACTOR_KEYS, SALES_FEATURES, SALES_FEATURE_KEYS, SALES_MODES, SALES_MODE_KEYS, type SalesChannel, type SalesMode, type SalesSettings } from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, Table, btn, btnMain, num, useAction, when, words } from "../lead-intel/lead-ui";
import { send, useSales, type SalesMe } from "./sales-ui";

interface Health {
  channels: Array<{ channel: SalesChannel; configured: boolean; missing: string[]; note: string }>; whatsapp: { quality: string | null; name: string | null; lastMessageAt: string | null }; model: { on: boolean; fast: string | null; strong: string | null; paused: boolean; rewrite: boolean };
  checks: Array<{ key: string; ok: boolean; text: string }>; jobs: { pending: number; dead: Array<{ id: string; kind: string; attempts: number; lastError: string | null; createdAt: string }> }; failedToday: number;
}

export function SalesControl({ me, onChange }: { me: SalesMe; onChange: () => void }) {
  const conf = useSales<{ settings: SalesSettings }>("settings");
  const health = useSales<Health>("health");
  const events = useSales<Array<{ id: string; type: string; summary: string; createdAt: string }>>("events");
  const act = useAction();
  const mode = (m: SalesMode) => act.run(async () => {
    if (m !== "SIMULATION" && !window.confirm(`${SALES_MODES[m]}. Real salon owners can then get messages. Continue?`)) return;
    await send("mode", { mode: m });
    onChange();
    void events.load();
    return `${SALES_MODES[m]}.`;
  });
  const h = health.data;
  return (
    <>
      <Card title="Mode">
        <div className={ui.rowWrap} role="group" aria-label="Mode">
          {SALES_MODE_KEYS.map((m) => <button key={m} type="button" style={{ whiteSpace: "normal", height: "auto", textAlign: "left" }} aria-pressed={me.mode === m} className={me.mode === m ? btnMain : btn} disabled={!me.can.configure || act.busy} onClick={() => { if (me.mode !== m) void mode(m); }}>{SALES_MODES[m]}</button>)}
        </div>
        {act.view}
        <Problem text={health.error} />
        {h && <><p className={ui.hint}>Before anything real can be sent:</p><ul className={s.list}>{h.checks.map((x) => <li key={x.key}>{x.ok ? "✓" : "✗"} <span className={x.ok ? undefined : ui.hint}>{x.text}</span></li>)}</ul></>}
      </Card>
      {conf.data ? <Settings key={JSON.stringify(conf.data.settings)} value={conf.data.settings} me={me} onSaved={() => { void conf.load(); void health.load(); void events.load(); onChange(); }} /> : conf.error ? <Problem text={conf.error} /> : <Loading />}
      {h && (
        <Card title="Connections">
          <Table empty="" head={["Channel", "State", "About"]} rows={[
            ...h.channels.map((x) => [words(x.channel), x.configured ? "Set up" : "Not set up", <span key="a">{x.note}{!x.configured && <span className={s.sub}>Missing: {x.missing.join(", ")}</span>}</span>]),
            ["AI model", h.model.on ? (h.model.paused ? "Paused after errors" : "On") : "Off", h.model.on ? `${h.model.fast}${h.model.strong ? `, harder cases: ${h.model.strong}` : ""}` : "The agent works with its fixed rules and the playbook"],
          ]} />
          <p className={ui.hint}>Last owner message: {when(h.whatsapp.lastMessageAt)}. Meta&apos;s rating of the number: {h.whatsapp.quality ? words(h.whatsapp.quality) : "not known"}. Failed today: {num(h.failedToday)}. Work waiting: {num(h.jobs.pending)}.</p>
          {h.jobs.dead.length > 0 && <Table empty="" head={["Gave up", "Problem", "Since", ""]} rows={h.jobs.dead.map((j) => [words(j.kind), j.lastError ?? "—", when(j.createdAt), me.can.configure ? <button key="r" type="button" className={btn} onClick={() => void act.run(async () => { await send(`jobs/${j.id}/retry`); await health.load(); })}>Try again</button> : null])} />}
        </Card>
      )}
      <Card title="History of changes"><Problem text={events.error} /><Table empty="Nothing yet." head={["When", "What"]} rows={(events.data ?? []).slice(0, 60).map((e) => [when(e.createdAt), e.summary])} /></Card>
    </>
  );
}

const NUMBERS: Array<[keyof SalesSettings, string, number, number]> = [
  ["minLeadScore", "Lowest lead score to take", 0, 100], ["dailyNewLeads", "New leads per day", 0, 1000], ["dailyFirstMessages", "First messages and follow-ups per day", 0, 1000], ["maxAttempts", "Tries per owner", 1, 6], ["minHoursBetween", "Hours between tries", 12, 720], ["maxRepliesPerDay", "Answers per owner per day", 3, 60],
  ["startHour", "Write from (hour, India)", 9, 20], ["endHour", "Write until", 10, 21], ["visitStartHour", "Visits from", 8, 20], ["visitEndHour", "Visits until", 9, 22], ["consentMonths", "Permission valid (months)", 1, 24], ["retentionDays", "Keep chats (days)", 30, 1095],
  ["dailyModelTokens", "AI model tokens per day", 0, 50_000_000], ["maxCallSeconds", "Longest call (seconds)", 30, 900], ["maxDailyCalls", "Calls per day", 0, 1000],
];
const MONEY: Array<[keyof SalesSettings, string]> = [["dailyBudgetUsd", "Limit per day, US$"], ["monthlyBudgetUsd", "Limit per month, US$"], ["maxCostPerQualifiedUsd", "Highest cost per sales-ready lead, US$ (0: no limit)"], ["maxCostPerOnboardingUsd", "Highest cost per salon on FastQue, US$ (0: no limit)"]];

function Settings({ value, me, onSaved }: { value: SalesSettings; me: SalesMe; onSaved: () => void }) {
  const act = useAction();
  const [features, setFeatures] = useState(value.features);
  const can = me.can.configure;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const n = (k: string) => Number(d.get(k));
    void act.run(async () => {
      const price = String(d.get("whatsappMarketingUsd") ?? "").trim();
      await send("settings", {
        ...value, features, ...Object.fromEntries([...NUMBERS, ...MONEY].map(([k]) => [k, n(k)])), whatsappMarketingUsd: price ? Number(price) : null,
        followUpDays: String(d.get("followUpDays")).split(",").map((x) => Number(x.trim())).filter((x) => x > 0), pausedCities: String(d.get("pausedCities")).split(",").map((x) => x.trim()).filter(Boolean),
        channels: Object.fromEntries(SALES_CHANNELS.map((x) => [x, { dailyMessages: n(`${x}.m`), dailyBudgetUsd: n(`${x}.b`) }])),
        weights: Object.fromEntries(SALES_FACTOR_KEYS.map((k) => [k, n(`w.${k}`)])),
        assignment: { ...value.assignment, maxOpenPerEmployee: n("open"), maxKm: n("km"), useLiveLocation: d.get("live") === "on" },
      }, "PUT");
      onSaved();
    });
  };
  const box = (name: string, label: string, v: number | null, min: number, max: number, step?: string) => <label key={name} className={c.field}>{label}<input type="number" name={name} min={min} max={max} step={step} defaultValue={v ?? ""} readOnly={!can} required={v !== null || name !== "whatsappMarketingUsd"} /></label>;
  return (
    <form onSubmit={submit}>
      <Card title="Switches and limits" action={can ? <button className={btnMain} disabled={act.busy}>Save</button> : undefined}>
        {act.view}
        <p className={ui.hint}>A switch takes effect at the next message, also for messages already waiting. Always on, without a switch: {me.alwaysOn.join(", ")}.</p>
        <div className={s.filters}>
          <fieldset className={s.group} disabled={!can}><legend>What the agent may do</legend>
            {SALES_FEATURE_KEYS.map((k) => <label key={k}><input type="checkbox" role="switch" checked={features[k]} onChange={(e) => setFeatures((x) => ({ ...x, [k]: e.target.checked }))} /> {SALES_FEATURES[k].label}</label>)}
          </fieldset>
          <label className={c.field} style={{ gridColumn: "1 / -1" }}>Stop outreach in these cities, with commas<input name="pausedCities" defaultValue={value.pausedCities.join(", ")} readOnly={!can} /></label>
          {MONEY.map(([k, label]) => box(k, label, value[k] as number, 0, 10_000, "0.01"))}
          {box("whatsappMarketingUsd", "Meta's price per marketing message, US$", value.whatsappMarketingUsd, 0, 5, "0.0001")}
          {NUMBERS.map(([k, label, min, max]) => box(k, label, value[k] as number, min, max))}
          <label className={c.field}>Days until each follow-up<input name="followUpDays" defaultValue={value.followUpDays.join(", ")} readOnly={!can} pattern="[0-9, ]*" /></label>
          {box("open", "Open leads per salesperson", value.assignment.maxOpenPerEmployee, 1, 200)}
          {box("km", "Farthest visit (km)", value.assignment.maxKm, 1, 500)}
          <fieldset className={s.group} disabled={!can}><legend>Choosing a salesperson</legend><label><input type="checkbox" name="live" defaultChecked={value.assignment.useLiveLocation} /> Use the place of salespeople who are on a running shift</label><small>Read only at that moment and not stored. Otherwise the territory decides.</small></fieldset>
          <fieldset className={s.group} disabled={!can}><legend>Per channel and day</legend>{SALES_CHANNELS.map((x) => <span key={x} className={ui.rowWrap}>{box(`${x}.m`, `${words(x)}: messages`, value.channels[x].dailyMessages, 0, 5000)}{box(`${x}.b`, "US$", value.channels[x].dailyBudgetUsd, 0, 10_000, "0.01")}</span>)}</fieldset>
          <fieldset className={s.group} disabled={!can}><legend>Points (together 100)</legend>{SALES_FACTOR_KEYS.map((k) => box(`w.${k}`, SALES_FACTORS[k].label, value.weights[k], 0, 100))}</fieldset>
        </div>
      </Card>
    </form>
  );
}
