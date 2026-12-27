"use client";

import { useState } from "react";
import { MKT_CITIES, MKT_CTAS, MKT_ENQUIRIES, MKT_FORMATS, MKT_LANGUAGE_NAMES, MKT_PERSONAS, MKT_PILLARS, MKT_PLATFORMS } from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, Stat, Table, btn, btnMain, num, useAction, usd, when, words } from "../lead-intel/lead-ui";
import { Field, Pick, known, nameIn, send, useMkt, type MktMe } from "./marketing-ui";

type Sum = { posts: number; clicks: number; leads: number; qualified: number; onboarded: number; activated: number; views: number | null; completionRate: number | null; avgWatchSeconds: number | null };
interface Results {
  total: Sum; cost: { usd: number; measuredUsd: number; estimatedUsd: number; adsUsd: number; perLead: number | null; perQualified: number | null; perOnboarded: number | null; perActivated: number | null };
  notKnown: string[]; sources: { provider: number; person: number }; by: Record<string, Array<Sum & { key: string; name: string }>>;
  best: Array<{ postId: string; contentId: string; title: string; platform: string; url: string | null; publishedAt: string | null; views: number | null; source: string | null; clicks: number; leads: number; onboarded: number }>;
}
const GROUPS = { platform: "Platform", pillar: "Theme", format: "Told as", language: "Language", persona: "For whom", city: "City", cta: "Call to action", series: "Series" };
interface Touch { id: string; at: string; channel: string; firstTouch: boolean; handedOver: boolean; name: string; city: string | null; content: string | null; contentId: string | null; platform: string | null; saLeadId: string | null; status: string; step: string }
interface Comment { id: string; platform: string; author: string | null; text: string; kind: string; reply: string | null; status: string; at: string }

export function LeadAttribution({ me, onVideo }: { me: MktMe; onVideo: (id: string) => void }) {
  const [f, setF] = useState<Record<string, string>>({ days: "30" });
  const [group, setGroup] = useState("platform");
  const res = useMkt<Results>(`analytics?${new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v)))}`);
  const leads = useMkt<Touch[]>(`leads?days=${f.days}`);
  const act = useAction();
  const set = (k: string) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const d = res.data;
  return (
    <>
      <Card title="Results">
        <div className={s.filters}>
          <Pick label="Time" value={f.days} onChange={set("days")} options={{ 7: "7 days", 30: "30 days", 90: "90 days", 365: "One year" }} />
          <Pick label="Platform" any="All" value={f.platform ?? ""} onChange={set("platform")} options={MKT_PLATFORMS} />
          <Pick label="Theme" any="All" value={f.pillar ?? ""} onChange={set("pillar")} options={MKT_PILLARS} />
          <Pick label="Language" any="All" value={f.language ?? ""} onChange={set("language")} options={MKT_LANGUAGE_NAMES} />
          <Pick label="City" any="All" value={f.city ?? ""} onChange={set("city")} options={Object.fromEntries(MKT_CITIES.map((x) => [x, x]))} />
          <Pick label="For whom" any="Everyone" value={f.persona ?? ""} onChange={set("persona")} options={MKT_PERSONAS} />
          <Pick label="Told as" any="All" value={f.format ?? ""} onChange={set("format")} options={MKT_FORMATS} />
          <Pick label="Call to action" any="All" value={f.cta ?? ""} onChange={set("cta")} options={MKT_CTAS} />
        </div>
        <Problem text={res.error} />
        {!d ? !res.error && <Loading /> : (
          <>
            <div className={ui.statGrid}>
              <Stat label="Views" value={known(d.total.views)} hint={`${d.sources.provider} posts measured by the platform, ${d.sources.person} entered by a person`} />
              <Stat label="Clicks" value={num(d.total.clicks)} hint="Counted by FastQue" />
              <Stat label="Owners who wrote" value={num(d.total.leads)} hint={d.cost.perLead === null ? undefined : `${usd(d.cost.perLead)} each`} />
              <Stat label="Sales-ready" value={num(d.total.qualified)} hint={d.cost.perQualified === null ? undefined : `${usd(d.cost.perQualified)} each`} />
              <Stat label="Onboarded" value={num(d.total.onboarded)} hint={d.cost.perOnboarded === null ? undefined : `${usd(d.cost.perOnboarded)} each`} />
              <Stat label="Active" value={num(d.total.activated)} hint={d.cost.perActivated === null ? undefined : `${usd(d.cost.perActivated)} each`} />
              <Stat label="Cost" value={usd(d.cost.usd)} hint={`${usd(d.cost.measuredUsd)} measured, ${usd(d.cost.estimatedUsd)} estimated, adverts ${usd(d.cost.adsUsd)}`} />
            </div>
            {d.notKnown.map((x) => <p key={x} className={ui.hint}>{x}</p>)}
            <Pick label="Compare by" value={group} onChange={setGroup} options={GROUPS} />
            <Table empty="No published post in this time." head={[GROUPS[group as keyof typeof GROUPS], "Posts", "Views", "Watched to the end", "Clicks", "Owners", "Onboarded"]} rows={(d.by[group] ?? []).map((r) => [r.name, num(r.posts), known(r.views), r.completionRate === null ? "Not known" : `${Math.round(100 * r.completionRate)}%`, num(r.clicks), num(r.leads), num(r.onboarded)])} />
            <Table empty="" head={["Video", "Where", "Published", "Views", "Clicks", "Owners", "Onboarded"]} rows={d.best.map((r) => [<button key="t" type="button" className={s.nameBtn} onClick={() => onVideo(r.contentId)}>{r.title}</button>, r.url ? <a key="u" href={r.url} target="_blank" rel="noreferrer">{nameIn(MKT_PLATFORMS, r.platform)}</a> : nameIn(MKT_PLATFORMS, r.platform), when(r.publishedAt), known(r.views), num(r.clicks), num(r.leads), num(r.onboarded)])} />
            {me.can.manage && d.best.length > 0 && <Numbers posts={Object.fromEntries(d.best.map((r) => [r.postId, `${r.title}, ${nameIn(MKT_PLATFORMS, r.platform)}`]))} onSaved={() => void res.load()} />}
          </>
        )}
      </Card>
      <Card title="Owners who came through a video" action={me.can.manage ? <button type="button" className={btn} disabled={act.busy} onClick={() => void act.run(async () => { await send("leads/collect"); await leads.load(); return "Checked."; })}>Check now</button> : undefined}>
        {act.view}
        <p className={ui.hint}>The AI Sales Agent and Lead Intelligence own these contacts. This list only shows which video brought them.</p>
        <Problem text={leads.error} />
        {leads.data && <Table empty="Nobody yet." head={["When", "Salon", "Video", "First contact", "Where it stands"]} rows={leads.data.map((t) => [when(t.at), <span key="n">{t.saLeadId ? <a href={`/dashboard/admin/sales-agent?tab=leads&lead=${t.saLeadId}`}>{t.name}</a> : t.name}{t.city && <span className={s.sub}>{t.city}</span>}</span>, t.contentId ? <button key="v" type="button" className={s.nameBtn} onClick={() => onVideo(t.contentId!)}>{t.content}</button> : "—", t.firstTouch ? "Yes" : "Seen before", <span key="s">{t.step}<span className={s.sub}>{t.handedOver ? "With the AI Sales Agent" : "Not handed over yet"}</span></span>])} />}
      </Card>
      <Comments me={me} />
    </>
  );
}

function Numbers({ posts, onSaved }: { posts: Record<string, string>; onSaved: () => void }) {
  const [post, setPost] = useState("");
  const [n, setN] = useState<Record<string, string>>({});
  const act = useAction();
  const fields = { views: "Views", reach: "Reach", likes: "Likes", comments: "Comments", shares: "Shares", saves: "Saves", follows: "New followers" };
  return (
    <details>
      <summary>Enter numbers by hand (platforms without a connection)</summary>
      <div className={c.form}>
        <Pick label="Post" any="Choose" value={post} onChange={setPost} options={posts} />
        {Object.entries(fields).map(([k, l]) => <Field key={k} label={l}><input type="number" min={0} value={n[k] ?? ""} onChange={(e) => setN({ ...n, [k]: e.target.value })} /></Field>)}
      </div>
      <button type="button" className={btn} disabled={act.busy || !post || !n.views} onClick={() => void act.run(async () => { await send("metrics", { postId: post, ...Object.fromEntries(Object.entries(n).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)])) }); setN({}); onSaved(); return "Saved, marked as entered by a person."; })}>Save numbers</button>
      {act.view}
    </details>
  );
}

function Comments({ me }: { me: MktMe }) {
  const [status, setStatus] = useState("ESCALATED");
  const list = useMkt<Comment[]>(`comments${status ? `?status=${status}` : ""}`);
  const [text, setText] = useState<Record<string, string>>({});
  const act = useAction();
  const answer = (k: Comment, go: boolean) => act.run(async () => { await send(`comments/${k.id}`, { send: go, ...(go ? { text: (text[k.id] ?? k.reply ?? "").trim() } : {}) }); await list.load(); return go ? "Answered." : "Closed without an answer."; });
  return (
    <Card title="Comments">
      <Pick label="Show" any="All" value={status} onChange={setStatus} options={{ ESCALATED: "For a person", DRAFTED: "Answer suggested", REPLIED: "Answered", IGNORED: "Closed" }} />
      {act.view}
      <Problem text={list.error} />
      {list.data && !list.data.length && <p className={ui.hint}>No comments here.</p>}
      <ul className={s.list} style={{ marginTop: 10 }}>
        {list.data?.map((k) => (
          <li key={k.id} className={s.item}>
            <span className={ui.rowWrap}><span className={`${ui.badge} ${k.kind === "COMPLAINT" ? ui.badgeBad : ui.badgeInfo}`}>{nameIn(MKT_ENQUIRIES, k.kind)}</span><span className={s.sub}>{nameIn(MKT_PLATFORMS, k.platform)} · {k.author ?? "Unknown"} · {when(k.at)} · {words(k.status)}</span></span>
            <p className={s.quote}>{k.text}</p>
            {["REPLIED", "IGNORED"].includes(k.status) ? k.reply && <p>Our answer: {k.reply}</p> : me.can.manage && (
              <>
                <label className={c.field}>Answer<textarea rows={2} maxLength={1000} value={text[k.id] ?? k.reply ?? ""} onChange={(e) => setText({ ...text, [k.id]: e.target.value })} /></label>
                <div className={ui.rowWrap} style={{ marginTop: 6 }}><button type="button" className={btnMain} disabled={act.busy || !(text[k.id] ?? k.reply ?? "").trim()} onClick={() => void answer(k, true)}>Send publicly</button><button type="button" className={btn} disabled={act.busy} onClick={() => void answer(k, false)}>Close</button></div>
              </>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
