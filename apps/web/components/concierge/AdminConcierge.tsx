"use client";

import { useCallback, useEffect, useState } from "react";
import { CONCIERGE_FEATURE_LABEL, CONCIERGE_FEATURES, type ConciergeFlags, type ConciergePlatformConfig } from "@barbercue/shared";
import { cgApi, cgError } from "../../lib/concierge";
import { Inbox } from "./Inbox";
import { money, Numbers, Stats, type ConciergeNumbers } from "./numbers";
import s from "./concierge.module.css";

type Admin = ConciergeNumbers & {
  flags: ConciergeFlags; config: ConciergePlatformConfig; salonsOn: number; whatsapp: Record<string, number>; replies: number;
  models: { provider: string | null; model: string | null; calls: number; inputTokens: number; outputTokens: number; usd: number }[];
  cost: { modelPaise: number; whatsappPaise: number; whatsappMessages: number; whatsappUnpriced: number; perBookingPaise: number | null };
  topSalons: { salonId: string; name: string; city: string; conversations: number }[]; cities: { name: string; conversations: number }[];
  deadJobs: { id: string; kind: string; lastError: string | null; createdAt: string }[]; events: Record<string, number>;
};
const lines = (t: string) => t.split(/[\s,]+/).filter(Boolean);

export function AdminConcierge() {
  const [tab, setTab] = useState("overview");
  const [days, setDays] = useState(30);
  const [a, setA] = useState<Admin | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [credit, setCredit] = useState({ salonId: "", messages: "500", note: "" });
  const load = useCallback(() => cgApi<Admin>(`admin?days=${days}`).then(setA).catch((e) => setNote(cgError(e))), [days]);
  useEffect(() => { void load(); }, [load]);
  const act = async (work: () => Promise<unknown>, done = "Saved.") => { setNote(null); try { await work(); setNote(done); await load(); } catch (e) { setNote(cgError(e)); } };
  const set = (p: unknown) => act(() => cgApi("admin/config", "PATCH", p));

  if (!a) return <div className={`${s.root} ${s.dark} ${s.page}`}><h1>AI Concierge</h1><p className={s.muted}>{note ?? "Loading…"}</p></div>;
  const c = a.config;
  const num = (group: "limits" | "whatsappRates", k: string, label: string, optional = false) => {
    const v = (c[group] as unknown as Record<string, number | null>)[k];
    return <label key={k} className={s.field}>{label}<input key={String(v)} className={s.input} type="number" step="any" defaultValue={v ?? ""} placeholder={optional ? "Not entered" : undefined} onBlur={(e) => { const n = e.target.value === "" ? null : Number(e.target.value); if (n !== v && (n !== null || optional)) void set({ [group]: { [k]: n } }); }} /></label>;
  };
  return (
    <div className={`${s.root} ${s.dark} ${s.page}`}>
      <h1>AI Concierge</h1>
      <nav className={s.tabs} aria-label="Sections">{[["overview", "Overview"], ["rollout", "Rollout and limits"], ["support", "FastQue support chats"]].map(([id, l]) => <button key={id} type="button" className={`${s.btn} ${tab === id ? s.primary : ""}`} aria-pressed={tab === id} onClick={() => { setTab(id); setNote(null); }}>{l}</button>)}</nav>
      {note && <p className={s.note} role="status">{note}</p>}

      {tab === "overview" && <>
        <p className={s.muted}>Server switches: {Object.entries(a.flags).map(([k, v]) => `${k.replace(/^CONCIERGE_|_?ENABLED$/g, "").toLowerCase() || "concierge"} ${v ? "on" : "off"}`).join(" · ")}. They are changed on the server, not here.</p>
        <div className={s.actions}>{[7, 30, 90].map((d) => <button key={d} type="button" className={`${s.btn} ${d === days ? s.primary : ""}`} aria-pressed={d === days} onClick={() => setDays(d)}>{d} days</button>)}</div>
        <Stats rows={[
          ["Salons switched on", a.salonsOn], ["WhatsApp numbers connected", a.whatsapp.CONNECTED ?? 0, `${a.whatsapp.ERROR ?? 0} need attention`], ["Assistant answers", a.replies],
          ["AI model cost", money(a.cost.modelPaise)], ["WhatsApp cost", a.cost.whatsappUnpriced && !a.cost.whatsappPaise ? "Not known" : money(a.cost.whatsappPaise), a.cost.whatsappUnpriced ? `${a.cost.whatsappUnpriced} of ${a.cost.whatsappMessages} messages have no price entered` : undefined],
          ["Cost per booking", a.cost.perBookingPaise === null ? "No data yet" : money(a.cost.perBookingPaise), a.cost.whatsappUnpriced ? "Without the unpriced messages" : undefined], ["Attempts to misuse it", a.events.INJECTION_BLOCKED ?? 0, `${a.events.LINK_FAILED ?? 0} wrong account codes on WhatsApp`],
        ]} />
        <Numbers n={a} />
        <section className={s.box}><h2>AI models</h2>{a.models.length ? <div className={s.scroll}><table className={s.table}><thead><tr><th>Provider</th><th>Model</th><th>Calls</th><th>Tokens in / out</th><th>Cost</th></tr></thead><tbody>{a.models.map((m) => <tr key={`${m.provider}${m.model}`}><td>{m.provider}</td><td>{m.model}</td><td>{m.calls}</td><td>{m.inputTokens} / {m.outputTokens}</td><td>US${m.usd.toFixed(4)}</td></tr>)}</tbody></table></div> : <p className={s.muted}>No model has been used. Answers come from fixed rules.</p>}</section>
        <div className={s.grid}>
          <section className={s.box}><h2>Busiest salons</h2>{a.topSalons.map((x) => <div key={x.salonId} className={s.between}><span>{x.name} · {x.city}</span><b>{x.conversations}</b></div>)}{!a.topSalons.length && <p className={s.muted}>No data yet</p>}</section>
          <section className={s.box}><h2>Cities</h2>{a.cities.map((x) => <div key={x.name} className={s.between}><span>{x.name}</span><b>{x.conversations}</b></div>)}{!a.cities.length && <p className={s.muted}>No data yet</p>}</section>
          <section className={s.box}><h2>Work that failed</h2>{a.deadJobs.map((j) => <div key={j.id} className={s.between}><span>{j.kind}: {j.lastError ?? "unknown"}</span><button type="button" className={s.btn} onClick={() => void act(() => cgApi(`admin/jobs/${j.id}/retry`, "POST"), "Trying again.")}>Try again</button></div>)}{!a.deadJobs.length && <p className={s.muted}>Nothing failed.</p>}</section>
        </div>
      </>}

      {tab === "rollout" && <div className={s.grid}>
        <section className={s.box}><h2>Who can use it</h2>
          <label className={s.field}>Salons<select className={s.input} value={c.rollout.mode} onChange={(e) => void set({ rollout: { mode: e.target.value } })}><option value="NONE">No salon</option><option value="SELECTED">Only the ones below</option><option value="ALL">Every salon</option></select></label>
          <label className={s.field}>Salon IDs<textarea key={c.rollout.salonIds.join()} className={s.input} rows={3} defaultValue={c.rollout.salonIds.join("\n")} onBlur={(e) => { const v = lines(e.target.value); if (v.join() !== c.rollout.salonIds.join()) void set({ rollout: { salonIds: v } }); }} /></label>
          <label className={s.field}>City names in links, for example ghaziabad<textarea key={c.rollout.citySlugs.join()} className={s.input} rows={2} defaultValue={c.rollout.citySlugs.join("\n")} onBlur={(e) => { const v = lines(e.target.value); if (v.join() !== c.rollout.citySlugs.join()) void set({ rollout: { citySlugs: v } }); }} /></label>
          <label className={s.check}><input type="checkbox" checked={c.rollout.globalChat} onChange={(e) => void set({ rollout: { globalChat: e.target.checked } })} /> Show FastQue&apos;s own chat on the home page</label>
          <p className={s.muted}>Each owner still has to switch it on for their salon.</p>
        </section>
        <section className={s.box}><h2>Features for all salons</h2>{CONCIERGE_FEATURES.map((f) => <label key={f} className={s.check}><input type="checkbox" checked={c.features[f]} onChange={(e) => void set({ features: { [f]: e.target.checked } })} /> {CONCIERGE_FEATURE_LABEL[f]}</label>)}</section>
        <section className={s.box}><h2>Limits</h2>{num("limits", "repliesPerSalonPerMonth", "Answers per salon per month")}{num("limits", "messagesPerConversationPerDay", "Messages per chat per day")}{num("limits", "modelCallsPerConversationPerDay", "AI model calls per chat per day")}</section>
        <section className={s.box}><h2>What Meta charges (paise per message)</h2>
          <p className={s.muted}>Copy these from Meta&apos;s current rate card for India. Until then the cost is shown as unknown.</p>
          {num("whatsappRates", "marketingPaise", "Marketing message", true)}{num("whatsappRates", "utilityPaise", "Utility message", true)}{num("whatsappRates", "servicePaise", "Service message", true)}{num("whatsappRates", "freeServicePerNumberPerMonth", "Free service messages per number each month")}
          <label className={s.field}>Checked on<input key={c.whatsappRates.checkedOn} className={s.input} type="date" defaultValue={c.whatsappRates.checkedOn ?? ""} onBlur={(e) => { const v = e.target.value || null; if (v !== c.whatsappRates.checkedOn) void set({ whatsappRates: { checkedOn: v } }); }} /></label>
        </section>
        <section className={s.box}><h2>Give a salon more answers</h2>
          <label className={s.field}>Salon ID<input className={s.input} value={credit.salonId} onChange={(e) => setCredit({ ...credit, salonId: e.target.value.trim() })} /></label>
          <label className={s.field}>Extra answers<input className={s.input} type="number" min={1} value={credit.messages} onChange={(e) => setCredit({ ...credit, messages: e.target.value })} /></label>
          <label className={s.field}>Reason<input className={s.input} maxLength={200} value={credit.note} onChange={(e) => setCredit({ ...credit, note: e.target.value })} /></label>
          <div className={s.actions}><button type="button" className={`${s.btn} ${s.primary}`} disabled={!credit.salonId || credit.note.trim().length < 3} onClick={() => void act(() => cgApi("admin/credits", "POST", { salonId: credit.salonId, messages: Number(credit.messages), note: credit.note }), "Added.")}>Add</button></div>
        </section>
      </div>}

      {tab === "support" && <Inbox base="admin/support" />}
    </div>
  );
}
