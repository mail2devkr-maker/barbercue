"use client";

import { useState } from "react";
import { MKT_PLATFORMS, type MktPlatform } from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import s from "../lead-intel/lead-intel.module.css";
import { Card, Loading, Problem, btn, btnBad, btnMain, useAction, when } from "../lead-intel/lead-ui";
import { PostState, fromLocal, lang, localTime, send, useMkt, type MktMe } from "./marketing-ui";
import m from "./marketing.module.css";

interface Post { id: string; contentId: string; platform: string; at: string; status: string; caption: string; code: string; url: string | null; error: string | null; content: { title: string; language: string; city: string | null }; campaign: { name: string; status: string } | null }
const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
/** Monday of the week, counted in India's days. */
const monday = (shift: number) => {
  const today = Date.parse(localTime(new Date()).slice(0, 10));
  return today - ((new Date(today).getUTCDay() + 6) % 7) * DAY + shift * 7 * DAY;
};

export function ContentCalendar({ me, onVideo }: { me: MktMe; onVideo: (id: string) => void }) {
  const [week, setWeek] = useState(0);
  const from = monday(week);
  const list = useMkt<Post[]>(`calendar?from=${iso(from)}&to=${iso(from + 6 * DAY)}`);
  const [open, setOpen] = useState<string | null>(null);
  const act = useAction();
  const p = list.data?.find((x) => x.id === open);
  const today = localTime(new Date()).slice(0, 10);
  const run = (body: unknown, done: string) => act.run(async () => { await send(`posts/${open}`, body); await list.load(); return done; });
  return (
    <>
      <Card title={`Week of ${new Date(from).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`} action={<span className={ui.rowWrap}><button type="button" className={btn} onClick={() => setWeek(week - 1)}>Earlier</button>{week !== 0 && <button type="button" className={btn} onClick={() => setWeek(0)}>This week</button>}<button type="button" className={btn} onClick={() => setWeek(week + 1)}>Later</button></span>}>
        <Problem text={list.error} />
        {!list.data ? !list.error && <Loading /> : (
          <div className={m.week}>
            {Array.from({ length: 7 }, (_, i) => iso(from + i * DAY)).map((d) => (
              <section key={d} className={`${m.day} ${d === today ? m.today : ""}`} aria-label={d}>
                <strong>{new Date(d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", timeZone: "UTC" })}</strong>
                {list.data!.filter((x) => localTime(new Date(x.at)).slice(0, 10) === d).map((x) => (
                  <button key={x.id} type="button" className={m.post} aria-pressed={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}>
                    <span>{localTime(new Date(x.at)).slice(11)} {MKT_PLATFORMS[x.platform as MktPlatform].label}</span><b>{x.content.title}</b><span><PostState s={x.status} /></span>
                  </button>
                ))}
              </section>
            ))}
          </div>
        )}
        <p className={ui.hint}>To plan a post, open an approved video. All times are India time.</p>
      </Card>
      {p && (
        <Card title={`${MKT_PLATFORMS[p.platform as MktPlatform].label}: ${p.content.title}`} action={<button type="button" className={btn} onClick={() => onVideo(p.contentId)}>Open the video</button>}>
          <div className={ui.rowWrap}><PostState s={p.status} /><span className={ui.hint}>{[when(p.at), lang(p.content.language), p.content.city, p.campaign && `Campaign: ${p.campaign.name}${p.campaign.status === "RUNNING" ? "" : ", waits until it runs"}`, `link code ${p.code}`].filter(Boolean).join(" · ")}</span></div>
          {p.error && <p className={s.warn}>{p.error}</p>}
          <p className={s.quote} lang={p.content.language === "en" ? "en" : "hi"}>{p.caption}</p>
          {act.view}
          {me.can.manage && (
            <div className={ui.rowWrap}>
              {p.status === "PLANNED" && <button type="button" className={btn} disabled={act.busy} onClick={() => { const v = window.prompt("New time in India (YYYY-MM-DD HH:MM)", localTime(new Date(p.at)).replace("T", " "))?.trim().replace(" ", "T"); if (v && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) void run({ action: "move", at: fromLocal(v) }, "Moved."); }}>Move</button>}
              {["PLANNED", "MANUAL", "FAILED"].includes(p.status) && <button type="button" className={btnBad} disabled={act.busy} onClick={() => void run({ action: "cancel" }, "Cancelled.")}>Cancel post</button>}
              {["FAILED", "SIMULATED"].includes(p.status) && <button type="button" className={btnMain} disabled={act.busy} onClick={() => window.confirm("Try again now? If the last attempt may be online already, look at the account first.") && void run({ action: "retry" }, "Trying again.")}>Try again</button>}
              {["MANUAL", "FAILED"].includes(p.status) && <button type="button" className={btnMain} disabled={act.busy} onClick={() => { const url = window.prompt("I published it by hand. Link to the post:")?.trim(); if (url) void run({ action: "done", url }, "Marked as published."); }}>I published it</button>}
              {p.status === "PUBLISHED" && <button type="button" className={btn} disabled={act.busy} onClick={() => window.confirm("Mark as removed? It leaves our own website now. On other platforms delete it in their app.") && void run({ action: "delete" }, "Marked as removed.")}>Removed it</button>}
              {p.url && <a className={btn} href={p.url} target="_blank" rel="noreferrer">See the post</a>}
            </div>
          )}
        </Card>
      )}
    </>
  );
}
