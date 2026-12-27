"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MKT_MODES, MKT_PLATFORMS, type MktPlatform } from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import inv from "../inventory/admin-inventory.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, Stat, Table, btnBad, btnMain, num, useAction, usd, when } from "../lead-intel/lead-ui";
import { BrandKit } from "./BrandKit";
import { Campaigns } from "./Campaigns";
import { ContentCalendar } from "./ContentCalendar";
import { IdeaLab } from "./IdeaLab";
import { Intelligence } from "./Intelligence";
import { LeadAttribution } from "./LeadAttribution";
import { MarketingControl } from "./MarketingControl";
import { VideoStudio } from "./VideoStudio";
import { PostState, known, send, useMkt, type MktMe } from "./marketing-ui";
import m from "./marketing.module.css";

// FastQue AI Marketing Agent: attracts salon owners with FastQue's own films and hands those who write to
// us to the AI Sales Agent. The screen shows what the server knows; a missing number is called missing.

const TABS = [["overview", "Command centre"], ["ideas", "Idea lab"], ["studio", "Video studio"], ["calendar", "Calendar"], ["campaigns", "Campaigns"], ["brand", "Brand kit"], ["intelligence", "Market & lessons"], ["results", "Leads & results"], ["control", "Settings"]] as const;

export function MarketingAgent() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const { data: me, error, load } = useMkt<MktMe>("me");
  const act = useAction();
  const tab = TABS.find((t) => t[0] === params.get("tab"))?.[0] ?? "overview";
  const id = params.get("video");
  const go = (t: string, video?: string) => router.push(t === "overview" ? path : `${path}?tab=${t}${video ? `&video=${video}` : ""}`);
  const stop = () => act.run(async () => {
    const reason = window.prompt("Stop everything now? Production, publishing and adverts are halted. Why? (optional)");
    if (reason === null) return;
    const r = await send<{ adsStillRunning: string[] }>("stop", { stopped: true, reason: reason.trim() || null });
    await load();
    if (r.adsStillRunning.length) return `Stopped, but ${r.adsStillRunning.length} adverts could NOT be paused (${r.adsStillRunning.join(", ")}). Pause them at the provider yourself now.`;
    return "Stopped. Nothing is made, published or spent any more. What was planned waits.";
  });
  const start = () => act.run(async () => {
    await send("stop", { stopped: false });
    await load();
    return "The agent works again. Waiting posts go on.";
  });
  return (
    <main className={ui.grid} aria-labelledby="mk-title">
      <div className={ui.pageHead}>
        <div>
          <div className={ui.eyebrow}>Growth</div>
          <h1 id="mk-title" className={ui.pageTitle}>AI Marketing Agent</h1>
          <p className={ui.pageSub}>Makes FastQue&apos;s own films for salon owners in Hindi, Hinglish and English, and hands owners who write to us to the AI Sales Agent.</p>
        </div>
        {me && (me.stopped ? me.can.configure && <button type="button" className={btnMain} disabled={act.busy} onClick={() => void start()}>Start again</button> : me.can.manage && <button type="button" className={btnBad} disabled={act.busy} onClick={() => void stop()}>Stop everything</button>)}
      </div>
      {act.view}
      {!me ? (error ? <Problem text={error === "Page not found." ? "The AI Marketing Agent is switched off on the server." : error} /> : <Loading />) : (
        <>
          <p className={me.stopped ? s.warn : s.note} role="status">{me.stopped ? `Stopped${me.stoppedReason ? `: ${me.stoppedReason}` : ""}.` : `${MKT_MODES[me.mode]}.`}</p>
          <div className={s.tabs} role="tablist" aria-label="AI Marketing Agent sections">
            {TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`${inv.tab} ${tab === k ? inv.tabOn : ""}`} onClick={() => go(k)}>{label}</button>)}
          </div>
          {tab === "overview" && <Overview me={me} go={go} />}
          {tab === "ideas" && <IdeaLab me={me} onVideo={(v) => go("studio", v)} />}
          {tab === "studio" && <VideoStudio key={id ?? "list"} me={me} id={id} onOpen={(v) => go("studio", v ?? undefined)} />}
          {tab === "calendar" && <ContentCalendar me={me} onVideo={(v) => go("studio", v)} />}
          {tab === "campaigns" && <Campaigns me={me} />}
          {tab === "brand" && <BrandKit me={me} />}
          {tab === "intelligence" && <Intelligence me={me} />}
          {tab === "results" && <LeadAttribution me={me} onVideo={(v) => go("studio", v)} />}
          {tab === "control" && <MarketingControl me={me} onChange={() => void load()} />}
        </>
      )}
    </main>
  );
}

interface OverviewDto {
  contents: Record<string, number>; ideas: Record<string, number>; comments: number; dead: number; learnings: number; producing: { progress: number; contentId?: string } | null; notKnown: string[];
  posts: Array<{ id: string; platform: string; at: string; status: string; contentId: string; content: { title: string } }>;
  events: Array<{ id: string; type: string; summary: string; createdAt: string }>;
  spent: { todayUsd: number; monthUsd: number; dailyLimit: number; monthlyLimit: number };
  month: { posts: number; clicks: number; leads: number; qualified: number; onboarded: number; activated: number; views: number | null };
}
function Overview({ me, go }: { me: MktMe; go: (tab: string, video?: string) => void }) {
  const { data: d, error, load } = useMkt<OverviewDto>("overview");
  const act = useAction();
  if (!d) return error ? <Problem text={error} /> : <Loading />;
  const todo: Array<[number | undefined, string, string]> = [[d.contents.READY, "to approve", "studio"], [d.contents.NEEDS_WORK, "that need a person", "studio"], [d.comments, "comments to answer", "results"], [d.learnings, "suggestions to decide", "intelligence"], [d.dead, "failed tasks", "control"]];
  const open = todo.filter(([n]) => n);
  return (
    <>
      <Card title="Needs you" action={me.can.manage ? <button type="button" className={btnMain} disabled={act.busy || me.stopped} onClick={() => void act.run(async () => {
        const r = await send<{ started: string[]; notes: string[] }>("daily");
        await load();
        return `${r.started.length ? `In production: ${r.started.join(", ")}.` : "No new video today."}${r.notes.length ? ` Note: ${r.notes.join(" ")}` : ""}`;
      })}>Run today&apos;s plan now</button> : undefined}>
        {act.view}
        {open.length ? <div className={ui.rowWrap}>{open.map(([n, t, to]) => <button key={t} type="button" className={btnMain} onClick={() => go(to)}>{n} {t}</button>)}</div> : <p className={ui.hint}>Nothing waits for you.</p>}
        {d.producing && <div style={{ marginTop: 12 }}><p className={ui.hint}>A video is being made: {d.producing.progress}%</p><div className={m.meter} role="progressbar" aria-valuenow={d.producing.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Video production"><span style={{ width: `${d.producing.progress}%` }} /></div></div>}
      </Card>
      <Card title="Last 30 days: from a view to a working salon">
        <div className={ui.statGrid}>
          <Stat label="Published" value={num(d.month.posts)} />
          <Stat label="Views" value={known(d.month.views)} />
          <Stat label="Clicks on our link" value={num(d.month.clicks)} />
          <Stat label="Owners who wrote" value={num(d.month.leads)} />
          <Stat label="Sales-ready" value={num(d.month.qualified)} hint="Decided by the AI Sales Agent" />
          <Stat label="On FastQue" value={num(d.month.onboarded)} />
          <Stat label="Active" value={num(d.month.activated)} />
          <Stat label="Provider cost" value={usd(d.spent.monthUsd)} hint={`This month. Limit ${usd(d.spent.monthlyLimit)}, today ${usd(d.spent.todayUsd)} of ${usd(d.spent.dailyLimit)}`} />
        </div>
        {d.notKnown.map((x) => <p key={x} className={ui.hint}>{x}</p>)}
      </Card>
      <div className={s.two}>
        <Card title="Next posts"><Table empty="Nothing is planned. Approve a video, then put it in the calendar." head={["When", "Where", "Video", ""]} rows={d.posts.map((p) => [when(p.at), MKT_PLATFORMS[p.platform as MktPlatform].label, <button key="v" type="button" className={s.nameBtn} onClick={() => go("studio", p.contentId)}>{p.content.title}</button>, <PostState key="s" s={p.status} />])} /></Card>
        <Card title="What happened"><ul className={s.list}>{d.events.map((e) => <li key={e.id} className={s.item}>{e.summary}<span className={s.sub}>{when(e.createdAt)}</span></li>)}</ul></Card>
      </div>
    </>
  );
}
