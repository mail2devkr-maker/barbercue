"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CONCIERGE_LIMITS, type ConciergeAction, type ConciergeAvailabilityDto, type ConciergeChatDto, type ConciergeMessageDto, type ConciergeSendInput } from "@barbercue/shared";
import { ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { cgError, cgId, chatAvailable, chatPhoto, chatRead, chatSend, chatStart, conciergeEnabled, listenOnce, loadChat, saveChat, type ChatKey } from "../../lib/concierge";
import { recognizerCtor } from "../../lib/voice-conversation";
import { Messages } from "./Messages";
import s from "./concierge.module.css";

/** FastQue's own chat: the home page and the country and city lists. A salon's page mounts its own. */
export function FastQueConcierge() {
  const path = usePathname() ?? "";
  return /^\/$|^\/[a-z]{2}(\/[a-z0-9-]+)?$/.test(path) ? <ConciergeChat /> : null;
}

export function ConciergeChat({ salonId }: { salonId?: string }) {
  const { user, status } = useAuth();
  const loading = status === "loading";
  const [info, setInfo] = useState<ConciergeAvailabilityDto | null>(null);
  const [open, setOpen] = useState(false);
  const [chat, setChat] = useState<ConciergeChatDto | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stopVoice, setStopVoice] = useState<(() => void) | null>(null);
  const key = useRef<ChatKey | null>(null);
  const seq = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!conciergeEnabled()) return;
    chatAvailable(salonId).then((a) => { if (a.enabled) { setInfo(a); if (loadChat(salonId)?.open) setOpen(true); } }).catch(() => undefined);
  }, [salonId]);

  const merge = useCallback((d: ConciergeChatDto) => {
    setChat((old) => {
      const rows = new Map<string, ConciergeMessageDto>((old?.conversationId === d.conversationId ? old.messages : []).map((m) => [m.id, m]));
      d.messages.forEach((m) => rows.set(m.id, m));
      return { ...d, messages: [...rows.values()].sort((a, b) => a.seq - b.seq) };
    });
    seq.current = Math.max(seq.current, ...d.messages.map((m) => m.seq));
  }, []);

  const begin = useCallback(async () => {
    const d = await chatStart(salonId);
    key.current = { id: d.conversationId, token: d.token! };
    seq.current = 0;
    saveChat(salonId, { ...key.current, open: true });
    merge(d);
  }, [merge, salonId]);

  // Open, or come back from signing in: continue this tab's chat, or start one if it is gone.
  const who = user?.id ?? null;
  useEffect(() => {
    if (!open || loading) return;
    let gone = false;
    const run = async () => {
      const saved = loadChat(salonId);
      try {
        if (!saved?.id) return await begin();
        key.current = saved;
        const d = await chatRead(saved, 0);
        if (!gone) merge(d);
      } catch (e) {
        if (gone) return;
        if (e instanceof ApiError && e.status === 404) return begin().catch((x) => setError(cgError(x)));
        setError(cgError(e));
      }
    };
    void run();
    input.current?.focus();
    return () => { gone = true; };
  }, [open, loading, who, salonId, begin, merge]);

  // A person's answer arrives by itself; quicker while a person is answering, never in a hidden tab.
  const human = chat?.state === "HUMAN";
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && key.current && !busy) chatRead(key.current, seq.current).then(merge).catch(() => undefined);
    }, human ? 5000 : 30000);
    return () => clearInterval(t);
  }, [open, human, busy, merge]);

  const count = chat?.messages.length ?? 0;
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [count, busy]);

  const run = async (work: (k: ChatKey) => Promise<ConciergeChatDto>) => {
    if (!key.current || busy) return false;
    setBusy(true);
    setError(null);
    try {
      merge(await work(key.current));
      return true;
    } catch (e) {
      setError(cgError(e));
      return false;
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  };
  // Pressing Send again after a lost answer repeats the same id, so the message counts once.
  const failed = useRef<{ body: string; id: string } | null>(null);
  const send = async (body: Omit<ConciergeSendInput, "clientMessageId">) => {
    const same = JSON.stringify(body);
    const clientMessageId = failed.current?.body === same ? failed.current.id : cgId();
    const ok = await run((k) => chatSend(k, seq.current, { clientMessageId, ...body }));
    failed.current = ok ? null : { body: same, id: clientMessageId };
    return ok;
  };
  const act = (a: ConciergeAction) => {
    if (a.id !== "location") return void send({ action: a.id });
    navigator.geolocation?.getCurrentPosition(
      (p) => void send({ location: { lat: p.coords.latitude, lng: p.coords.longitude } }),
      () => setError("Your location is not shared. Please write your city or area."),
      { timeout: 10000 },
    );
  };
  const submit = async () => {
    const t = text.trim();
    if (t && (await send({ text: t }))) setText("");
  };
  const speak = () => {
    if (stopVoice) return stopVoice();
    const stop = listenOnce(document.documentElement.lang.startsWith("hi-IN") ? "hi-IN" : "en-IN", (t) => setText((o) => `${o} ${t}`.trim().slice(0, CONCIERGE_LIMITS.maxText)), () => setStopVoice(null));
    if (stop) setStopVoice(() => stop);
    else setError("This browser cannot listen. Please write instead.");
  };
  const show = (v: boolean) => {
    setOpen(v);
    if (key.current) saveChat(salonId, { ...key.current, open: v });
    if (!v) setTimeout(() => opener.current?.focus(), 0);
  };

  if (!info) return null;
  return (
    <div className={s.root}>
      {!open && <button ref={opener} type="button" className={s.launch} onClick={() => show(true)}>Ask or book by chat</button>}
      {open && (
        <section className={s.panel} role="dialog" aria-label={info.assistantName} onKeyDown={(e) => e.key === "Escape" && show(false)}>
          <header className={s.head}>
            <div>
              <strong translate="no">{chat?.salon?.name ?? info.assistantName}</strong>
              <span className={s.muted}>{human ? "A person will answer here" : "Automated assistant"}</span>
            </div>
            {!human && <button type="button" className={s.btn} disabled={busy || !chat} onClick={() => void send({ action: "human" })}>Talk to a person</button>}
            <button type="button" className={s.btn} aria-label="Close chat" onClick={() => show(false)}>✕</button>
          </header>
          <div className={s.list} ref={list} role="log" aria-live="polite">
            {!chat && !error && <p className={s.muted}>Opening…</p>}
            {chat && <Messages messages={chat.messages} side="CUSTOMER" on={act} busy={busy} assistantName={chat.assistantName} />}
            {busy && <p className={s.muted}>Checking…</p>}
          </div>
          <footer className={s.foot}>
            {error && <p className={s.note} role="alert">{error}</p>}
            <form className={s.compose} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
              <label className={s.srOnly} htmlFor="cg-text">Your message</label>
              <textarea id="cg-text" ref={input} rows={1} className={s.input} maxLength={CONCIERGE_LIMITS.maxText} placeholder="Write your message" value={text} onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }} />
              {info.images && (
                <label className={s.btn} title="Send a hairstyle photo">
                  <span aria-hidden="true">📷</span><span className={s.srOnly}>Send a hairstyle photo</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" className={s.srOnly} disabled={busy || !chat}
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; if (f.size > CONCIERGE_LIMITS.maxImageBytes) setError("Please choose a photo smaller than 6 MB."); else void run((k) => chatPhoto(k, seq.current, f)); }} />
                </label>
              )}
              {recognizerCtor() && <button type="button" className={s.btn} aria-pressed={!!stopVoice} aria-label={stopVoice ? "Stop listening" : "Speak your message"} onClick={speak}>{stopVoice ? "■" : "🎤"}</button>}
              <button type="submit" className={`${s.btn} ${s.primary}`} disabled={busy || !chat || !text.trim()}>Send</button>
            </form>
            <p className={s.muted}>Chats are kept so the salon can help you. Please do not send card or OTP details.</p>
          </footer>
        </section>
      )}
    </div>
  );
}
