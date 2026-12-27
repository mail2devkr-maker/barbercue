"use client";

import { useEffect, useState } from "react";
import type { ConciergePreferencesDto } from "@barbercue/shared";
import { cgApi, cgError, conciergeEnabled } from "../../lib/concierge";
import s from "./concierge.module.css";

/** The customer's own switches: what the assistant remembers, joined WhatsApp chats, delete everything. */
export function ConciergePreferences() {
  const [p, setP] = useState<ConciergePreferencesDto | null>(null);
  const [code, setCode] = useState<{ message: string; expiresAt: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { if (conciergeEnabled()) cgApi<ConciergePreferencesDto>("me").then(setP).catch(() => undefined); }, []);
  if (!p) return null;
  const run = (work: () => Promise<ConciergePreferencesDto>, done: string) => { setNote(null); work().then((v) => { setP(v); setNote(done); }).catch((e) => setNote(cgError(e))); };
  const set = (body: object) => run(() => cgApi<ConciergePreferencesDto>("me", "PATCH", body), "Saved.");
  const date = (k: "birthday" | "anniversary", label: string) => <label className={s.field}>{label} (month-day, for example 02-14)<input key={p[k]} className={s.input} defaultValue={p[k] ?? ""} pattern="\d{2}-\d{2}" onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== p[k]) set({ [k]: v }); }} /></label>;
  return (
    <section className={`${s.root} ${s.box}`} aria-label="Chat assistant">
      <h2 style={{ margin: 0 }}>Chat assistant</h2>
      <label className={s.check}><input type="checkbox" checked={p.personalization} onChange={(e) => set({ personalization: e.target.checked })} /> Remember what I like. Switching this off deletes it.</label>
      {p.personalization && <>
        <label className={s.field}>Things I like, separated by commas<input key={p.likes.join()} className={s.input} defaultValue={p.likes.join(", ")} onBlur={(e) => { const likes = e.target.value.split(",").map((x) => x.trim()).filter((x) => x.length > 1); if (likes.join() !== p.likes.join()) set({ likes }); }} /></label>
        {date("birthday", "Birthday")}{date("anniversary", "Anniversary")}
      </>}
      <div className={s.between}><span>{p.marketing ? "You agreed to offers from a salon." : "Salons do not send you offers by chat."}</span>{p.marketing && <button type="button" className={s.btn} onClick={() => set({ marketing: false })}>Stop all offers</button>}</div>
      <strong>WhatsApp</strong>
      {p.whatsappLinks.map((l) => <div key={l.id} className={s.between}><span>{l.phone}</span><button type="button" className={s.btn} onClick={() => run(() => cgApi(`me/links/${l.id}`, "DELETE"), "Removed.")}>Remove</button></div>)}
      <p className={s.muted}>Join your WhatsApp chat with this account to see your bookings there.</p>
      {code ? <p className={s.note}>Send this message to the salon on WhatsApp within 10 minutes: <strong translate="no">{code.message}</strong>. Do not share it with anyone else.</p>
        : <div className={s.actions}><button type="button" className={s.btn} onClick={() => cgApi<{ message: string; expiresAt: string }>("me/link-code", "POST").then(setCode).catch((e) => setNote(cgError(e)))}>Get a code</button></div>}
      <div className={s.actions}><button type="button" className={s.btn} onClick={() => { if (window.confirm("Delete all your chats and what the assistant remembers? Your bookings stay. This cannot be undone.")) run(async () => { await cgApi("me/data", "DELETE"); return cgApi("me"); }, "Deleted."); }}>Delete my chats</button></div>
      {note && <p className={s.note} role="status">{note}</p>}
    </section>
  );
}
