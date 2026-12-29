"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { SALON_REQUEST_DAYS_AHEAD, SALON_SERVICES_MAX, SALON_TIME_PROBLEMS, SALON_WINDOW_TEXT, earliestSalonRequest, indianPhone, salonTimeProblem, salonWindowProblem, type SalonMenuItemDto, type SalonListingDto, type SalonPhotosDto, type SalonRequestDto } from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { errText, useApi } from "../../lib/use-api";
import { clock, closedDayNames, directionsUrl, fromIst, photosUrl, rupees, toIst } from "../../lib/salon-requests";
import form from "../discovery/salon-enquiry.module.css";
import s from "./salon-requests.module.css";

const SERVICES = ["Haircut", "Beard trim or shave", "Hair colour", "Hair spa", "Facial", "Waxing", "Manicure or pedicure", "Bridal or party makeup"];

export function AskSalon({ id }: { id: string }) {
  const { data: x, error } = useApi<SalonListingDto>(`salon-requests/salons/${encodeURIComponent(id)}`);
  if (error) return <main className={s.page}><h1>This salon is not listed any more</h1><p className={s.muted}>Please choose another salon.</p><div className={s.row}><Link className={s.link} href="/search">Search salons</Link></div></main>;
  if (!x) return <main className={s.page}><p role="status">Loading…</p></main>;
  const closed = closedDayNames(x.hours);
  return (
    <main className={s.page}>
      <h1 translate="no">{x.name}</h1>
      <p className={s.muted} translate="no">{x.addressLine}</p>
      <div className={s.row}><a className={s.link} href={directionsUrl(x)} target="_blank" rel="noopener noreferrer">Directions</a></div>
      <Photos salon={x} />
      {(x.hours.openMinute !== null || closed.length > 0 || x.priceNote) && (
        <div className={s.muted}>
          {x.hours.openMinute !== null && x.hours.closeMinute !== null && <p><span>Open</span> <span translate="no">{clock(x.hours.openMinute)} – {clock(x.hours.closeMinute)}</span></p>}
          {closed.length > 0 && <p><span>Closed on</span> {closed.map((d) => <span key={d}>{d} </span>)}</p>}
          {x.priceNote && <p><span>Price:</span> <span translate="no">{x.priceNote}</span></p>}
        </div>
      )}
      <AskForm salon={x} />
      <details>
        <summary>Is this your salon?</summary>
        <div className={s.row}><Link className={s.link} href="/owner/register">Register it on FastQue</Link></div>
        <Remove id={id} />
      </details>
      <p><small translate="no">Map data © OpenStreetMap contributors</small></p>
    </main>
  );
}

/** The salon's real photos, or Google's, each with its author. Without any, a link to the salon on Google Maps. */
function Photos({ salon }: { salon: SalonListingDto }) {
  const [all, setAll] = useState(false);
  const path = `salon-requests/salons/${encodeURIComponent(salon.id)}/photos`;
  const first = useApi<SalonPhotosDto>(path);
  const rest = useApi<SalonPhotosDto>(all ? `${path}?more=1` : null);
  const photos = [...(first.data?.photos ?? []), ...(rest.data?.photos ?? [])];
  const link = photosUrl(salon);
  if (!first.data && !first.error) return <div className={s.waiting} role="status" aria-label="Loading photos" />;
  if (!photos.length) return <div className={s.row}><a className={s.link} href={link} target="_blank" rel="noopener noreferrer">See photos on Google Maps</a></div>;
  return (
    <section className={s.photos} aria-label="Photos">
      <div className={s.strip}>
        {photos.map((p) => (
          <figure key={p.url}>
            {/* From Google the picture may not be stored or resized by us. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt={salon.name} width={p.width ?? undefined} height={p.height ?? undefined} referrerPolicy="no-referrer" />
            {p.author && <figcaption><span>Photo:</span> {p.authorUrl ? <a href={p.authorUrl} target="_blank" rel="noopener noreferrer" translate="no">{p.author}</a> : <span translate="no">{p.author}</span>}</figcaption>}
          </figure>
        ))}
      </div>
      {!first.data!.own && <div className={s.row}>
        {!all && first.data!.more > 0 && <button type="button" className={s.link} onClick={() => setAll(true)}>More photos</button>}
        <a className={s.google} href={link} target="_blank" rel="noopener noreferrer" translate="no">Google Maps</a>
      </div>}
    </section>
  );
}

function AskForm({ salon }: { salon: SalonListingDto }) {
  const { user } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [first] = useState(() => toIst(earliestSalonRequest(new Date())));
  const [last] = useState(() => toIst(new Date(Date.now() + SALON_REQUEST_DAYS_AHEAD * 86_400_000)));
  // Coming from a salon that could not take the visit, the service is kept.
  const menu = salon.menu ?? [];
  const [picked, setPicked] = useState<string[]>([]);
  const [service] = useState(() => new URLSearchParams(window.location.search).get("service")?.slice(0, 120) ?? "");
  if (!user) return <div className={s.row}><Link className={`${s.link} ${s.main}`} href={`/login?next=${encodeURIComponent(path)}`}>Sign in to request booking</Link></div>;
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const d = new FormData(e.currentTarget);
    const t = (k: string) => String(d.get(k) ?? "").trim();
    const wantedAt = fromIst(t("date"), t("time"));
    const wantedUntil = fromIst(t("date"), t("until"));
    if (menu.length && !picked.length) return setError("Please choose a service from the list.");
    const problem = wantedAt && salonTimeProblem(new Date(wantedAt), new Date(), salon.hours);
    if (!wantedAt || !wantedUntil || problem) return setError(problem ? SALON_TIME_PROBLEMS[problem] : "Please choose a day and a time.");
    const span = salonWindowProblem(new Date(wantedAt), new Date(wantedUntil), salon.hours);
    if (span) return setError(span === "WINDOW" ? SALON_WINDOW_TEXT : SALON_TIME_PROBLEMS[span]);
    if (!/^\+91[6-9]/.test(indianPhone(t("phone")) ?? "")) return setError("Please enter a 10-digit mobile number.");
    setBusy(true);
    setError(null);
    try {
      await apiFetch<SalonRequestDto>("salon-requests", { method: "POST", body: JSON.stringify({ listingId: salon.id, serviceIds: picked, service: menu.length ? null : t("service"), wantedAt, wantedUntil, customerName: t("name"), customerPhone: t("phone"), note: t("note") || null }) });
      router.push("/account/salon-requests");
    } catch (x) {
      setError(errText(x));
      setBusy(false);
    }
  };
  return (
    <form className={form.form} onSubmit={(e) => void submit(e)}>
      {menu.length > 0 ? <PickServices menu={menu} picked={picked} onChange={setPicked} /> : <label className={form.wide}>Which service?<input name="service" list="np-services" defaultValue={service} required minLength={2} maxLength={120} autoComplete="off" /></label>}
      {menu.length === 0 && <p className={`${form.wide} ${s.note}`}>The price is shown when the booking is confirmed.</p>}
      <datalist id="np-services">{SERVICES.map((x) => <option key={x} value={x} />)}</datalist>
      <label>Day<input name="date" type="date" required min={first[0]} max={last[0]} defaultValue={first[0]} /></label>
      <label>Earliest time<input name="time" type="time" required step={900} /></label>
      <label>Latest time<input name="until" type="time" required step={900} /></label>
      <p className={`${form.wide} ${s.muted}`}>Choose from half an hour to four hours.</p>
      <label>Your name<input name="name" required minLength={2} maxLength={80} autoComplete="name" defaultValue={user.displayName ?? ""} /></label>
      <label>Your mobile number<input name="phone" type="tel" inputMode="tel" required maxLength={20} autoComplete="tel" defaultValue={user.phone ?? ""} /></label>
      <label className={form.wide}>Anything the salon should know?<input name="note" maxLength={300} /></label>
      {error && <p className={`${form.wide} ${s.error}`} role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? "Sending…" : "Request booking"}</button>
    </form>
  );
}

/** A dropdown of the salon's own services with prices; each choice moves to the list below it. */
function PickServices({ menu, picked, onChange }: { menu: SalonMenuItemDto[]; picked: string[]; onChange: (ids: string[]) => void }) {
  const groups = [...new Set(menu.map((m) => m.group))];
  const chosen = picked.map((id) => menu.find((m) => m.id === id)).filter((m) => m !== undefined);
  const total = chosen.reduce((n, m) => n + m.price, 0);
  const options = (g: string | null) => menu.filter((m) => m.group === g && !picked.includes(m.id)).map((m) => <option key={m.id} value={m.id}>{m.name} · {rupees(m.price, m.from)}</option>);
  return (
    <div className={`${form.wide} ${s.pick}`}>
      <label>Which service?
        <select value="" disabled={picked.length >= SALON_SERVICES_MAX} onChange={(e) => e.target.value && onChange([...picked, e.target.value])}>
          <option value="">{picked.length ? "Add another service" : "Choose a service"}</option>
          {groups.map((g) => (g === null ? options(g) : <optgroup key={g} label={g}>{options(g)}</optgroup>))}
        </select>
      </label>
      {chosen.length > 0 && (
        <ul>
          {chosen.map((m) => <li key={m.id}><span translate="no">{m.name}</span> <strong>{rupees(m.price, m.from)}</strong> <button type="button" className={s.drop} aria-label={`Remove ${m.name}`} onClick={() => onChange(picked.filter((x) => x !== m.id))}>×</button></li>)}
          <li><strong>Total</strong> <strong>{rupees(total, chosen.some((m) => m.from))}</strong></li>
        </ul>
      )}
      <p className={s.muted}>The final price is shown when the booking is confirmed.</p>
    </div>
  );
}

function Remove({ id }: { id: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  if (state === "done") return <p role="status">Thank you. The salon is not shown any more.</p>;
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const reason = String(new FormData(e.currentTarget).get("reason") ?? "").trim() || null;
    setState("busy");
    setError(null);
    try {
      await apiFetch(`salon-requests/salons/${encodeURIComponent(id)}/remove`, { method: "POST", body: JSON.stringify({ reason }) });
      setState("done");
    } catch (x) {
      setError(errText(x));
      setState("idle");
    }
  };
  return (
    <form className={form.form} onSubmit={(e) => void send(e)}>
      <label className={form.wide}>Do not want to be shown? Tell us why (optional)<input name="reason" maxLength={300} /></label>
      {error && <p className={s.error} role="alert">{error}</p>}
      <div className={s.row}><button type="submit" disabled={state === "busy"}>Remove this salon</button></div>
    </form>
  );
}
