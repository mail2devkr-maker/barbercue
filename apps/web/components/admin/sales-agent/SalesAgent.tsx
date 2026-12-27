"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SALES_MODES, SALES_STATUSES, type SalesStatus } from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import inv from "../inventory/admin-inventory.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, Stat, Table, btn, btnBad, btnMain, num, useAction, when, words } from "../lead-intel/lead-ui";
import { SalesCampaigns } from "./SalesCampaigns";
import { SalesControl } from "./SalesControl";
import { SalesLead, SalesLeads } from "./SalesLeads";
import { SalesPlaybooks } from "./SalesPlaybooks";
import { LANGUAGE, dollars, percent, send, useSales, type SalesMe } from "./sales-ui";

// FastQue AI Sales Agent. The screen never says more than the server knows: practice leads are kept
// apart, estimated cost is called estimated, and nothing can be sent from here past the server's checks.

const TABS = [["overview", "Overview"], ["leads", "Leads & conversations"], ["approvals", "Waiting for approval"], ["campaigns", "Campaigns"], ["playbook", "Sales playbook"], ["practice", "Practice"], ["analytics", "Results"], ["control", "Control centre"]] as const;

export function SalesAgent() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const { data: me, error, load } = useSales<SalesMe>("me");
  const act = useAction();
  const lead = params.get("lead");
  const tab = TABS.find((t) => t[0] === params.get("tab"))?.[0] ?? "overview";
  const go = (id: string) => router.push(id === "overview" ? path : `${path}?tab=${id}`);
  const open = (id: string) => router.push(`${path}?tab=${tab === "overview" ? "leads" : tab}&lead=${id}`);
  const stop = () => act.run(async () => {
    const reason = window.prompt("Stop everything now? Waiting messages are cancelled. Why? (optional)");
    if (reason === null) return;
    await send("stop", { stopped: true, reason: reason.trim() || null });
    await load();
    return "Stopped. Nothing is sent any more. Stop requests from owners are still obeyed.";
  });
  const start = () => act.run(async () => {
    await send("stop", { stopped: false });
    await load();
    return "The agent works again.";
  });
  return (
    <main className={ui.grid} aria-labelledby="sa-title">
      <div className={ui.pageHead}>
        <div>
          <div className={ui.eyebrow}>Sales</div>
          <h1 id="sa-title" className={ui.pageTitle}>AI Sales Agent</h1>
          <p className={ui.pageSub}>Talks to salon owners who allowed it, answers their questions, and books a visit only when the owner really agreed.</p>
        </div>
        {me && (me.stopped ? me.can.configure && <button type="button" className={btnMain} disabled={act.busy} onClick={() => void start()}>Start again</button> : me.can.manage && <button type="button" className={btnBad} disabled={act.busy} onClick={() => void stop()}>Stop everything</button>)}
      </div>
      {act.view}
      {!me ? (error ? <Problem text={error === "Page not found." ? "The AI Sales Agent is switched off on the server." : error} /> : <Loading />) : (
        <>
          <p className={me.stopped ? s.warn : s.note} role="status">{me.stopped ? `Stopped${me.stoppedReason ? `: ${me.stoppedReason}` : ""}.` : `${SALES_MODES[me.mode]}.`}</p>
          <div className={s.tabs} role="tablist" aria-label="AI Sales Agent sections">
            {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={`${inv.tab} ${tab === id ? inv.tabOn : ""}`} onClick={() => go(id)}>{label}</button>)}
          </div>
          {lead ? <SalesLead key={lead} id={lead} me={me} onBack={() => go(tab)} /> : (
            <>
              {tab === "overview" && <Overview go={go} />}
              {tab === "leads" && <SalesLeads me={me} onOpen={open} />}
              {tab === "approvals" && <Approvals me={me} onOpen={open} />}
              {tab === "campaigns" && <SalesCampaigns me={me} />}
              {tab === "playbook" && <SalesPlaybooks me={me} />}
              {tab === "practice" && <SalesLeads me={me} onOpen={open} practice />}
              {tab === "analytics" && <Results />}
              {tab === "control" && <SalesControl me={me} onChange={() => void load()} />}
            </>
          )}
        </>
      )}
    </main>
  );
}

interface OverviewDto {
  playbookVersion: number; statuses: Record<SalesStatus, number>; total: number; contacted: number; replied: number; interested: number; qualified: number; visits: number; onboarded: number; activated: number; waiting: number; approvals: number; blockedWeek: number;
  messages: { sent: number; delivered: number; read: number };
  cost: { todayMicroUsd: number; monthMicroUsd: number; actualMicroUsd: number; estimatedMicroUsd: number; perQualified: number | null; perOnboarded: number | null };
}
function Overview({ go }: { go: (tab: string) => void }) {
  const { data: d, error } = useSales<OverviewDto>("overview");
  if (!d) return error ? <Problem text={error} /> : <Loading />;
  return (
    <>
      {(d.waiting > 0 || d.approvals > 0) && (
        <Card title="Needs you">
          <div className={ui.rowWrap}>
            {d.waiting > 0 && <button type="button" className={btnMain} onClick={() => go("leads")}>{d.waiting} {d.waiting === 1 ? "owner waits" : "owners wait"} for a person</button>}
            {d.approvals > 0 && <button type="button" className={btnMain} onClick={() => go("approvals")}>{d.approvals} {d.approvals === 1 ? "message waits" : "messages wait"} for approval</button>}
          </div>
        </Card>
      )}
      <Card title="From lead to working salon">
        <div className={ui.statGrid}>
          <Stat label="Leads" value={num(d.total)} hint={`${num(d.statuses.CONSENT_REQUIRED)} need permission first`} />
          <Stat label="Contacted" value={num(d.contacted)} />
          <Stat label="Answered" value={num(d.replied)} />
          <Stat label="Interested" value={num(d.interested)} hint="Said so in their own words" />
          <Stat label="Sales-ready" value={num(d.qualified)} hint="All ten conditions held" />
          <Stat label="Visits" value={num(d.visits)} />
          <Stat label="On FastQue" value={num(d.onboarded)} />
          <Stat label="Active" value={num(d.activated)} hint="Had a first booking or queue entry" />
        </div>
      </Card>
      <Card title="Messages and cost">
        <div className={ui.statGrid}>
          <Stat label="Sent" value={num(d.messages.sent)} hint={`${num(d.messages.delivered)} delivered, ${num(d.messages.read)} read`} />
          <Stat label="Cost today" value={dollars(d.cost.todayMicroUsd)} />
          <Stat label="Cost this month" value={dollars(d.cost.monthMicroUsd)} hint={`All time: ${dollars(d.cost.actualMicroUsd)} measured, ${dollars(d.cost.estimatedMicroUsd)} estimated`} />
          <Stat label="Per sales-ready lead" value={dollars(d.cost.perQualified)} />
          <Stat label="Per salon on FastQue" value={dollars(d.cost.perOnboarded)} />
          <Stat label="Held back in 7 days" value={num(d.blockedWeek)} hint="Stopped by a rule before sending" />
        </div>
        <p className={ui.hint}>{d.playbookVersion ? `Sales playbook version ${d.playbookVersion} is in use.` : "No sales playbook is released yet. The agent practises with the starting one."}</p>
      </Card>
      <Card title="Leads by status">
        <Table empty="No leads yet." head={["Status", "Leads"]} rows={Object.entries(d.statuses).filter(([, n]) => n).map(([k, n]) => [SALES_STATUSES[k as SalesStatus] ?? k, num(n)])} />
      </Card>
    </>
  );
}

function Approvals({ me, onOpen }: { me: SalesMe; onOpen: (id: string) => void }) {
  const list = useSales<Array<{ id: string; text: string; purpose: string; createdAt: string; lead: { id: string; name: string; city: string | null }; campaign: { name: string } | null }>>("approvals");
  const act = useAction();
  const decide = (ids: string[], approve: boolean) => act.run(async () => {
    const r = await send<{ done: number }>("approvals", { ids, approve });
    await list.load();
    return `${r.done} ${approve ? "approved. They go out within the rules and working hours." : "refused."}`;
  });
  const rows = list.data ?? [];
  return (
    <Card title="Waiting for approval" action={me.can.manage && rows.length > 1 ? <button type="button" className={btnMain} disabled={act.busy} onClick={() => window.confirm(`Send ${rows.length} messages to real salon owners?`) && void decide(rows.map((r) => r.id), true)}>Approve all {rows.length}</button> : undefined}>
      {act.view}
      <Problem text={list.error} />
      {!list.data ? !list.error && <Loading /> : !rows.length ? <p className={ui.hint}>Nothing waits. In approval mode every first message and follow-up appears here before it is sent.</p> : (
        <ul className={s.list}>
          {rows.map((r) => (
            <li key={r.id} className={s.item}>
              <button type="button" className={s.nameBtn} onClick={() => onOpen(r.lead.id)}>{r.lead.name}</button>
              <span className={s.sub}>{[r.lead.city, r.purpose === "FIRST" ? "First message" : "Follow-up", r.campaign?.name, when(r.createdAt)].filter(Boolean).join(" · ")}</span>
              <p className={s.quote}>{r.text}</p>
              {me.can.manage && <span className={ui.rowWrap}><button type="button" className={btnMain} disabled={act.busy} onClick={() => void decide([r.id], true)}>Approve</button><button type="button" className={btn} disabled={act.busy} onClick={() => void decide([r.id], false)}>Refuse</button></span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

interface Group { name: string; contacted: number; replied: number; ready: number; onboarded: number }
interface AnalyticsDto {
  city: Group[]; segment: Group[]; language: Group[]; source: Group[]; variant: Group[]; objections: Array<{ key: string; raised: number; settled: number; lost: number }>; stages: Array<{ stage: string; count: number }>; reasons: Array<{ status: string; reason: string | null; count: number }>;
  outcomes: Array<{ outcome: string; count: number }>; hours: Array<{ hour: number; sent: number; answered: number }>; employees: Array<{ name: string; leads: number; accepted: number; done: number; onboarded: number }>; advice: Array<{ area: string; text: string }>; enough: number;
}
function Results() {
  const { data: d, error } = useSales<AnalyticsDto>("analytics?days=90");
  if (!d) return error ? <Problem text={error} /> : <Loading />;
  const group = (title: string, rows: Group[], label = (x: string) => x) => (
    <Card title={title}><Table empty="Nobody contacted yet." head={["", "Contacted", "Answered", "Sales-ready", "On FastQue"]} rows={rows.map((r) => [label(r.name), num(r.contacted), `${num(r.replied)} (${percent(r.replied, r.contacted)})`, num(r.ready), num(r.onboarded)])} /></Card>
  );
  return (
    <>
      <Card title="Suggestions">
        {d.advice.length ? <ul className={s.list}>{d.advice.map((a, i) => <li key={i} className={s.item}><strong>{a.area}:</strong> {a.text}</li>)}</ul> : <p className={ui.hint}>Not enough answers yet. A comparison appears once each group has at least {d.enough} owners and the difference is clear.</p>}
        <p className={ui.hint}>Suggestions change nothing by themselves. A new wording goes through a draft, the practice test and your approval. Figures cover the last 90 days.</p>
      </Card>
      <div className={s.two}>
        {group("First message", d.variant)}
        {group("Language", d.language, (x) => LANGUAGE[x as keyof typeof LANGUAGE] ?? x)}
        {group("City", d.city)}
        {group("Kind of salon", d.segment, words)}
        {group("Lead source", d.source, words)}
        <Card title="Objections"><Table empty="None yet." head={["Objection", "Raised", "Settled", "Ended in a no"]} rows={d.objections.map((o) => [words(o.key), num(o.raised), percent(o.settled, o.raised), num(o.lost)])} /></Card>
        <Card title="Where talks stop"><Table empty="No open or lost talks." head={["Stage", "Leads"]} rows={d.stages.map((x) => [words(x.stage), num(x.count)])} /></Card>
        <Card title="Why leads were closed"><Table empty="None closed." head={["Status", "Reason", "Leads"]} rows={d.reasons.map((x) => [SALES_STATUSES[x.status as SalesStatus] ?? x.status, x.reason ?? "—", num(x.count)])} /></Card>
        <Card title="Time of day (India)"><Table empty="Nothing sent yet." head={["Hour", "Sent", "Answered within a day"]} rows={d.hours.map((h) => [`${h.hour}:00`, num(h.sent), percent(h.answered, h.sent)])} /></Card>
        <Card title="Salespeople"><Table empty="No visits given yet." head={["Name", "Leads", "Accepted", "Reported", "On FastQue"]} rows={d.employees.map((e) => [e.name, num(e.leads), num(e.accepted), num(e.done), num(e.onboarded)])} /></Card>
      </div>
    </>
  );
}
