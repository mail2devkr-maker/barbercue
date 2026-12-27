"use client";

import { useCallback, useEffect, useState } from "react";
import type { ConciergeChatDto, ConciergeInboxItemDto, ConciergeState } from "@barbercue/shared";
import { CONCIERGE_HANDOVER_LABEL } from "@barbercue/shared";
import { cgApi, cgError, cgId } from "../../lib/concierge";
import { Messages } from "./Messages";
import s from "./concierge.module.css";

type Thread = ConciergeChatDto & { channel: string; needsHuman: boolean; reason: string | null; contactPhone: string | null; windowOpen: boolean };
const STATE: Record<ConciergeState, string> = { AI: "Assistant answers", HUMAN: "You answer", PAUSED: "Paused", CLOSED: "Closed" };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** The live inbox for a salon (`base` = salons/:id/inbox) or FastQue's own chat (admin/support). */
export function Inbox({ base, photos }: { base: string; photos?: boolean }) {
  const [rows, setRows] = useState<ConciergeInboxItemDto[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [id, setId] = useState<string | null>(null);
  const [t, setT] = useState<Thread | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = useCallback((cursor?: string) => {
    const q = new URLSearchParams({ ...(waiting ? { needsHuman: "true" } : {}), ...(cursor ? { cursor } : {}) });
    return cgApi<{ items: ConciergeInboxItemDto[]; nextCursor: string | null }>(`${base}?${q}`)
      .then((r) => { setRows((o) => (cursor && o ? [...o, ...r.items] : r.items)); setNext(r.nextCursor); })
      .catch((e) => setError(cgError(e)));
  }, [base, waiting]);
  const read = useCallback((cid: string) => cgApi<Thread>(`${base}/${cid}`).then(setT).catch((e) => setError(cgError(e))), [base]);

  useEffect(() => {
    void list();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void list(); }, 20000);
    return () => clearInterval(timer);
  }, [list]);
  useEffect(() => {
    if (!id) return;
    void read(id);
    const timer = setInterval(() => { if (document.visibilityState === "visible") void read(id); }, 5000);
    return () => clearInterval(timer);
  }, [id, read]);

  const go = async (path: string, body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await cgApi(`${base}/${id}/${path}`, "POST", body);
      setText((o) => (path === "reply" ? "" : o));
      await Promise.all([read(id!), list()]);
    } catch (e) {
      setError(cgError(e));
    } finally {
      setBusy(false);
    }
  };
  const chat = t && t.conversationId === id ? t : null;
  const closed = chat?.channel === "WHATSAPP" && !chat.windowOpen;

  return (
    <div className={`${s.inbox} ${id ? s.open : ""}`}>
      <div className={s.rows}>
        <label className={s.check}><input type="checkbox" checked={waiting} onChange={(e) => setWaiting(e.target.checked)} /> Only chats waiting for a person</label>
        {rows?.length === 0 && <p className={s.muted}>{waiting ? "Nobody is waiting." : "No chats yet."}</p>}
        {rows?.map((r) => (
          <button key={r.id} type="button" className={s.row} aria-current={r.id === id} onClick={() => { setId(r.id); setError(null); }}>
            <span className={s.between}><strong translate="no">{r.who}</strong><span className={s.muted}>{when(r.lastAt)}</span></span>
            <span className={s.muted} translate="no">{r.lastText || "Photo"}</span>
            <span className={s.actions}><span className={s.muted}>{r.channel === "WHATSAPP" ? "WhatsApp" : "Website"} · {STATE[r.state]}</span>{r.needsHuman && <span className={s.badge}>Needs you</span>}</span>
          </button>
        ))}
        {next && <button type="button" className={s.btn} onClick={() => void list(next)}>Older chats</button>}
      </div>
      <div>
        {error && <p className={s.note} role="alert">{error}</p>}
        {!id && <p className={s.muted}>Choose a chat to read it.</p>}
        {id && !chat && !error && <p className={s.muted}>Opening…</p>}
        {chat && (
          <section className={s.thread} aria-label="Chat">
            <header className={s.head}>
              <div><strong>{STATE[chat.state]}</strong><span className={s.muted}>{[chat.channel === "WHATSAPP" ? "WhatsApp" : "Website", chat.contactPhone && `+${chat.contactPhone}`, chat.reason && (CONCIERGE_HANDOVER_LABEL[chat.reason]?.en ?? null)].filter(Boolean).join(" · ")}</span></div>
              <button type="button" className={s.btn} onClick={() => setId(null)}>Back</button>
            </header>
            <div className={s.list} role="log"><Messages messages={chat.messages} side="SALON" assistantName={chat.assistantName} photoPath={photos ? (m) => `concierge/${base}/${id}/photo/${m}` : undefined} /></div>
            <footer className={s.foot}>
              <div className={s.actions}>
                {chat.state !== "HUMAN" && <button type="button" className={`${s.btn} ${s.primary}`} disabled={busy} onClick={() => void go("state", { state: "HUMAN" })}>Take over</button>}
                {chat.state !== "AI" && <button type="button" className={s.btn} disabled={busy} onClick={() => void go("state", { state: "AI" })}>Give back to the assistant</button>}
                {chat.state !== "CLOSED" && <button type="button" className={s.btn} disabled={busy} onClick={() => void go("state", { state: "CLOSED" })}>Close chat</button>}
              </div>
              {closed && <p className={s.note}>WhatsApp allows a reply only within 24 hours of the customer&apos;s last message.</p>}
              <form className={s.compose} onSubmit={(e) => { e.preventDefault(); if (text.trim()) void go("reply", { text: text.trim(), clientMessageId: cgId() }); }}>
                <label className={s.srOnly} htmlFor="cg-reply">Your reply</label>
                <textarea id="cg-reply" rows={1} className={s.input} maxLength={2000} disabled={closed} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a reply. The assistant stops while you answer." />
                <button type="submit" className={`${s.btn} ${s.primary}`} disabled={busy || closed || !text.trim()}>Send</button>
              </form>
            </footer>
          </section>
        )}
      </div>
    </div>
  );
}
