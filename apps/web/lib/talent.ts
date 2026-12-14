"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { TALENT_COPY, talentProfessionLabel, type TalentCopyKey, type TalentVacancyCard } from "@barbercue/shared";
import { ApiError, apiFetch } from "./api";

/** FastQue Talent client helpers. The backend decides every rule. */
export const talentGet = <T,>(path: string) => apiFetch<T>(`talent/${path}`);
export const talentSend = <T,>(path: string, body?: unknown, method: "POST" | "PUT" | "PATCH" | "DELETE" = "POST") =>
  apiFetch<T>(`talent/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
export function talentUpload<T>(path: string, file: File, fields: Record<string, string>): Promise<T> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append("file", file);
  return apiFetch<T>(`talent/${path}`, { method: "POST", body: form });
}
/** Address of a file made public by its owner; goes through the same-origin API proxy. */
export const publicFileUrl = (path: string) => `${process.env.NEXT_PUBLIC_API_BASE_URL ?? "/api/v1"}/${path}`;

export function talentError(err: unknown, fallback = "Something went wrong. Please try again."): string {
  if (!(err instanceof ApiError)) return fallback;
  const issues = (err.details as { issues?: { path: string; message: string }[] } | undefined)?.issues;
  return issues?.length ? issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join(" · ") : err.message || fallback;
}

export function useTalentLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    if (!path) return;
    talentGet<T>(path)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch(setError);
  }, [path]);
  useEffect(load, [load]);
  return { data, error, reload: load, setData };
}

// ---------- Language: remembered per device, English until someone picks Hindi ----------
const KEY = "fastque.talent.lang";
const listeners = new Set<() => void>();
let current: "en" | "hi" | null = null;
function read(): "en" | "hi" {
  if (current) return current;
  try {
    current = window.localStorage.getItem(KEY) === "hi" ? "hi" : "en";
  } catch {
    current = "en";
  }
  return current;
}
export function setTalentLang(l: "en" | "hi") {
  current = l;
  try {
    window.localStorage.setItem(KEY, l);
  } catch {
    /* private window: the choice lasts for this visit */
  }
  listeners.forEach((f) => f());
}
export function useTalentCopy() {
  const lang = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    read,
    () => "en" as const,
  );
  return { lang, t: (k: TalentCopyKey) => TALENT_COPY[lang][k], prof: (slug: string) => talentProfessionLabel(slug, lang === "hi") };
}

// ---------- Formatting ----------
export const rupees = (paise: number) => `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(paise / 100)}`;
const PER: Record<string, [string, string]> = { MONTH: ["month", "महीना"], DAY: ["day", "दिन"], HOUR: ["hour", "घंटा"] };
export function payRange(v: Pick<TalentVacancyCard, "salaryMinPaise" | "salaryMaxPaise" | "payPeriod">, hi = false): string {
  const range = v.salaryMaxPaise && v.salaryMaxPaise !== v.salaryMinPaise ? `${rupees(v.salaryMinPaise)} – ${rupees(v.salaryMaxPaise)}` : rupees(v.salaryMinPaise);
  return `${range} / ${PER[v.payPeriod]?.[hi ? 1 : 0] ?? ""}`;
}
export const date = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
export function experience(months: number, hi = false): string {
  if (!months) return hi ? "फ्रेशर" : "Fresher";
  const y = Math.round(months / 1.2) / 10;
  return hi ? `${y} साल` : `${y} ${y === 1 ? "year" : "years"}`;
}

type Pair = [string, string];
const WORDS: Record<string, Pair> = {
  PERMANENT: ["Permanent", "स्थायी"], PART_TIME: ["Part-time", "पार्ट टाइम"], DAILY: ["Daily", "दैनिक"], HOURLY: ["Hourly", "प्रति घंटा"], WEEKEND: ["Weekend", "वीकेंड"],
  FREELANCE: ["Freelance", "फ्रीलांस"], EMERGENCY: ["Emergency cover", "आपात कवर"], NOT_LOOKING: ["Not looking", "अभी नहीं खोज रहे"], FULL_TIME: ["Full-time", "फुल टाइम"], CONTRACT: ["Contract", "अनुबंध"],
  APPRENTICESHIP: ["Apprenticeship", "अप्रेंटिसशिप"], INTERNSHIP: ["Internship", "इंटर्नशिप"], SEASONAL: ["Seasonal", "मौसमी"], EMPLOYED: ["Employed", "नौकरी में"], UNEMPLOYED: ["Not employed", "बेरोज़गार"],
  SELF_EMPLOYED: ["Self-employed", "स्वरोज़गार"], STUDENT: ["Student", "छात्र"], APPLIED: ["Applied", "आवेदन किया"], UNDER_REVIEW: ["Under review", "समीक्षा में"], SHORTLISTED: ["Shortlisted", "शॉर्टलिस्ट"],
  REJECTED: ["Not selected", "चयन नहीं"], WITHDRAWN: ["Withdrawn", "वापस लिया"], POSITION_CLOSED: ["Position closed", "पद बंद"], DRAFT: ["Draft", "ड्राफ़्ट"], PENDING_REVIEW: ["Waiting for FastQue review", "FastQue समीक्षा में"],
  ACTIVE: ["Live", "लाइव"], PAUSED: ["Paused", "रुका हुआ"], CLOSED: ["Closed", "बंद"], EXPIRED: ["Expired", "समाप्त"], PENDING: ["Waiting for approval", "मंज़ूरी बाकी"], APPROVED: ["Approved", "मंज़ूर"], SUSPENDED: ["Suspended", "निलंबित"],
  SALON: ["Salon", "सैलून"], CHAIN: ["Salon chain", "सैलून चेन"], SPA: ["Spa", "स्पा"], BEAUTY_STUDIO: ["Beauty studio", "ब्यूटी स्टूडियो"], MAKEUP_STUDIO: ["Makeup studio", "मेकअप स्टूडियो"], ACADEMY: ["Academy", "अकादमी"], BRIDAL: ["Bridal business", "ब्राइडल"], OTHER: ["Other", "अन्य"],
  INTERVIEW_SCHEDULED: ["Interview scheduled", "इंटरव्यू तय"],
  INTERVIEW_COMPLETED: ["Interview completed", "इंटरव्यू हुआ"],
  SKILL_ASSESSMENT: ["Skill assessment", "कौशल जाँच"],
  OFFER_MADE: ["Offer made", "प्रस्ताव दिया"],
  OFFER_ACCEPTED: ["Offer accepted", "प्रस्ताव स्वीकार"],
  JOINED: ["Joined", "जुड़ गए"],
  PLACEMENT_CONFIRMED: ["Placement confirmed", "भर्ती पक्की"],
  NO_SHOW: ["No-show", "अनुपस्थित"],
  OFFER_DECLINED: ["Offer declined", "प्रस्ताव अस्वीकार"],
  JOINING_CANCELLED: ["Joining cancelled", "जॉइनिंग रद्द"],
  SCHEDULED: ["Scheduled", "तय"],
  COMPLETED: ["Completed", "पूरा"],
  CANCELLED: ["Cancelled", "रद्द"],
  DISPUTED: ["Disputed", "विवाद"],
  CONFIRMED: ["Confirmed", "पक्का"],
  RESCHEDULE_REQUESTED: ["Another time requested", "दूसरा समय माँगा"],
  DECLINED: ["Declined", "मना किया"],
  PASS: ["Pass", "पास"],
  HOLD: ["Hold", "रुकें"],
  FAIL: ["Not suitable", "उपयुक्त नहीं"],
  SENT: ["Waiting for reply", "जवाब बाकी"],
  ACCEPTED: ["Accepted", "स्वीकार"],
  AWAITING_JOINING: ["Waiting to join", "जॉइनिंग बाकी"],
  REPLACEMENT_REQUESTED: ["Replacement requested", "बदलाव माँगा"],
  REPLACED: ["Replaced", "बदला गया"],
  IN_PERSON: ["In person", "सामने"],
  PHONE: ["Phone", "फ़ोन"],
  VIDEO: ["Video call", "वीडियो कॉल"],
  OPEN: ["Open", "खुला"],
  DONE: ["Done", "हो गया"],
  SUBMITTED: ["Submitted", "भेजा"],
  SOURCING: ["Sourcing", "खोज जारी"],
  SCREENING: ["Screening", "जाँच जारी"],
  INTERVIEWING: ["Interviewing", "इंटरव्यू जारी"],
  OFFER: ["Offer", "प्रस्ताव"],
  JOINING: ["Joining", "जॉइनिंग"],
  FULFILLED: ["Fulfilled", "पूरा हुआ"],
  REPLACEMENT: ["Replacement", "बदलाव"],
  ON_HOLD: ["On hold", "रुका हुआ"],
  FREE: ["free", "मुफ़्त"],
  DISCOUNTED: ["discounted", "छूट पर"],
  CHARGEABLE: ["chargeable", "शुल्क सहित"],
  HALF_DAY: ["Half day", "आधा दिन"],
  FULL_DAY: ["Full day", "पूरा दिन"],
  FESTIVAL: ["Festival", "त्योहार"],
  WEDDING: ["Wedding", "शादी"],
  MULTI_DAY: ["Several days", "कई दिन"],
  SELECTED: ["Selected, not yet accepted", "चुना गया, स्वीकार बाकी"],
  ARRIVAL_PENDING: ["Arriving soon", "आने वाले"],
  CHECKED_IN: ["Checked in", "चेक-इन"],
  STARTED: ["Working", "काम जारी"],
  PAYMENT_PENDING: ["Payment pending", "भुगतान बाकी"],
  CANCELLED_BY_EMPLOYER: ["Cancelled by employer", "नियोक्ता ने रद्द किया"],
  CANCELLED_BY_PROFESSIONAL: ["Cancelled by professional", "प्रोफेशनल ने रद्द किया"],
  NO_SHOW_PROFESSIONAL: ["Professional no-show reported", "प्रोफेशनल नहीं आए (सूचना)"],
  NO_SHOW_EMPLOYER: ["Employer no-show reported", "नियोक्ता नहीं मिले (सूचना)"],
  DISPUTE_RESOLVED: ["Dispute resolved", "विवाद सुलझा"],
  PUBLISHED: ["Open", "खुली"],
  FILLED: ["Filled", "भर गई"],
  RESOLVED: ["Resolved", "सुलझा"],
  PAY_PENDING: ["Not paid yet", "भुगतान बाकी"],
  PAY_EMPLOYER_MARKED_PAID: ["Employer says paid", "नियोक्ता के अनुसार दिया"],
  PAY_PARTIAL: ["Partly received", "कुछ मिला"],
  PAY_CONFIRMED: ["Received", "मिल गया"],
  PAY_DISPUTED: ["Disputed", "विवाद"],
  PAY_RESOLVED: ["Settled after review", "समीक्षा के बाद तय"],
  ENTRY_MARKED: ["waiting for confirmation", "पुष्टि बाकी"],
  ENTRY_CONFIRMED: ["received", "मिला"],
  ENTRY_REJECTED: ["not received", "नहीं मिला"],
  CASH: ["Cash", "नकद"],
  UPI_DIRECT: ["UPI, direct", "UPI सीधे"],
  BANK_TRANSFER: ["Bank transfer", "बैंक ट्रांसफ़र"],
  NOT_PAID: ["Not paid", "भुगतान नहीं"],
  HOURS_WRONG: ["Hours are wrong", "घंटे गलत"],
  NO_SHOW_WRONG: ["No-show is wrong", "न आने की बात गलत"],
  UNSAFE_WORK: ["Unsafe work", "असुरक्षित काम"],
  HARASSMENT: ["Harassment", "उत्पीड़न"],
  WORK_NOT_DONE: ["Work not done", "काम नहीं हुआ"],
  CANCELLATION: ["Cancellation", "रद्द करना"],
  REQUESTED: ["Waiting", "प्रतीक्षा"],
  VERIFIED: ["Verified", "सत्यापित"],
  REVOKED: ["Revoked", "रद्द"],
  HIDDEN: ["Hidden", "छिपा"],
  UPHELD: ["Upheld", "स्वीकार"],
  REVIEW: ["Review", "समीक्षा"],
  RESTRICTION: ["Restriction", "प्रतिबंध"],
  VERIFICATION: ["Verification", "सत्यापन"],
  PENDING_CONSENT: ["Waiting for their confirmation", "उनकी पुष्टि बाकी"],
  DUPLICATE: ["Duplicate", "दोहराव"],
  INV_DRAFT: ["Draft", "ड्राफ़्ट"],
  INV_ISSUED: ["To pay", "भुगतान बाकी"],
  INV_PARTIALLY_PAID: ["Partly paid", "आंशिक भुगतान"],
  INV_PAID: ["Paid", "भुगतान हुआ"],
  INV_WAIVED: ["Waived", "माफ़"],
  INV_VOID: ["Cancelled", "रद्द"],
  PLACEMENT: ["Placement", "भर्ती"],
  ASSISTED: ["Assisted hire", "सहायता भर्ती"],
  SHIFT: ["Shift", "शिफ्ट"],
  FEATURED: ["Featured job", "फ़ीचर्ड जॉब"],
  SUBSCRIPTION: ["Monthly plan", "मासिक प्लान"],
  MANUAL: ["Other", "अन्य"],
  CHEQUE: ["Cheque", "चेक"],
};
export const word = (k: string, hi = false) => WORDS[k]?.[hi ? 1 : 0] ?? k.toLowerCase().replace(/_/g, " ");
export const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
/** Rupee text field to paise; empty means "not given". */
export const toPaise = (s: string): number | null => (s.trim() === "" ? null : Math.round(Number(s) * 100));
export const fromPaise = (p: number | null | undefined) => (p ? String(p / 100) : "");
