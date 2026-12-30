"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  LEAD_BUSINESS_CATEGORIES,
  SALON_CHECK_OUTCOMES,
  SALON_OWN_PHOTOS_MAX,
  SALON_OWN_PHOTO_SOURCES,
  SALON_REQUEST_MAX_CALLS,
  SALON_REQUEST_OUTCOMES,
  type HooterDto,
  type LeadBusinessCategory,
  type SalonCheckOutcome,
  type SalonDeskCheckDto,
  type SalonDeskDto,
  type SalonDeskRequestDto,
  type SalonIndiaStateDto,
  type SalonListingStatus,
  type SalonOwnPhotoSource,
  type SalonRequestOutcome,
} from "@barbercue/shared";
import { apiFetch } from "../../../lib/api";
import { fromIst, placeText, rupees, spokenSpan, toIst, toMinute, visitSpan, visitTime } from "../../../lib/salon-requests";
import { useApi, useRun, when } from "../../../lib/use-api";
import { SALON_INVITE_LANGUAGES, salonInviteWhatsAppText, whatsappLink, type SalonInviteLanguage } from "../../../lib/whatsapp";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import inv from "../inventory/admin-inventory.module.css";
import { Card, Loading, Problem, Stat, btn, btnMain, num } from "../lead-intel/lead-ui";
import s from "./salon-desk.module.css";

// The calling screen for salons that have not joined FastQue. It dials nobody by itself: a person
// taps the number, talks to the salon from their own phone and records the answer here.

const API = "admin/salon-desk";
const send = (path: string, body: unknown = {}) => apiFetch(`${API}/${path}`, { method: "POST", body: JSON.stringify(body) });
/** The lists of salons: by their state, and all of India for admins and co-founders. */
type List = SalonListingStatus | "INDIA";
const LISTS: Record<List, string> = { TO_CHECK: "Details not checked", LISTED: "Details checked", HIDDEN: "Not shown", INDIA: "All India" };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const kind = (k: string) => LEAD_BUSINESS_CATEGORIES[k as LeadBusinessCategory] ?? k;
const outcomeText = (o: string) => SALON_CHECK_OUTCOMES[o as SalonCheckOutcome] ?? SALON_REQUEST_OUTCOMES[o as SalonRequestOutcome] ?? o;

const Phone = ({ n }: { n: string | null }) => (n ? <a className={`${btnMain} ${s.phone}`} href={`tel:${n}`} translate="no">{n}</a> : <span className={ui.hint}>Do not call</span>);
/** What the caller says, in the language spoken on the phone. */
const Script = ({ children }: { children: ReactNode }) => <p className={s.script} lang="hi" translate="no">{children}</p>;

export function SalonDesk() {
  const [tab, setTab] = useState<"requests" | List>("requests");
  const { data: d, error, load } = useApi<SalonDeskDto>(API);
  // A new request should appear without a reload while the screen is open and visible.
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 60_000);
    return () => clearInterval(t);
  }, [load]);
  const lists = (Object.keys(LISTS) as List[]).filter((k) => k !== "INDIA" || d?.allIndia);
  const tabs: Array<["requests" | List, string]> = [["requests", "Customer requests"], ...lists.map((k): [List, string] => [k, LISTS[k]])];
  return (
    <main className={ui.grid} aria-labelledby="sd-title">
      <div className={ui.pageHead}>
        <div>
          <div className={ui.eyebrow}>Sales</div>
          <h1 id="sd-title" className={ui.pageTitle}>Salon Calls</h1>
          <p className={ui.pageSub}>When a customer asks for a time at a salon that has not joined FastQue, call the salon and record its answer. Tap a number to call from your phone.</p>
        </div>
      </div>
      {!d ? (error ? <Problem text={error} /> : <Loading />) : (
        <>
          {!d.callsOpen && <p className={s.warn} role="status">Please do not call now. Calls are made from 10 AM to 7 PM.</p>}
          {!d.canCall && <p className={ui.hint}>Your account can look, but not record calls.</p>}
          <div className={ui.statGrid}>
            <Stat label="Waiting for an answer" value={num(d.counts.asking)} />
            <Stat label="Confirmed by salons" value={num(d.counts.confirmed)} hint={`${num(d.counts.notDone)} not possible`} />
            <Stat label="Shown to customers" value={num(d.counts.shown)} />
            <Stat label="Details not checked" value={num(d.counts.toCheck)} />
          </div>
          <div className={s.tabs} role="tablist" aria-label="Salon call lists">
            {tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={`${inv.tab} ${tab === id ? inv.tabOn : ""}`} onClick={() => setTab(id)}>{label}</button>)}
          </div>
          {tab === "requests" ? <><Requests d={d} reload={load} />{d.canCall && <Hooters />}</> : <Salons key={tab} list={tab} canCall={d.canCall} reload={load} />}
        </>
      )}
    </main>
  );
}

function Requests({ d, reload }: { d: SalonDeskDto; reload: () => Promise<void> }) {
  const groups: Array<[string, SalonDeskRequestDto[]]> = [
    ["Tell the salon about a cancelled visit", d.requests.filter((r) => r.tellSalon)],
    ["Call now", d.requests.filter((r) => r.status === "ASKING")],
    ["Waiting for the customer", d.requests.filter((r) => r.status === "OTHER_TIME")],
    ["Confirmed visits", d.requests.filter((r) => r.status === "CONFIRMED")],
  ];
  if (!d.requests.length) return <Card title="Customer requests"><p className={ui.hint}>No open requests.</p></Card>;
  return <>{groups.filter(([, l]) => l.length).map(([title, l]) => <Card key={title} title={title}><ul className={s.list}>{l.map((r) => <RequestRow key={`${r.id}:${r.wantedAt}`} r={r} canCall={d.canCall} reload={reload} />)}</ul></Card>)}</>;
}

function RequestRow({ r, canCall, reload }: { r: SalonDeskRequestDto; canCall: boolean; reload: () => Promise<void> }) {
  const { busy, run, message } = useRun();
  const [outcome, setOutcome] = useState<SalonRequestOutcome | "">("");
  const [first] = useState(() => toIst(new Date())[0]);
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const t = (k: string) => String(f.get(k) ?? "").trim();
    void run(async () => {
      const visitAt = outcome === "YES" && r.wantedUntil && t("exact") ? fromIst(toIst(new Date(r.wantedAt))[0], t("exact")) : null;
      const otherTime = outcome === "OTHER_TIME" ? fromIst(t("date"), t("time")) : null;
      await send(`requests/${r.id}/call`, { outcome, askedAt: r.wantedAt, otherTime, visitAt, priceNote: t("price") || null, note: t("note") || null }).finally(reload);
    });
  };
  return (
    <li className={s.item}>
      <div className={s.head}>
        <div>
          <strong translate="no">{r.salonName}</strong>
          <p className={ui.hint} translate="no">{r.salonArea}</p>
          <p><strong translate="no">{r.service} · {visitSpan(r)}</strong></p>
          <p className={ui.hint}><span>Customer:</span> <span translate="no">{[r.customerName ?? "—", r.note].filter(Boolean).join(" · ")}</span></p>
          {r.customerPhone && <p><span>Tell the customer:</span> <a className={s.phone} href={`tel:${r.customerPhone}`} translate="no">{r.customerPhone}</a> <span className={ui.hint}>Do not give this number to the salon.</span></p>}
          {r.takenBy && r.takenAt && <p><span>Taken by:</span> <strong translate="no">{r.takenBy} · {visitTime(r.takenAt)}</strong></p>}
          {r.listPrice !== null && <p><span>Price on the list:</span> <span>{rupees(r.listPrice, r.listPriceFrom)}</span></p>}
          {r.otherTime && <p><span>Offered time:</span> <span translate="no">{visitTime(r.otherTime)}</span></p>}
          {r.priceNote && <p><span>Price told by the salon:</span> <span translate="no">{/^\d+$/.test(r.priceNote) ? rupees(Number(r.priceNote), false) : r.priceNote}</span></p>}
        </div>
        <Phone n={r.phone} />
      </div>
      {r.tellSalon && (
        <>
          <Script>नमस्ते, मैं FastQue से बोल रहा/रही हूँ। {first1(r) ?? "हमारे ग्राहक"} की {spokenSpan(r)} वाली {r.service} की विज़िट रद्द हो गई है। आपको बताने के लिए फ़ोन किया, धन्यवाद।</Script>
          {canCall && <button type="button" className={btnMain} disabled={busy} onClick={() => void run(async () => { await send(`requests/${r.id}/told`).finally(reload); })}>The salon knows</button>}
        </>
      )}
      {r.status === "ASKING" && (
        <>
          <Script>नमस्ते, मैं FastQue से बोल रहा/रही हूँ। हमारे एक ग्राहक{first1(r) ? `, ${first1(r)},` : ""} आपके यहाँ {spokenSpan(r)} {r.service} के लिए आना चाहते हैं। क्या आप यह सर्विस दे पाएँगे? ठीक कितने बजे आएँ? {r.listPrice !== null ? `दाम ₹${r.listPrice.toLocaleString("en-IN")} ${r.listPriceFrom ? "से शुरू है न? पूरा कितना लगेगा?" : "ही लगेगा न?"}` : "दाम कितना लगेगा?"}</Script>
          <p className={ui.hint}><span>Calls made:</span> <span translate="no">{r.calls} / {SALON_REQUEST_MAX_CALLS}</span></p>
          {canCall && (
            <form className={s.form} onSubmit={save}>
              <Choices all={SALON_REQUEST_OUTCOMES} value={outcome} onPick={setOutcome} />
              {outcome === "OTHER_TIME" && <><label>Day<input name="date" type="date" required min={first} defaultValue={toIst(new Date(r.wantedAt))[0]} /></label><label>Time<input name="time" type="time" required step={300} /></label></>}
              {outcome === "YES" && r.wantedUntil && <label>Exact time the salon gave<input name="exact" type="time" step={300} min={toIst(new Date(r.wantedAt))[1]} max={toIst(new Date(r.wantedUntil))[1]} /></label>}
              {(outcome === "YES" || outcome === "OTHER_TIME") && <label>Price the salon told<input name="price" maxLength={120} /></label>}
              {outcome && <label>Note for the team<input name="note" maxLength={500} /></label>}
              {outcome && <button type="submit" className={btnMain} disabled={busy}>Save and tell the customer</button>}
            </form>
          )}
        </>
      )}
      {message && !message.ok && <p className={c.error} role="alert">{message.text}</p>}
    </li>
  );
}

/** The laptops that sound for a new booking. Each has its own code, shown once. */
function Hooters() {
  const { data, error, load } = useApi<HooterDto[]>(`${API}/hooters`);
  const { busy, run, message } = useRun();
  const [code, setCode] = useState<string | null>(null);
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    const name = String(new FormData(el).get("name") ?? "").trim();
    void run(async () => {
      setCode((await apiFetch<{ code: string }>(`${API}/hooters`, { method: "POST", body: JSON.stringify({ name }) })).code);
      el.reset();
      await load();
    });
  };
  const remove = (x: HooterDto) => {
    if (window.confirm(`Remove ${x.name}? This laptop will not sound any more.`)) void run(async () => { await apiFetch(`${API}/hooters/${x.id}`, { method: "DELETE" }); await load(); });
  };
  return (
    <Card title="Booking hooter">
      <p className={ui.hint}>The hooter program sounds on every laptop below when a booking comes. The first person to press OK gets the phone numbers, and the other laptops stop.</p>
      <form className={s.form} onSubmit={add}>
        <label>Name of the person who calls<input name="name" required minLength={2} maxLength={60} autoComplete="off" /></label>
        <button type="submit" className={btnMain} disabled={busy}>Make a code for this laptop</button>
      </form>
      {code && (
        <div role="status">
          <p>Copy this code into the hooter program. It is shown only once. Do not share it.</p>
          <p className={s.head}><code translate="no">{code}</code> <button type="button" className={btn} onClick={() => void navigator.clipboard.writeText(code)}>Copy</button></p>
        </div>
      )}
      <Problem text={error} />
      {message && !message.ok && <p className={c.error} role="alert">{message.text}</p>}
      <ul className={s.list}>
        {data?.map((x) => (
          <li key={x.id} className={s.item}>
            <div className={s.head}>
              <div><strong translate="no">{x.name}</strong><p className={ui.hint}>{x.lastSeenAt ? <><span>Last seen:</span> <span translate="no">{when(x.lastSeenAt)}</span></> : "Not seen yet"}</p></div>
              <button type="button" className={btn} disabled={busy} onClick={() => remove(x)}>Remove</button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The salon hears the first name only. */
const first1 = (r: SalonDeskRequestDto) => r.customerName?.trim().split(/\s+/)[0] ?? null;

function Choices<T extends string>({ all, value, onPick }: { all: Record<T, string>; value: T | ""; onPick: (v: T) => void }) {
  return (
    <div className={s.choices} role="group" aria-label="What did the salon say?">
      {(Object.keys(all) as T[]).map((k) => <button key={k} type="button" aria-pressed={value === k} className={value === k ? btnMain : btn} onClick={() => onPick(k)}>{all[k]}</button>)}
    </div>
  );
}

function Salons({ list, canCall, reload }: { list: List; canCall: boolean; reload: () => Promise<void> }) {
  const india = list === "INDIA";
  const [f, setF] = useState<Record<string, string>>({});
  const { data: states } = useApi<SalonIndiaStateDto[]>(india ? `${API}/india/states` : null);
  const [language, setLanguage] = useState<SalonInviteLanguage>("hi");
  const [page, setPage] = useState(1);
  const q = new URLSearchParams({ ...(india ? {} : { status: list }), page: String(page), ...f });
  const { data, error, load } = useApi<{ items: SalonDeskCheckDto[]; total: number }>(`${API}/${india ? "india" : "salons"}?${q}`);
  const again = async () => { await Promise.all([load(), reload()]); };
  const find = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPage(1);
    setF(Object.fromEntries([...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v)));
  };
  return (
    <Card title={LISTS[list]}>
      {india && <p className={ui.hint}>Salons from open business lists. Only admins and co-founders see them, customers never. When you record a call or open a WhatsApp message, the salon moves to the other lists. <span translate="no">Overture Maps, © OpenStreetMap contributors</span></p>}
      <form className={s.form} onSubmit={find}>
        {india && <label>State<select name="state"><option value="">All states</option>{states?.map((x) => <option key={x.state} value={x.state} translate="no">{x.state} ({num(x.salons)})</option>)}</select></label>}
        <label>Salon name<input name="name" maxLength={120} /></label>
        <label>City<input name="city" maxLength={80} /></label>
        {india ? <label>Address or PIN code<input name="area" maxLength={120} /></label> : (
          <>
            <label>Area or sector<input name="locality" maxLength={120} /></label>
            <label className={s.tick}><input type="checkbox" name="photos" value="1" /> <span>Only with photos</span></label>
            <label className={s.tick}><input type="checkbox" name="whatsapp" value="0" /> <span>No WhatsApp message yet</span></label>
          </>
        )}
        <button type="submit" className={btn}>Show</button>
      </form>
      {india && data && <p className={ui.hint} role="status"><span>Salons found:</span> <strong translate="no">{num(data.total)}</strong></p>}
      {list !== "HIDDEN" && !india && <p className={ui.hint}>Customers see a salon only when it has a real photo here.</p>}
      {list !== "HIDDEN" && canCall && (
        <details className={s.wide}>
          <summary>WhatsApp message</summary>
          <div className={s.choices} role="group" aria-label="Language of the message">
            {(Object.keys(SALON_INVITE_LANGUAGES) as SalonInviteLanguage[]).map((k) => <button key={k} type="button" aria-pressed={language === k} className={language === k ? btnMain : btn} translate="no" onClick={() => setLanguage(k)}>{SALON_INVITE_LANGUAGES[k]}</button>)}
          </div>
          <p className={`${s.script} ${s.message}`} translate="no">{salonInviteWhatsAppText("Salon name", language)}</p>
          <p className={ui.hint}>The WhatsApp button opens this message for the salon; you press Send. Call first and send it to salons that say yes: WhatsApp can block a number that writes to many strangers.</p>
        </details>
      )}
      {list === "TO_CHECK" && <p className={ui.hint}>These calls are optional. They add opening hours and prices, and a salon that refuses is not shown any more.</p>}
      {list === "TO_CHECK" && <Script>नमस्ते, मैं FastQue से बोल रहा/रही हूँ। हम ग्राहकों को उनके आसपास के सलून दिखाते हैं, आपका सलून भी। कोई ग्राहक समय माँगे तो हम आपको फ़ोन करके पूछेंगे। इसका कोई पैसा नहीं है। आपका सलून कितने बजे खुलता और बंद होता है? किस दिन छुट्टी रहती है? हेयरकट, शेव, फ़ेशियल जैसी सर्विस के दाम क्या हैं? आप नहीं चाहते तो हम आपका सलून हटा देंगे।</Script>}
      <Problem text={error} />
      {!data && !error && <Loading />}
      {data?.items.length === 0 && <p className={ui.hint}>No salons here.</p>}
      <ul className={s.list}>{data?.items.map((x) => <SalonRow key={x.prospectId} x={x} canCall={canCall} reload={again} language={language} />)}</ul>
      {data && data.total > 25 && (
        <div className={s.choices}>
          <button type="button" className={btn} disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span className={ui.hint} translate="no">{page} / {Math.ceil(data.total / 25)}</span>
          <button type="button" className={btn} disabled={page * 25 >= data.total} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </Card>
  );
}

function SalonRow({ x, canCall, reload, language }: { x: SalonDeskCheckDto; canCall: boolean; reload: () => Promise<void>; language: SalonInviteLanguage }) {
  const { busy, run, message } = useRun();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<SalonCheckOutcome | "">("");
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const t = (k: string) => String(f.get(k) ?? "").trim();
    void run(async () => {
      await send(`salons/${x.prospectId}/check`, { outcome, openMinute: toMinute(t("open")), closeMinute: toMinute(t("close")), closedDays: f.getAll("day").map(Number), priceNote: t("price") || null, menu: t("menu") || null, note: t("note") || null });
      setOpen(false);
      setOutcome("");
      await reload();
    });
  };
  const time = (m: number | null) => (m === null ? "" : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  return (
    <li className={s.item}>
      <div className={s.head}>
        <div>
          <strong translate="no">{x.name}</strong> <span className={ui.hint}>{kind(x.category)}</span>
          {x.status !== "HIDDEN" && <p className={x.live ? s.live : ui.hint}>{x.live ? "Customers can see this salon" : x.teamOnly ? "Only admins and co-founders see this salon" : x.photos.length ? "Not shown: its name, number or address does not fit" : "Not shown to customers: no photo yet"}</p>}
          <p className={ui.hint} translate="no">{placeText(x)}</p>
          {x.lastOutcome && <p className={ui.hint}><span>Last call:</span> <span>{outcomeText(x.lastOutcome)}</span> <span translate="no">({when(x.lastCallAt)}, {x.calls})</span></p>}
          {x.whatsapp && <p className={ui.hint}><span>WhatsApp message opened:</span> <span translate="no">{[x.whatsapp.by, when(x.whatsapp.at)].filter(Boolean).join(", ")}</span></p>}
          {x.removalAsked && <p className={c.error}><span>Asked to be removed:</span> <span translate="no">{x.removalAsked}</span></p>}
        </div>
        <Phone n={x.phone || null} />
      </div>
      {canCall && x.status !== "HIDDEN" && x.phone && (
        // Landlines have no WhatsApp.
        /^\+91[6-9]/.test(x.phone)
          ? <a className={`${btn} ${s.whatsapp}`} href={whatsappLink(salonInviteWhatsAppText(x.name, language), x.phone)} target="_blank" rel="noopener noreferrer" onClick={() => void run(async () => { await send(`salons/${x.prospectId}/whatsapp`); await reload(); })}>{x.whatsapp ? "WhatsApp again" : "WhatsApp message"}</a>
          : <p className={ui.hint}>Not a mobile number: no WhatsApp</p>
      )}
      {x.status !== "HIDDEN" && <Photos x={x} canAdd={canCall} reload={reload} />}
      {canCall && x.phone && <button type="button" className={btn} aria-expanded={open} onClick={() => setOpen(!open)}>Record the call</button>}
      {open && (
        <form className={s.form} onSubmit={save}>
          <Choices all={SALON_CHECK_OUTCOMES} value={outcome} onPick={setOutcome} />
          {outcome === "YES" && (
            <>
              <label>Opens at<input name="open" type="time" defaultValue={time(x.hours.openMinute)} /></label>
              <label>Closes at<input name="close" type="time" defaultValue={time(x.hours.closeMinute)} /></label>
              <fieldset className={s.days}><legend>Closed on</legend>{DAYS.map((d, i) => <label key={d}><input type="checkbox" name="day" value={i} defaultChecked={x.hours.closedDays.includes(i)} /> <span>{d}</span></label>)}</fieldset>
              <label>Prices, for example Haircut ₹150<input name="price" maxLength={300} defaultValue={x.priceNote ?? ""} /></label>
              <label className={s.menu}>Services and prices, one on each line<textarea name="menu" rows={5} maxLength={12000} placeholder={"Haircut 150\nFacial from 799"} /></label>
            </>
          )}
          {outcome && <label>Note for the team<input name="note" maxLength={500} /></label>}
          {outcome && <button type="submit" className={btnMain} disabled={busy}>Save</button>}
        </form>
      )}
      {message && !message.ok && <p className={c.error} role="alert">{message.text}</p>}
    </li>
  );
}

/** Made smaller in the browser, so that a big phone photo goes through quickly. The original goes when that fails. */
async function smaller(file: File): Promise<Blob> {
  try {
    const b = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(b.width, b.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(b.width * k);
    canvas.height = Math.round(b.height * k);
    canvas.getContext("2d")!.drawImage(b, 0, 0, canvas.width, canvas.height);
    return (await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85))) ?? file;
  } catch {
    return file;
  }
}

/** Real photos only: the person who adds them says where they are from. */
function Photos({ x, canAdd, reload }: { x: SalonDeskCheckDto; canAdd: boolean; reload: () => Promise<void> }) {
  const { busy, run, message } = useRun();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<SalonOwnPhotoSource | "">("");
  const [wrong, setWrong] = useState<string | null>(null);
  const room = SALON_OWN_PHOTOS_MAX - x.photos.length;
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const files = new FormData(e.currentTarget).getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
    const missing = !source ? "Please say where the photos are from." : !files.length ? "Please choose a photo." : files.length > room ? `You can add ${room} more.` : null;
    setWrong(missing);
    if (missing) return;
    void run(async () => {
      try {
        for (const f of files) {
          const body = new FormData();
          body.append("source", source);
          body.append("photo", await smaller(f), "photo.jpg");
          await apiFetch(`${API}/salons/${x.prospectId}/photos`, { method: "POST", body });
        }
        setOpen(false);
      } finally {
        await reload();
      }
    });
  };
  const remove = (id: string) => {
    const last = x.photos.length === 1 ? " Customers will not see this salon any more." : "";
    if (window.confirm(`Remove this photo?${last}`)) void run(async () => { await apiFetch(`${API}/photos/${id}`, { method: "DELETE" }); await reload(); });
  };
  return (
    <>
      {x.photos.length > 0 && (
        <ul className={s.photos}>
          {x.photos.map((p, i) => (
            <li key={p.id}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={`${x.name} ${i + 1}`} loading="lazy" />
              {canAdd && <button type="button" className={btn} disabled={busy} onClick={() => remove(p.id)}>Remove</button>}
            </li>
          ))}
        </ul>
      )}
      {canAdd && room > 0 && <button type="button" className={btn} aria-expanded={open} onClick={() => setOpen(!open)}>Add photos</button>}
      {open && canAdd && room > 0 && (
        <form className={s.form} onSubmit={add}>
          <div className={s.choices} role="group" aria-label="Where are the photos from?">
            {(Object.keys(SALON_OWN_PHOTO_SOURCES) as SalonOwnPhotoSource[]).map((k) => <button key={k} type="button" aria-pressed={source === k} className={source === k ? btnMain : btn} onClick={() => setSource(k)}>{SALON_OWN_PHOTO_SOURCES[k]}</button>)}
          </div>
          <p className={`${ui.hint} ${s.wide}`}>Do not use photos from Google or other websites. The first photo is the cover: start with the front of the shop.</p>
          <label>Photos<input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple required /></label>
          <button type="submit" className={btnMain} disabled={busy}>{busy ? "Saving…" : "Save photos"}</button>
        </form>
      )}
      {(wrong ?? (message && !message.ok)) && <p className={c.error} role="alert">{wrong ?? message?.text}</p>}
    </>
  );
}
