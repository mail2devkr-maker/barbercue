"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { ConciergeAction, ConciergeMessageDto } from "@barbercue/shared";
import { apiFetchBlob } from "../../lib/api";
import s from "./concierge.module.css";

const outside = (href: string) => /^https:\/\//.test(href);
const dial = (href: string) => /^tel:\+?\d{8,15}$/.test(href);

function Action({ a, on, disabled }: { a: ConciergeAction; on?: (a: ConciergeAction) => void; disabled?: boolean }) {
  const cls = `${s.btn} ${a.primary ? s.primary : ""}`;
  // The server only issues FastQue paths, https map links and the salon's phone number; anything else is not made clickable.
  if (a.href && dial(a.href)) return <a className={cls} href={a.href}>{a.label}</a>;
  if (a.href && outside(a.href)) return <a className={cls} href={a.href} target="_blank" rel="noopener noreferrer">{a.label}</a>;
  if (a.href) return /^\/(?!\/)/.test(a.href) ? <Link className={cls} href={a.href}>{a.label}</Link> : null;
  return <button type="button" className={cls} disabled={disabled || !on} onClick={() => on?.(a)}>{a.label}</button>;
}

/** A customer's photo, read with the owner's own sign-in; it never has a public address. */
function PrivatePhoto({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let made: string | null = null;
    let gone = false;
    apiFetchBlob(path).then(({ blob }) => { if (!gone) setUrl((made = URL.createObjectURL(blob))); }).catch(() => undefined);
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [path]);
  // eslint-disable-next-line @next/next/no-img-element -- a private blob, not an optimisable URL
  return url ? <img src={url} alt="Photo from the customer" style={{ maxWidth: 220, borderRadius: 10 }} /> : <span className={s.muted}>Photo</span>;
}

/** The same list for the visitor (`side="CUSTOMER"`) and for the person answering. Buttons work only on the newest message. */
export function Messages({ messages, side, on, busy, photoPath, assistantName }: { messages: ConciergeMessageDto[]; side: "CUSTOMER" | "SALON"; on?: (a: ConciergeAction) => void; busy?: boolean; photoPath?: (id: string) => string; assistantName: string }) {
  const last = messages[messages.length - 1]?.id;
  return (
    <>
      {messages.map((m) => {
        const mine = side === "CUSTOMER" ? m.author === "CUSTOMER" : m.author !== "CUSTOMER";
        const live = side === "CUSTOMER" && m.id === last;
        // Someone waiting for a person may write more; the call button stays with the message that said so.
        const actions = live ? m.actions : side === "CUSTOMER" && m.actions.every((a) => a.href && dial(a.href)) ? m.actions : [];
        return (
          <div key={m.id} className={`${s.msg} ${mine ? s.mine : ""} ${m.author === "HUMAN" ? s.human : ""}`} translate="no">
            {m.author !== "CUSTOMER" && <span className={s.who}>{m.author === "HUMAN" ? "Salon team" : `${assistantName} · automated`}</span>}
            {side === "SALON" && m.author === "CUSTOMER" && <span className={s.who}>Customer</span>}
            {m.text && <div className={s.bubble}>{m.text}</div>}
            {m.hasImage && (photoPath ? <PrivatePhoto path={photoPath(m.id)} /> : <div className={s.bubble}>Photo sent</div>)}
            {m.cards.length > 0 && (
              <div className={s.cards}>
                {m.cards.map((c, i) => (
                  <div key={i} className={`${s.card} ${c.kind === "PROPOSAL" ? s.proposal : ""}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- salon photos come from several hosts */}
                    {c.imageUrl && <img src={c.imageUrl} alt="" loading="lazy" />}
                    <strong>{c.title}</strong>
                    {c.badge && <span><span className={s.badge}>{c.badge}</span></span>}
                    {c.subtitle && <span className={s.line}>{c.subtitle}</span>}
                    {c.lines?.map((l, j) => <span key={j} className={s.line}>{l}</span>)}
                    {c.action && (live || c.action.href) && <div className={s.actions}><Action a={c.action} on={on} disabled={busy} /></div>}
                  </div>
                ))}
              </div>
            )}
            {actions.length > 0 && <div className={s.actions}>{actions.map((a) => <Action key={a.id} a={a} on={on} disabled={busy} />)}</div>}
            {side === "SALON" && m.status === "FAILED" && <span className={s.badge}>Not delivered</span>}
          </div>
        );
      })}
    </>
  );
}
