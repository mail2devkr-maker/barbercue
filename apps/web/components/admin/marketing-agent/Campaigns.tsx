"use client";

import { useState } from "react";
import { MKT_CITIES, MKT_CTAS, MKT_LANGUAGE_NAMES, MKT_PLATFORMS } from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, Table, btn, btnBad, btnMain, day, num, useAction, usd, words } from "../lead-intel/lead-ui";
import { Field, Many, Pick, fromLocal, localTime, send, useMkt, type MktMe } from "./marketing-ui";

interface Campaign { id: string; name: string; objective: string; status: string; startsAt: string; endsAt: string; budgetUsd: number; spentUsd: number; posts: number; published: number; ads: number; clicks: number; leads: number }
interface Ad { id: string; title: string | null; network: string; status: string; statusReason: string | null; dailyBudgetUsd: number; totalBudgetUsd: number; days: number; spentUsd: number; clicks: number; leads: number; link: string; problem: string | null; campaign: { name: string } }
interface Arm { id: string; title: string | null; views: number; hits: number }
interface Experiment { id: string; name: string; variable: string; metric: string; status: string; endsAt: string; minViews: number; now: { arms: Arm[]; verdict: string; winner: string | null } | null; result: { arms: Arm[]; verdict: string; winner: string | null } | null }
const VERDICT: Record<string, string> = { TOO_EARLY: "Too few views for an answer", NO_DIFFERENCE: "No clear difference", WINNER: "Clear winner" };

export function Campaigns({ me }: { me: MktMe }) {
  const list = useMkt<Campaign[]>("campaigns");
  const ready = useMkt<{ rows: Array<{ id: string; title: string; language: string }> }>("contents?state=APPROVED");
  const act = useAction();
  const run = (id: string, action: string) => act.run(async () => { await send(`campaigns/${id}`, { action }); await list.load(); });
  const films = Object.fromEntries((ready.data?.rows ?? []).map((r) => [r.id, r.title]));
  return (
    <>
      <Card title="Campaigns">
        <Problem text={list.error} />
        {act.view}
        {!list.data ? !list.error && <Loading /> : <Table empty="No campaign yet." head={["Campaign", "Time", "State", "Posts", "Clicks", "Owners", "Adverts", ""]} rows={list.data.map((k) => [
          <span key="n"><strong>{k.name}</strong><span className={s.sub}>{k.objective}</span></span>, `${day(k.startsAt)} to ${day(k.endsAt)}`, words(k.status), `${k.published} of ${k.posts}`, num(k.clicks), num(k.leads), `${usd(k.spentUsd)} of ${usd(k.budgetUsd)}`,
          me.can.manage ? <span key="a" className={ui.rowWrap}>
            {k.status === "DRAFT" && <button type="button" className={btnMain} disabled={act.busy} onClick={() => void run(k.id, "approve")}>Approve</button>}
            {k.status === "RUNNING" && <button type="button" className={btn} disabled={act.busy} onClick={() => void run(k.id, "pause")}>Pause</button>}
            {k.status === "PAUSED" && <button type="button" className={btnMain} disabled={act.busy} onClick={() => void run(k.id, "resume")}>Go on</button>}
            {k.status !== "FINISHED" && <button type="button" className={btnBad} disabled={act.busy} onClick={() => window.confirm("Finish this campaign? Planned posts and adverts end.") && void run(k.id, "finish")}>Finish</button>}
          </span> : "",
        ])} />}
      </Card>
      {me.can.manage && <NewCampaign films={films} onDone={() => void list.load()} />}
      <Ads me={me} films={films} campaigns={list.data ?? []} />
      <Experiments me={me} films={films} />
    </>
  );
}

function NewCampaign({ films, onDone }: { films: Record<string, string>; onDone: () => void }) {
  const [f, setF] = useState(() => ({ name: "", objective: "", language: "hinglish", cta: "ENQUIRY", budgetUsd: 0, startsAt: localTime(new Date(Date.now() + 3_600_000)), endsAt: localTime(new Date(Date.now() + 14 * 86_400_000)) }));
  const [platforms, setPlatforms] = useState<string[]>(["INSTAGRAM"]);
  const [cities, setCities] = useState<string[]>([]);
  const [contentIds, setContents] = useState<string[]>([]);
  const act = useAction();
  const set = (k: keyof typeof f) => (v: string | number) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Card title="New campaign">
      <div className={c.form}>
        <Field label="Name"><input value={f.name} maxLength={120} onChange={(e) => set("name")(e.target.value)} /></Field>
        <Field label="Aim"><input value={f.objective} maxLength={300} onChange={(e) => set("objective")(e.target.value)} placeholder="20 enquiries from Indore" /></Field>
        <Pick label="Language" value={f.language} onChange={set("language")} options={MKT_LANGUAGE_NAMES} />
        <Pick label="Call to action" value={f.cta} onChange={set("cta")} options={MKT_CTAS} />
        <Field label="Start (India)"><input type="datetime-local" value={f.startsAt} onChange={(e) => set("startsAt")(e.target.value)} /></Field>
        <Field label="End (India)"><input type="datetime-local" value={f.endsAt} onChange={(e) => set("endsAt")(e.target.value)} /></Field>
        <Field label="Most for adverts (US$)" hint="0 = no adverts"><input type="number" min={0} value={f.budgetUsd} onChange={(e) => set("budgetUsd")(Number(e.target.value))} /></Field>
        <div><Many label="Where" value={platforms} onChange={setPlatforms} options={MKT_PLATFORMS} /></div>
        <div><Many label="Cities" value={cities} onChange={setCities} options={Object.fromEntries(MKT_CITIES.map((x) => [x, x]))} /></div>
        <div>{Object.keys(films).length ? <Many label="Approved videos, spread over the campaign" value={contentIds} onChange={setContents} options={films} /> : <p className={ui.hint}>No approved video yet. You can add posts later.</p>}</div>
      </div>
      <button type="button" className={btnMain} disabled={act.busy || !f.name.trim() || !f.objective.trim() || !platforms.length} onClick={() => void act.run(async () => {
        const r = await send<{ notes: string[] }>("campaigns", { ...f, startsAt: fromLocal(f.startsAt), endsAt: fromLocal(f.endsAt), platforms, cities, contentIds, personas: [] });
        onDone();
        return `Saved as a draft. Nothing goes out before you approve it.${r.notes.length ? ` ${r.notes.join(" ")}` : ""}`;
      })}>Save draft</button>
      {act.view}
    </Card>
  );
}

function Ads({ me, films, campaigns }: { me: MktMe; films: Record<string, string>; campaigns: Campaign[] }) {
  const list = useMkt<Ad[]>("ads");
  const act = useAction();
  const [f, setF] = useState({ campaignId: "", contentId: "", network: "META", dailyBudgetUsd: 2, totalBudgetUsd: 10, days: 5 });
  const run = (a: Ad, action: string) => act.run(async () => {
    if (["launch", "resume"].includes(action) && !window.confirm(`Start this advert? It spends up to ${usd(a.dailyBudgetUsd)} a day and ${usd(a.totalBudgetUsd)} in all, billed by ${words(a.network)}.`)) return;
    await send(`ads/${a.id}`, { action });
    await list.load();
  });
  return (
    <Card title="Paid adverts">
      {!me.features.paidAds && <p className={s.note}>Paid adverts are switched off. An admin can switch them on in the settings and set a daily and a monthly limit.</p>}
      <Problem text={list.error} />
      {act.view}
      {list.data && <Table empty="No advert proposed." head={["Advert", "Limit", "Spent", "State", "Clicks", "Owners", ""]} rows={list.data.map((a) => [
        <span key="n"><strong>{a.title}</strong><span className={s.sub}>{words(a.network)} · {a.campaign.name}</span>{a.problem && <span className={s.sub}>{a.problem}. Link: {a.link}</span>}</span>, `${usd(a.dailyBudgetUsd)} a day, ${usd(a.totalBudgetUsd)} in all, ${a.days} days`, usd(a.spentUsd), <span key="s">{words(a.status)}{a.statusReason && <span className={s.sub}>{a.statusReason}</span>}</span>, num(a.clicks), num(a.leads),
        <span key="b" className={ui.rowWrap}>
          {me.can.configure && a.status === "PROPOSED" && <button type="button" className={btn} disabled={act.busy} onClick={() => void run(a, "approve")}>Approve</button>}
          {me.can.configure && a.status === "APPROVED" && <button type="button" className={btnMain} disabled={act.busy || !me.features.paidAds} onClick={() => void run(a, "launch")}>Start</button>}
          {me.can.configure && a.status === "PAUSED" && <button type="button" className={btnMain} disabled={act.busy || !me.features.paidAds} onClick={() => void run(a, "resume")}>Go on</button>}
          {me.can.manage && a.status === "RUNNING" && <button type="button" className={btn} disabled={act.busy} onClick={() => void run(a, "pause")}>Pause</button>}
          {me.can.manage && !["STOPPED"].includes(a.status) && <button type="button" className={btnBad} disabled={act.busy} onClick={() => void run(a, "stop")}>Stop</button>}
        </span>,
      ])} />}
      {me.can.manage && campaigns.some((k) => k.status !== "FINISHED") && Object.keys(films).length > 0 && (
        <details>
          <summary>Propose an advert</summary>
          <div className={c.form}>
            <Pick label="Campaign" any="Choose" value={f.campaignId} onChange={(v) => setF({ ...f, campaignId: v })} options={Object.fromEntries(campaigns.filter((k) => k.status !== "FINISHED").map((k) => [k.id, k.name]))} />
            <Pick label="Video" any="Choose" value={f.contentId} onChange={(v) => setF({ ...f, contentId: v })} options={films} />
            <Pick label="Network" value={f.network} onChange={(v) => setF({ ...f, network: v })} options={{ META: "Meta (Instagram, Facebook)", GOOGLE: "Google and YouTube (made by hand)" }} />
            <Field label="US$ a day"><input type="number" min={1} value={f.dailyBudgetUsd} onChange={(e) => setF({ ...f, dailyBudgetUsd: Number(e.target.value) })} /></Field>
            <Field label="US$ in all"><input type="number" min={1} value={f.totalBudgetUsd} onChange={(e) => setF({ ...f, totalBudgetUsd: Number(e.target.value) })} /></Field>
            <Field label="Days"><input type="number" min={1} max={90} value={f.days} onChange={(e) => setF({ ...f, days: Number(e.target.value) })} /></Field>
          </div>
          <button type="button" className={btn} disabled={act.busy || !f.campaignId || !f.contentId} onClick={() => void act.run(async () => { await send("ads", f); await list.load(); return "Proposed. It costs nothing until an admin approves and starts it."; })}>Propose</button>
        </details>
      )}
    </Card>
  );
}

function Experiments({ me, films }: { me: MktMe; films: Record<string, string> }) {
  const list = useMkt<Experiment[]>("experiments");
  const [ids, setIds] = useState<string[]>([]);
  const [f, setF] = useState({ name: "", variable: "HOOK", metric: "CLICKS", minViews: 1000, days: 14 });
  const act = useAction();
  return (
    <Card title="Comparisons">
      <Problem text={list.error} />
      {list.data && <Table empty="No comparison yet." head={["What", "Measured by", "Result", "Videos"]} rows={list.data.map((x) => { const r = x.result ?? x.now; return [<span key="n"><strong>{x.name}</strong><span className={s.sub}>{words(x.variable)} · until {day(x.endsAt)}</span></span>, words(x.metric), `${VERDICT[r?.verdict ?? "TOO_EARLY"]}${x.status === "RUNNING" ? " (still running)" : ""}`, <span key="a">{r?.arms.map((a) => <span key={a.id} className={s.sub}>{a.id === r.winner ? "Winner: " : ""}{a.title ?? films[a.id] ?? "Video"}: {num(a.hits)} from {num(a.views)} views</span>)}</span>]; })} />}
      {me.can.manage && me.features.abTesting && Object.keys(films).length > 1 && (
        <details>
          <summary>Compare approved videos</summary>
          <div className={c.form}>
            <Field label="Name"><input value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Pick label="What is different" value={f.variable} onChange={(v) => setF({ ...f, variable: v })} options={Object.fromEntries(["HOOK", "FORMAT", "LANGUAGE", "LENGTH", "EMOTION", "CTA", "THUMBNAIL", "TIME", "PERSONA"].map((k) => [k, words(k)]))} />
            <Pick label="Measured by" value={f.metric} onChange={(v) => setF({ ...f, metric: v })} options={{ CLICKS: "Clicks", LEADS: "Owners who wrote", COMPLETION: "Watched to the end", ENGAGEMENT: "Likes, comments, shares" }} />
            <Field label="Views each needs"><input type="number" min={100} value={f.minViews} onChange={(e) => setF({ ...f, minViews: Number(e.target.value) })} /></Field>
            <Field label="Days"><input type="number" min={3} max={60} value={f.days} onChange={(e) => setF({ ...f, days: Number(e.target.value) })} /></Field>
            <div><Many label="Videos (2 to 4)" value={ids} onChange={setIds} options={films} /></div>
          </div>
          <button type="button" className={btn} disabled={act.busy || ids.length < 2 || ids.length > 4 || !f.name.trim()} onClick={() => void act.run(async () => { await send("experiments", { ...f, contentIds: ids }); await list.load(); return "Started. A winner is named only when the difference is clear."; })}>Start</button>
        </details>
      )}
      {act.view}
    </Card>
  );
}
