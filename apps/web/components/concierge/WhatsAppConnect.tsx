"use client";

import { useState } from "react";
import type { ConciergeWaAccountDto } from "@barbercue/shared";
import { cgApi, cgError } from "../../lib/concierge";
import s from "./concierge.module.css";

export interface WaSetup { ready: boolean; appId: string | null; configId: string | null; version: string | null; provider: string }
interface Fb { init(o: object): void; login(cb: (r: { authResponse?: { code?: string } }) => void, o: object): void }

let sdk: Promise<Fb> | null = null;
/** Meta's own script, loaded only when the owner presses Connect. */
function loadSdk(setup: WaSetup): Promise<Fb> {
  sdk ??= new Promise<Fb>((ok, no) => {
    const el = document.createElement("script");
    el.src = "https://connect.facebook.net/en_US/sdk.js";
    el.crossOrigin = "anonymous";
    el.onload = () => { const fb = (window as unknown as { FB: Fb }).FB; fb.init({ appId: setup.appId, version: setup.version, autoLogAppEvents: false, xfbml: false }); ok(fb); };
    el.onerror = () => { sdk = null; no(new Error("blocked")); };
    document.head.appendChild(el);
  });
  return sdk;
}
interface Session { type: string; event: string; data?: { phone_number_id?: string; waba_id?: string } }

/** Meta's Embedded Signup: the owner signs in on Meta's own window. FastQue never sees that password. */
async function signup(setup: WaSetup, keepApp: boolean) {
  const fb = await loadSdk(setup);
  let session: Session | null = null;
  const hear = (e: MessageEvent) => {
    let host = "";
    try { host = new URL(e.origin).hostname; } catch { return; }
    if (host !== "facebook.com" && !host.endsWith(".facebook.com")) return;
    try { const d = JSON.parse(e.data as string) as Session; if (d.type === "WA_EMBEDDED_SIGNUP") session = d; } catch { /* other Meta messages */ }
  };
  window.addEventListener("message", hear);
  try {
    const code = await new Promise<string | undefined>((ok) => fb.login((r) => ok(r.authResponse?.code), { config_id: setup.configId, response_type: "code", override_default_response_type: true, extras: { setup: {}, sessionInfoVersion: "3", ...(keepApp ? { featureType: "whatsapp_business_app_onboarding" } : {}) } }));
    const got = session as Session | null;
    if (!code || !got?.data?.phone_number_id || !got.data.waba_id) return null;
    return { code, phoneNumberId: got.data.phone_number_id, wabaId: got.data.waba_id, coexistence: got.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" };
  } finally {
    window.removeEventListener("message", hear);
  }
}

export function WhatsAppConnect({ salonId, setup, accounts, branches, onChange }: { salonId: string; setup: WaSetup; accounts: ConciergeWaAccountDto[]; branches: { id: string; name: string }[]; onChange: () => void }) {
  const [keepApp, setKeepApp] = useState(true);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setNote(null);
    try { setNote(await work()); onChange(); } catch (e) { setNote(e instanceof Error && e.message === "blocked" ? "Meta's sign-in window could not be loaded. Turn off any blocker for this page and try again." : cgError(e)); } finally { setBusy(false); }
  };
  const connect = () => run(async () => {
    const test = setup.provider === "fake";
    const got = test ? { code: "test-connection", phoneNumberId: `1${Date.now()}`, wabaId: `2${Date.now()}`, coexistence: keepApp } : await signup(setup, keepApp);
    if (!got) return "WhatsApp was not connected. You closed the window before finishing.";
    await cgApi(`salons/${salonId}/whatsapp`, "POST", { ...got, branchSalonIds: picked });
    return "WhatsApp is connected.";
  });
  const live = accounts.filter((a) => a.status !== "DISCONNECTED");
  return (
    <div className={s.grid}>
      {live.map((a) => (
        <section key={a.id} className={s.box}>
          <div className={s.between}><h2 translate="no">{a.displayPhone}</h2><span className={s.badge}>{a.status === "CONNECTED" ? "Connected" : "Needs attention"}</span></div>
          <p className={s.muted}>{[a.verifiedName, a.coexistence ? "Also works in your WhatsApp Business app" : null, a.quality && `Quality ${a.quality.toLowerCase()}`].filter(Boolean).join(" · ")}</p>
          <p className={s.muted}>Last message from Meta: {a.lastWebhookAt ? new Date(a.lastWebhookAt).toLocaleString("en-IN") : "none yet"}</p>
          {a.branchSalonIds.length > 0 && <p className={s.muted}>Also answers for: {a.branchSalonIds.map((b) => branches.find((x) => x.id === b)?.name ?? "another branch").join(", ")}</p>}
          {a.lastError && <p className={s.note}>{a.lastError}</p>}
          <div className={s.actions}>
            <button type="button" className={s.btn} disabled={busy} onClick={() => void run(async () => { await cgApi(`salons/${salonId}/whatsapp/${a.id}/check`, "POST"); return "Checked with Meta."; })}>Check now</button>
            <button type="button" className={s.btn} disabled={busy} onClick={() => { if (window.confirm(`Disconnect ${a.displayPhone}? The assistant stops answering on this number.`)) void run(async () => { await cgApi(`salons/${salonId}/whatsapp/${a.id}`, "DELETE"); return "Disconnected."; }); }}>Disconnect</button>
          </div>
        </section>
      ))}
      <section className={s.box}>
        <h2>Connect WhatsApp</h2>
        {!setup.ready ? <p className={s.note}>FastQue has not switched on WhatsApp yet. Your website chat works without it.</p> : (
          <>
            {setup.provider === "fake" && <p className={s.note}>Test mode: this makes a pretend number. No real WhatsApp is used.</p>}
            <p className={s.muted}>You sign in on Meta&apos;s own window. FastQue never sees your Facebook password. Meta may charge for messages.</p>
            <label className={s.check}><input type="checkbox" checked={keepApp} onChange={(e) => setKeepApp(e.target.checked)} /> Keep using this number in my WhatsApp Business app</label>
            {branches.length > 0 && <span className={s.muted}>This number also answers for:</span>}
            {branches.map((b) => <label key={b.id} className={s.check}><input type="checkbox" checked={picked.includes(b.id)} onChange={(e) => setPicked((o) => (e.target.checked ? [...o, b.id] : o.filter((x) => x !== b.id)))} /> <span translate="no">{b.name}</span></label>)}
            <div className={s.actions}><button type="button" className={`${s.btn} ${s.primary}`} disabled={busy} onClick={() => void connect()}>{busy ? "Please wait…" : "Connect WhatsApp"}</button></div>
          </>
        )}
        {note && <p className={s.note} role="status">{note}</p>}
      </section>
    </div>
  );
}
