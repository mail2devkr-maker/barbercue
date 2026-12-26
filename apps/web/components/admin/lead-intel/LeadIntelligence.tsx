"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { LeadMeDto } from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import inv from "../inventory/admin-inventory.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "./lead-intel.module.css";
import { LeadDetail, Post, type SignalDto } from "./LeadDetail";
import { LeadsTab } from "./LeadsTab";
import { AdsTab, ControlTab, KeywordsTab, MonitoringTab, ResultsTab } from "./LeadControl";
import { Card, Loading, Problem, Stat, Table, btn, btnMain, call, num, sourceLabel, usd, useAction, useLead } from "./lead-ui";

// FastQue Lead Intelligence: finds salons that are not on FastQue yet, shows why each one matters and
// hands the good ones to the CRM. It never calls or messages anybody. What is only an estimate, not
// known, or not connected is always said so on the screen.

const TABS = [
  ["overview", "Overview"],
  ["leads", "Leads"],
  ["posts", "Public posts"],
  ["duplicates", "Duplicates"],
  ["keywords", "Keywords"],
  ["ads", "Enquiries & ads"],
  ["results", "Results & scoring"],
  ["control", "Control centre"],
  ["monitoring", "Monitoring"],
] as const;

export function LeadIntelligence() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const { data: me, error, load } = useLead<LeadMeDto>("me");
  const lead = params.get("lead");
  const tab = TABS.find((t) => t[0] === params.get("tab"))?.[0] ?? "overview";
  const go = (id: string) => router.push(id === "overview" ? path : `${path}?tab=${id}`);
  const open = (id: string) => router.push(`${path}?tab=${tab === "overview" ? "leads" : tab}&lead=${id}`);
  return (
    <main className={ui.grid} aria-labelledby="li-title">
      <div className={ui.pageHead}>
        <div>
          <div className={ui.eyebrow}>Sales</div>
          <h1 id="li-title" className={ui.pageTitle}>Lead Intelligence</h1>
          <p className={ui.pageSub}>Finds salons that are not on FastQue yet and shows how sure each fact is. It never calls or messages anyone: your team decides whom to contact.</p>
        </div>
      </div>
      {!me ? (error ? <Problem text={error === "Not available." ? "Lead Intelligence is switched off on the server." : error} /> : <Loading />) : (
        <>
          {me.paused && <p className={s.warn} role="status">The agent is paused{me.pausedReason ? `: ${me.pausedReason}` : ""}.</p>}
          <div className={s.tabs} role="tablist" aria-label="Lead Intelligence sections">
            {TABS.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={`${inv.tab} ${tab === id ? inv.tabOn : ""}`} onClick={() => go(id)}>{label}</button>
            ))}
          </div>
          {lead ? <LeadDetail key={lead} id={lead} me={me} onOpen={open} onBack={() => go(tab)} /> : (
            <>
              {tab === "overview" && <Overview me={me} go={go} />}
              {tab === "leads" && <LeadsTab me={me} onOpen={open} />}
              {tab === "posts" && <Posts me={me} onOpen={open} />}
              {tab === "duplicates" && <Duplicates me={me} onOpen={open} />}
              {tab === "keywords" && <KeywordsTab me={me} />}
              {tab === "ads" && <AdsTab />}
              {tab === "results" && <ResultsTab me={me} />}
              {tab === "control" && <ControlTab me={me} onChange={load} />}
              {tab === "monitoring" && <MonitoringTab me={me} />}
            </>
          )}
        </>
      )}
    </main>
  );
}

interface OverviewDto {
  totals: Record<"discovered" | "newToday" | "hot" | "warm" | "verified" | "probable" | "explicit" | "inbound" | "duplicatesRemoved" | "existingSalons" | "onboarded" | "qualified" | "withPhone", number>;
  costUsd: number;
  costPerQualifiedUsd: number | null;
  todo: { duplicates: number; unlinkedPosts: number };
  minScore: number;
  dailyTargetPerCity: number;
  cities: Array<{ city: string; leads: number; withPhone: number; qualifiedToday: number }>;
}
function Overview({ me, go }: { me: LeadMeDto; go: (t: string) => void }) {
  const { data: d, error } = useLead<OverviewDto>("overview");
  if (!d) return error ? <Problem text={error} /> : <Loading />;
  const t = d.totals;
  return (
    <>
      <Card title="At a glance">
        <div className={ui.statGrid}>
          <Stat label="Leads found" value={num(t.discovered)} hint={`${num(t.newToday)} new today`} />
          <Stat label="Hot and very hot" value={num(t.hot)} />
          <Stat label="Warm" value={num(t.warm)} />
          <Stat label="Have a phone number" value={num(t.withPhone)} />
          <Stat label="Verified owners" value={num(t.verified)} hint={`${num(t.probable)} probable`} />
          <Stat label="Asked for a solution" value={num(t.explicit)} hint="From posts and enquiries" />
          <Stat label="Enquiries and ad forms" value={num(t.inbound)} />
          <Stat label="Duplicates removed" value={num(t.duplicatesRemoved)} />
          <Stat label="Already on FastQue" value={num(t.existingSalons)} hint="Left out" />
          <Stat label="Onboarded" value={num(t.onboarded)} />
          <Stat label={`Qualified (score ${d.minScore}+)`} value={num(t.qualified)} />
          <Stat label="Outside services cost" value={usd(d.costUsd)} hint={d.costPerQualifiedUsd == null ? "No qualified lead yet" : `${usd(d.costPerQualifiedUsd)} per qualified lead`} />
        </div>
        {t.discovered > 0 && t.hot === 0 && <p className={s.note}>A map listing alone cannot score high, because it does not show that the owner wants anything. Scores rise with an enquiry, a public post or a verified owner. To decide whom to visit first, order the leads by “Best to contact first”.</p>}
      </Card>
      <div className={s.two}>
        <Card title="Needs your decision">
          <ul className={s.list}>
            <li className={s.item}>{num(d.todo.duplicates)} possible duplicates <button type="button" className={btn} onClick={() => go("duplicates")}>Look</button></li>
            <li className={s.item}>{num(d.todo.unlinkedPosts)} posts without a salon <button type="button" className={btn} onClick={() => go("posts")}>Look</button></li>
          </ul>
          <p className={ui.hint}>Automatic runs: {me.schedulerOn ? "on" : "switched off on the server"}. {me.ai.note}</p>
        </Card>
        <Card title="Cities">
          <Table empty="No leads yet. Start a run in the Control centre." head={["City", "Leads", "With phone", `Score ${d.minScore}+ today`]} rows={d.cities.map((x) => [x.city, num(x.leads), num(x.withPhone), `${x.qualifiedToday} of ${d.dailyTargetPerCity}`])} />
          <p className={ui.hint}>The daily number is an aim, not a promise. Leads are never made up to reach it.</p>
        </Card>
      </div>
    </>
  );
}

function Posts({ me, onOpen }: { me: LeadMeDto; onOpen: (id: string) => void }) {
  const [page, setPage] = useState(1);
  const [linked, setLinked] = useState("");
  const { data, error, load } = useLead<{ items: SignalDto[]; total: number; pageSize: number }>(`signals?page=${page}${linked ? `&linked=${linked}` : ""}`);
  const act = useAction();
  return (
    <>
      {me.can.manage && (
        <Card title="Add a public post you found">
          <p className={ui.hint}>For posts in places FastQue may not search automatically, such as Facebook groups or LinkedIn. Only add posts anyone can see, and leave out the writer’s private details.</p>
          <form className={c.form} onSubmit={(e) => {
            e.preventDefault();
            const el = e.currentTarget;
            const d = new FormData(el);
            const get = (k: string) => String(d.get(k) ?? "").trim();
            void act.run(async () => {
              const r = await call<{ saved: boolean; message: string }>("signals", { text: get("text"), url: get("url"), ...(get("businessName") ? { businessName: get("businessName") } : {}), ...(get("city") ? { city: get("city") } : {}) });
              if (r.saved) el.reset();
              await load();
              return r.message;
            });
          }}>
            <label className={c.field}>What it says<textarea name="text" required minLength={5} maxLength={4000} rows={3} /></label>
            <label className={c.field}>Link to the post<input name="url" type="url" required maxLength={500} placeholder="https://" /></label>
            <label className={c.field}>Salon name, if known<input name="businessName" maxLength={160} /></label>
            <label className={c.field}>City<input name="city" maxLength={80} /></label>
            <button type="submit" className={btnMain} disabled={act.busy}>Add</button>
          </form>
          {act.view}
        </Card>
      )}
      <Card title="Public posts" action={<select className={c.input} aria-label="Show" value={linked} onChange={(e) => { setLinked(e.target.value); setPage(1); }}><option value="">All</option><option value="false">Without a salon</option><option value="true">With a salon</option></select>}>
        <Problem text={error} />
        {!data ? !error && <Loading /> : !data.items.length ? <p className={ui.hint}>No posts yet. Automatic social search is off until a source is connected (see Control centre).</p> : (
          <ul className={s.list}>
            {data.items.map((x) => (
              <Post key={x.id} x={x}>
                {x.prospect ? <button type="button" className={btn} onClick={() => onOpen(x.prospect!.id)}>{x.prospect.name}</button> : me.can.manage && (
                  <form className={ui.rowWrap} onSubmit={(e) => { e.preventDefault(); const name = String(new FormData(e.currentTarget).get("name") ?? "").trim(); void act.run(async () => { const r = await call<{ prospectId: string }>(`signals/${x.id}/link`, { businessName: name }); onOpen(r.prospectId); }); }}>
                    <input name="name" className={c.input} required minLength={2} maxLength={160} aria-label="Salon name" placeholder="Salon name" />
                    <button type="submit" className={btn} disabled={act.busy}>Make a lead</button>
                  </form>
                )}
                {me.can.manage && x.level !== "CONFIRMED" && <button type="button" className={btn} disabled={act.busy} onClick={() => void act.run(async () => { await call(`signals/${x.id}/dismiss`); await load(); return "Dismissed."; })}>Not useful</button>}
              </Post>
            ))}
          </ul>
        )}
        {data && data.total > data.pageSize && <div className={ui.rowWrap}><button type="button" className={btn} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span className={ui.hint}>Page {page}</span><button type="button" className={btn} disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Next</button></div>}
      </Card>
    </>
  );
}

interface Side {
  id: string;
  name: string;
  phone: string | null;
  addressLine: string | null;
  city: string | null;
  sources: string[];
}
function Duplicates({ me, onOpen }: { me: LeadMeDto; onOpen: (id: string) => void }) {
  const { data, error, load } = useLead<Array<{ id: string; reason: string; a: Side; b: Side }>>("duplicates");
  const act = useAction();
  const decide = (id: string, decision: "MERGE" | "KEEP_BOTH") => act.run(async () => { await call(`duplicates/${id}`, { decision }); await load(); return decision === "MERGE" ? "Merged. You can undo this from the lead." : "Kept as two salons."; });
  const side = (x: Side) => <span key={x.id}><button type="button" className={s.nameBtn} onClick={() => onOpen(x.id)}>{x.name}</button><span className={s.sub}>{x.phone ?? "No phone"}</span><span className={s.sub}>{[x.addressLine, x.city].filter(Boolean).join(", ")}</span><span className={s.sub}>{x.sources.map(sourceLabel).join(", ")}</span></span>;
  return (
    <Card title="Are these the same salon?">
      <p className={ui.hint}>Clear matches are joined automatically. These are not clear. Branches of one chain are separate salons: keep both.</p>
      {act.view}
      <Problem text={error} />
      {!data ? !error && <Loading /> : <Table empty="Nothing to decide." head={["First", "Second", "Why", ""]} rows={data.map((d) => [side(d.a), side(d.b), d.reason, me.can.manage ? <span key="x" className={ui.rowWrap}><button type="button" className={btnMain} disabled={act.busy} onClick={() => void decide(d.id, "MERGE")}>Same salon</button><button type="button" className={btn} disabled={act.busy} onClick={() => void decide(d.id, "KEEP_BOTH")}>Keep both</button></span> : null])} />}
    </Card>
  );
}
