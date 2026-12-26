"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { LEAD_CONSENT_TEXT, LEAD_NEEDS, type LeadNeed } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import s from "./salon-enquiry.module.css";

// Only problems FastQue can help with today.
const NEEDS = (["WAITING", "BOOKING", "CUSTOMERS", "STAFF", "BILLING", "STOCK", "BRANCHES", "NEW_SALON"] as LeadNeed[]).filter((n) => LEAD_NEEDS[n].available);

export function SalonEnquiryForm() {
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (state === "busy") return;
    const d = new FormData(e.currentTarget);
    const t = (k: string) => String(d.get(k) ?? "").trim();
    // The campaign comes from the ad's own link, for example ?utm_campaign=noida-march.
    const campaign = new URLSearchParams(window.location.search).get("utm_campaign")?.slice(0, 120);
    setState("busy");
    setError(null);
    try {
      await apiFetch("lead-intel/enquiry", { method: "POST", body: JSON.stringify({ ownerName: t("ownerName"), salonName: t("salonName"), phone: t("phone"), city: t("city"), locality: t("locality") || null, branches: t("branches") ? Number(t("branches")) : null, challenge: t("challenge") || null, needs: d.getAll("needs"), consent: d.get("consent") === "on", website: t("website"), ...(campaign ? { campaign } : {}) }) });
      setState("sent");
    } catch (x) {
      setError(x instanceof ApiError ? x.message : "This could not be sent. Please try again.");
      setState("idle");
    }
  };
  if (state === "sent") return <p className={s.sent} role="status">Thank you. The FastQue team will call you.</p>;
  return (
    <form className={s.form} onSubmit={(e) => void submit(e)}>
      <label>Your name<input name="ownerName" required maxLength={120} autoComplete="name" /></label>
      <label>Salon name<input name="salonName" required maxLength={160} autoComplete="organization" /></label>
      <label>Mobile number<input name="phone" type="tel" inputMode="tel" required maxLength={20} autoComplete="tel" /></label>
      <label>City<input name="city" required maxLength={80} autoComplete="address-level2" /></label>
      <label>Area or sector<input name="locality" maxLength={120} /></label>
      <label>Number of branches<input name="branches" type="number" min={1} max={500} /></label>
      <fieldset className={s.wide}>
        <legend>What would you like help with?</legend>
        {NEEDS.map((n) => <label key={n} className={s.check}><input type="checkbox" name="needs" value={n} /> {LEAD_NEEDS[n].problem}</label>)}
      </fieldset>
      <label className={s.wide}>Anything else?<textarea name="challenge" rows={3} maxLength={1000} /></label>
      <label className={s.trap} aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      <label className={`${s.wide} ${s.check}`}><input type="checkbox" name="consent" required /> <span>{LEAD_CONSENT_TEXT} See the <Link href="/privacy-policy">privacy policy</Link>.</span></label>
      {error && <p className={s.wide} role="alert">{error}</p>}
      <button type="submit" disabled={state === "busy"}>{state === "busy" ? "Sending…" : "Ask FastQue to call me"}</button>
    </form>
  );
}
