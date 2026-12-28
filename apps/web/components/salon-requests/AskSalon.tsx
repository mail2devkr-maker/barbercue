"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { SALON_REQUEST_DAYS_AHEAD, SALON_TIME_PROBLEMS, earliestSalonRequest, salonTimeProblem, type SalonListingDto, type SalonRequestDto } from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { errText, useApi } from "../../lib/use-api";
import { clock, closedDayNames, fromIst, placeText, toIst } from "../../lib/salon-requests";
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
      <p className={s.muted} translate="no">{placeText(x)}</p>
      <p className={s.note}>This salon is not a FastQue partner yet. We call the salon, ask for your time and tell you its answer. Your visit is booked only when the salon says yes.</p>
      {(x.hours.openMinute !== null || closed.length > 0 || x.priceNote) && (
        <div className={s.muted}>
          {x.hours.openMinute !== null && x.hours.closeMinute !== null && <p><span>Open</span> <span translate="no">{clock(x.hours.openMinute)} – {clock(x.hours.closeMinute)}</span></p>}
          {closed.length > 0 && <p><span>Closed on</span> {closed.map((d) => <span key={d}>{d} </span>)}</p>}
          {x.priceNote && <p><span>Prices told by the salon:</span> <span translate="no">{x.priceNote}</span></p>}
        </div>
      )}
      <AskForm salon={x} />
      <details>
        <summary>Is this your salon?</summary>
        <div className={s.row}><Link className={s.link} href="/owner/register">Register it on FastQue</Link></div>
        <Remove id={id} />
      </details>
    </main>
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
  const [service] = useState(() => new URLSearchParams(window.location.search).get("service")?.slice(0, 120) ?? "");
  if (!user) return <div className={s.row}><Link className={`${s.link} ${s.main}`} href={`/login?next=${encodeURIComponent(path)}`}>Sign in to ask for a time</Link></div>;
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const d = new FormData(e.currentTarget);
    const t = (k: string) => String(d.get(k) ?? "").trim();
    const wantedAt = fromIst(t("date"), t("time"));
    const problem = wantedAt && salonTimeProblem(new Date(wantedAt), new Date(), salon.hours);
    if (!wantedAt || problem) return setError(problem ? SALON_TIME_PROBLEMS[problem] : "Please choose a day and a time.");
    setBusy(true);
    setError(null);
    try {
      await apiFetch<SalonRequestDto>("salon-requests", { method: "POST", body: JSON.stringify({ listingId: salon.id, service: t("service"), wantedAt, note: t("note") || null }) });
      router.push("/account/salon-requests");
    } catch (x) {
      setError(errText(x));
      setBusy(false);
    }
  };
  return (
    <form className={form.form} onSubmit={(e) => void submit(e)}>
      <label className={form.wide}>Which service?<input name="service" list="np-services" defaultValue={service} required minLength={2} maxLength={120} autoComplete="off" /></label>
      <datalist id="np-services">{SERVICES.map((x) => <option key={x} value={x} />)}</datalist>
      <label>Day<input name="date" type="date" required min={first[0]} max={last[0]} defaultValue={first[0]} /></label>
      <label>Time<input name="time" type="time" required step={900} /></label>
      <label className={form.wide}>Anything the salon should know?<input name="note" maxLength={300} /></label>
      <p className={`${form.wide} ${s.muted}`}>We tell the salon your first name, the service and the time. We do not give it your phone number. You pay nothing now.</p>
      {error && <p className={`${form.wide} ${s.error}`} role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? "Sending…" : "Ask for this time"}</button>
    </form>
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
