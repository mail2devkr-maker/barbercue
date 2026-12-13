"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import {
  isAdult, TALENT_AVAILABILITY, TALENT_EMPLOYMENT_STATUS, TALENT_FILE_KINDS, TALENT_JOB_TYPES, TALENT_PROFESSIONS, TALENT_WITHDRAWABLE, type TalentApplicationDto, type TalentCopyKey, type TalentFileKind, type TalentFlags, type TalentProfileDto, type TalentVacancyCard, type TalentVisibility,
} from "@barbercue/shared";
import { ApiError } from "../../lib/api";
import { safeNextPath } from "../../lib/safe-next-path";
import { date, experience, fromPaise, list, rupees, talentError, talentSend, talentUpload, toPaise, useTalentCopy, useTalentLoad, word } from "../../lib/talent";
import { Check, Empty, ErrorNote, Field, JobCard, PrivateMedia, SkillChip, Skeletons, Tabs, TalentPage } from "./TalentUi";
import { InstantMe } from "./Instant";
import { FieldInvites, MyTrust } from "./Trust";
import { MyHiring } from "./MyHiring";
import s from "./talent.module.css";

interface Draft {
  fullName: string; dateOfBirth: string; email: string; city: string; locality: string; languages: string; preferred: string; category: string; specializations: string; years: string;
  employmentStatus: string; salary: string; hourly: string; daily: string; jobTypes: string[]; availability: string[]; noticeDays: string; relocate: boolean; needsAccommodation: boolean; workingHours: string; bio: string; consent: boolean;
}
const EMPTY: Draft = { fullName: "", dateOfBirth: "", email: "", city: "", locality: "", languages: "", preferred: "", category: "", specializations: "", years: "0", employmentStatus: "EMPLOYED", salary: "", hourly: "", daily: "", jobTypes: [], availability: [], noticeDays: "0", relocate: false, needsAccommodation: false, workingHours: "", bio: "", consent: false };
const fromProfile = (p: TalentProfileDto): Draft => ({
  fullName: p.fullName, dateOfBirth: p.dateOfBirth, email: p.email ?? "", city: p.city, locality: p.locality ?? "", languages: p.languages.join(", "), preferred: p.preferredLocations.join(", "), category: p.category,
  specializations: p.specializations.join(", "), years: String(Math.round(p.experienceMonths / 1.2) / 10), employmentStatus: p.employmentStatus, salary: fromPaise(p.expectedSalaryPaise), hourly: fromPaise(p.hourlyRatePaise), daily: fromPaise(p.dailyRatePaise),
  jobTypes: p.jobTypes, availability: p.availability, noticeDays: String(p.noticeDays), relocate: p.relocate, needsAccommodation: p.needsAccommodation, workingHours: p.workingHours ?? "", bio: p.bio ?? "", consent: true,
});
const toBody = (d: Draft) => ({
  fullName: d.fullName, dateOfBirth: d.dateOfBirth, email: d.email || null, city: d.city, locality: d.locality || null, languages: list(d.languages), preferredLocations: list(d.preferred), category: d.category, specializations: list(d.specializations),
  experienceMonths: Math.round(Number(d.years || 0) * 12), employmentStatus: d.employmentStatus, expectedSalaryPaise: toPaise(d.salary), hourlyRatePaise: toPaise(d.hourly), dailyRatePaise: toPaise(d.daily), jobTypes: d.jobTypes, availability: d.availability,
  noticeDays: Number(d.noticeDays || 0), relocate: d.relocate, needsAccommodation: d.needsAccommodation, workingHours: d.workingHours || null, bio: d.bio || null, consent: d.consent,
});

/** One choice of availability; "not looking" excludes the rest. */
export function AvailabilityPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { t, lang } = useTalentCopy();
  return (
    <fieldset className={s.wide} style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className={s.field}>{t("availability")}</legend>
      <div className={s.chips}>
        {TALENT_AVAILABILITY.map((a) => {
          const on = value.includes(a);
          return <button key={a} type="button" className={`${s.chip} ${on ? s.ok : ""}`} aria-pressed={on} onClick={() => onChange(a === "NOT_LOOKING" ? (on ? [] : [a]) : on ? value.filter((x) => x !== a) : [...value.filter((x) => x !== "NOT_LOOKING"), a])}>{on ? "✓ " : ""}{word(a, lang === "hi")}</button>;
        })}
      </div>
    </fieldset>
  );
}

export function Register() {
  const { data: profile, error: loadError } = useTalentLoad<TalentProfileDto>("me");
  const isNew = loadError instanceof ApiError && loadError.code === "TALENT_PROFILE_REQUIRED";
  if (loadError && !isNew) return <TalentPage narrow><ErrorNote error={loadError} /></TalentPage>;
  if (!profile && !isNew) return <TalentPage narrow><Skeletons n={1} /></TalentPage>;
  return <RegisterSteps profile={profile} />;
}
function RegisterSteps({ profile }: { profile: TalentProfileDto | null }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get("next"));
  const [d, setD] = useState<Draft>(profile ? fromProfile(profile) : EMPTY);
  // Details a field executive entered, once the person accepted them. They still check every field.
  const prefill = (x: Record<string, unknown>) => setD((o) => ({ ...o, fullName: String(x.fullName ?? o.fullName), city: String(x.city ?? o.city), category: String(x.category ?? o.category), years: x.experienceMonths ? String(Math.round(Number(x.experienceMonths) / 1.2) / 10) : o.years, specializations: Array.isArray(x.skills) ? x.skills.join(", ") : o.specializations }));
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((o) => ({ ...o, [k]: v }));
  const input = (k: keyof Draft, label: TalentCopyKey, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <Field label={t(label)} hint={hint}><input value={String(d[k])} onChange={(e) => set(k, e.target.value as never)} {...extra} /></Field>
  );
  const steps: { title: TalentCopyKey; ok: boolean; body: React.ReactNode }[] = [
    {
      title: "about", ok: d.fullName.trim().length > 1 && isAdult(d.dateOfBirth) && d.city.trim().length > 1,
      body: <>{input("fullName", "fullName", { required: true, maxLength: 100, autoComplete: "name" })}{input("dateOfBirth", "dob", { required: true, type: "date" }, t("dobNote"))}{input("city", "city", { required: true, maxLength: 80 })}{input("locality", "locality", { maxLength: 120 })}{input("languages", "languages")}{input("email", "email", { type: "email", autoComplete: "email" })}{input("preferred", "preferred")}</>,
    },
    {
      title: "work", ok: !!d.category,
      body: <><Field label={t("profession")}><select required value={d.category} onChange={(e) => set("category", e.target.value)}><option value="">…</option>{TALENT_PROFESSIONS.map((p) => <option key={p[0]} value={p[0]}>{hi ? p[2] : p[1]}</option>)}</select></Field>{input("specializations", "specializations")}{input("years", "years", { type: "number", min: 0, max: 60, step: 0.5, required: true })}<Field label={t("status")}><select value={d.employmentStatus} onChange={(e) => set("employmentStatus", e.target.value)}>{TALENT_EMPLOYMENT_STATUS.map((x) => <option key={x} value={x}>{word(x, hi)}</option>)}</select></Field><Field label={t("bio")} wide><textarea maxLength={1200} value={d.bio} onChange={(e) => set("bio", e.target.value)} /></Field></>,
    },
    {
      title: "prefs", ok: d.availability.length > 0,
      body: <><AvailabilityPicker value={d.availability} onChange={(v) => set("availability", v)} /><fieldset className={s.wide} style={{ border: 0, padding: 0, margin: 0 }}><legend className={s.field}>{t("jobType")}</legend><div className={s.chips}>{TALENT_JOB_TYPES.map((x) => { const on = d.jobTypes.includes(x); return <button type="button" key={x} className={`${s.chip} ${on ? s.ok : ""}`} aria-pressed={on} onClick={() => set("jobTypes", on ? d.jobTypes.filter((y) => y !== x) : [...d.jobTypes, x])}>{on ? "✓ " : ""}{word(x, hi)}</button>; })}</div></fieldset>{input("salary", "salary", { type: "number", min: 0 })}{input("daily", "daily", { type: "number", min: 0 })}{input("hourly", "hourly", { type: "number", min: 0 })}{input("noticeDays", "notice", { type: "number", min: 0, max: 180 })}{input("workingHours", "workHours", { maxLength: 120 })}<div><Check label={t("relocate")} checked={d.relocate} onChange={(v) => set("relocate", v)} /><Check label={t("needStay")} checked={d.needsAccommodation} onChange={(v) => set("needsAccommodation", v)} /></div></>,
    },
    { title: "consentStep", ok: d.consent, body: <><p className={`${s.msg} ${s.wide}`}>{t("privacyNote")}</p><Check wide label={t("consent")} checked={d.consent} onChange={(v) => set("consent", v)} /></> },
  ];
  const last = step === steps.length - 1;
  return (
    <TalentPage narrow>
      <div><h1 className={s.h1}>{profile ? t("edit") : t("regTitle")}</h1><p className={s.sub} role="status">{t("step")} {step + 1} {t("of")} {steps.length} · {t(steps[step].title)}</p></div>
      {!profile && <FieldInvites kind="PROFESSIONAL" onPrefill={prefill} />}
      <div className={s.progress} aria-hidden="true"><i style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div>
      <form className={s.card} onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        if (!last) return setStep(step + 1);
        setBusy(true);
        talentSend("me", toBody(d), "PUT").then(() => router.push(next ?? "/talent/profile")).catch((err) => setError(talentError(err))).finally(() => setBusy(false));
      }}>
        <div className={s.form}>{steps[step].body}</div>
        {step === 0 && d.dateOfBirth && !isAdult(d.dateOfBirth) && <p className={`${s.msg} ${s.bad}`} role="alert">18+</p>}
        {error && <p className={`${s.msg} ${s.bad}`} role="alert">{error}</p>}
        <div className={s.row}>
          {step > 0 && <button type="button" className={s.btn} onClick={() => setStep(step - 1)}>{t("back")}</button>}
          <button className={`${s.btn} ${s.primary}`} disabled={busy || !steps[step].ok}>{last ? (profile ? t("saveChanges") : t("finish")) : t("next")}</button>
        </div>
      </form>
    </TalentPage>
  );
}

type Tab = "home" | "applications" | "hiring" | "instant" | "trust" | "savedJobs" | "portfolio" | "history" | "privacy";
const TABS: { id: Tab; key: TalentCopyKey }[] = [{ id: "home", key: "overview" }, { id: "applications", key: "applications" }, { id: "hiring", key: "hiringTab" }, { id: "instant", key: "instantTab" }, { id: "trust", key: "trustTab" }, { id: "savedJobs", key: "savedJobs" }, { id: "portfolio", key: "portfolio" }, { id: "history", key: "history" }, { id: "privacy", key: "privacy" }];

export function MyTalent() {
  const { t } = useTalentCopy();
  const params = useSearchParams();
  const router = useRouter();
  const { data: p, error, reload, setData } = useTalentLoad<TalentProfileDto>("me");
  const { data: flags } = useTalentLoad<TalentFlags>("public/flags");
  const tab = (TABS.find((x) => x.id === params.get("tab"))?.id ?? "home") as Tab;
  const [msg, setMsg] = useState<string | null>(null);
  if (error instanceof ApiError && error.code === "TALENT_PROFILE_REQUIRED")
    return <TalentPage narrow><h1 className={s.h1}>{t("regTitle")}</h1><p className={s.sub}>{t("privacyNote")}</p><div><Link className={`${s.btn} ${s.primary}`} href="/talent/register">{t("registerPro")}</Link></div></TalentPage>;
  if (error) return <TalentPage narrow><ErrorNote error={error} retry={reload} /></TalentPage>;
  if (!p) return <TalentPage><Skeletons /></TalentPage>;
  const act = (job: Promise<TalentProfileDto>) => {
    setMsg(null);
    return job.then((d) => { setData(d); return true; }).catch((e) => { setMsg(talentError(e)); return false; });
  };
  return (
    <TalentPage>
      <div className={s.split}>
        <div><h1 className={s.h1}>{p.fullName}</h1><p className={s.sub}>{t("profileComplete")}: {p.completion}%</p></div>
        <div className={s.row}>
          <Link className={s.btn} href="/talent/register">{t("edit")}</Link>
          <Link className={s.btn} href="/talent/profile/resume">{t("resume")}</Link>
          {p.visibility === "PUBLIC" && flags?.publicProfiles && <Link className={s.btn} href={`/talent/professionals/${p.slug}`}>{t("viewPublic")}</Link>}
        </div>
      </div>
      <div className={s.progress} aria-hidden="true"><i style={{ width: `${p.completion}%` }} /></div>
      {p.status === "SUSPENDED" && <p className={`${s.msg} ${s.bad}`} role="alert">{word("SUSPENDED")}</p>}
      <Tabs label={t("navProfile")} tabs={TABS.map((x) => ({ id: x.id, label: t(x.key) }))} value={tab} onChange={(x) => router.replace(`/talent/profile?tab=${x}`)} />
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      {tab === "home" && <Home p={p} act={act} />}
      {tab === "applications" && <Applications />}
      {tab === "hiring" && <MyHiring />}
      {tab === "instant" && <InstantMe />}
      {tab === "trust" && <MyTrust p={p} />}
      {tab === "savedJobs" && <Saved />}
      {tab === "portfolio" && <Portfolio p={p} act={act} />}
      {tab === "history" && <History p={p} act={act} />}
      {tab === "privacy" && <Privacy p={p} act={act} publicOn={!!flags?.publicProfiles} />}
    </TalentPage>
  );
}
type Act = (job: Promise<TalentProfileDto>) => Promise<boolean>;

function Home({ p, act }: { p: TalentProfileDto; act: Act }) {
  const { t } = useTalentCopy();
  const [avail, setAvail] = useState<string[]>(p.availability);
  const [skills, setSkills] = useState(p.skills.map((k) => k.name).join(", "));
  const { data: apps } = useTalentLoad<TalentApplicationDto[]>("me/applications");
  const count = (st: string[]) => apps?.filter((a) => st.includes(a.stage)).length ?? "…";
  return (
    <>
      <div className={s.kpis}>
        <div className={`${s.card} ${s.kpi}`}><b>{count(["APPLIED", "UNDER_REVIEW"])}</b><span className={s.meta}>{t("applications")}</span></div>
        <div className={`${s.card} ${s.kpi}`}><b>{count(["SHORTLISTED"])}</b><span className={s.meta}>{t("shortlisted")}</span></div>
      </div>
      <section className={s.card}>
        <AvailabilityPicker value={avail} onChange={setAvail} />
        <div><button type="button" className={`${s.btn} ${s.primary}`} disabled={!avail.length} onClick={() => void act(talentSend("me/availability", { availability: avail }, "PUT"))}>{t("saveChanges")}</button></div>
        <p className={s.meta}>{date(p.availabilityUpdatedAt)}</p>
      </section>
      <section className={s.card}>
        <Field label={t("skills")}><input value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="Haircut, Keratin, Bridal makeup" /></Field>
        <div className={s.chips}>{p.skills.map((k) => <SkillChip key={k.name} skill={k} />)}</div>
        <div><button type="button" className={`${s.btn} ${s.primary}`} onClick={() => void act(talentSend("me/skills", { skills: list(skills) }, "PUT"))}>{t("saveChanges")}</button></div>
      </section>
    </>
  );
}

function Applications() {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const { data, error, reload } = useTalentLoad<TalentApplicationDto[]>("me/applications");
  const [msg, setMsg] = useState<string | null>(null);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Skeletons n={2} />;
  if (!data.length) return <Empty>{t("noJobs")} <Link href="/talent/jobs">{t("findJob")}</Link></Empty>;
  const act = (id: string, a: string) => talentSend(`me/applications/${id}/${a}`).then(reload).catch((e) => setMsg(talentError(e)));
  return (
    <>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      <div className={s.grid}>
        {data.map((a) => {
          const open = TALENT_WITHDRAWABLE.includes(a.stage);
          return (
            <article key={a.id} className={s.card}>
              <div className={s.split}><h3><Link href={`/talent/jobs/${a.vacancy.id}`}>{a.vacancy.title}</Link></h3><span className={`${s.chip} ${open ? s.ok : ""}`}>{word(a.stage, hi)}</span></div>
              <p className={s.meta}>{a.vacancy.employer.displayName} · {a.vacancy.city}</p>
              <ol className={s.timeline}>{a.history.map((h, i) => <li key={i}>{word(h.stage, hi)} · {date(h.at)}</li>)}</ol>
              {open && <div className={s.row}>
                <button type="button" className={s.btn} hidden={!["APPLIED", "UNDER_REVIEW", "SHORTLISTED"].includes(a.stage)} disabled={!!a.interviewRequestedAt} onClick={() => void act(a.id, "request-interview")}>{a.interviewRequestedAt ? t("interviewRequested") : t("requestInterview")}</button>
                <button type="button" className={`${s.btn} ${s.danger}`} onClick={() => { if (window.confirm(t("withdraw"))) void act(a.id, "withdraw"); }}>{t("withdraw")}</button>
              </div>}
              <button type="button" className={s.btn} onClick={() => talentSend(`me/blocks/${a.vacancy.employer.id}`, undefined, "PUT").then(() => setMsg(`${t("blocked")}: ${a.vacancy.employer.displayName}`)).catch((e) => setMsg(talentError(e)))}>{t("block")}</button>
            </article>
          );
        })}
      </div>
    </>
  );
}

function Saved() {
  const { t } = useTalentCopy();
  const { data, error } = useTalentLoad<TalentVacancyCard[]>("me/saved");
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Skeletons n={2} />;
  return data.length ? <div className={s.grid}>{data.map((j) => <JobCard key={j.id} job={j} />)}</div> : <Empty>{t("noJobs")}</Empty>;
}

const KIND: Record<TalentFileKind, string> = { PHOTO: "Profile photo", WORK: "Work photo", BEFORE_AFTER: "Before / after", VIDEO: "Video", CERTIFICATE: "Certificate (private)" };
const ACCEPT: Record<TalentFileKind, string> = { PHOTO: "image/*", WORK: "image/*", BEFORE_AFTER: "image/*", VIDEO: "video/mp4,video/webm", CERTIFICATE: "image/*,application/pdf" };
function Portfolio({ p, act }: { p: TalentProfileDto; act: Act }) {
  const { t } = useTalentCopy();
  const [kind, setKind] = useState<TalentFileKind>("WORK");
  const [caption, setCaption] = useState("");
  const [skill, setSkill] = useState("");
  const [isPublic, setPublic] = useState(false);
  const [consent, setConsent] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const publishable = !["PHOTO", "CERTIFICATE"].includes(kind);
  return (
    <>
      <form className={s.card} onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        if (!file) return;
        setBusy(true);
        void act(talentUpload("me/files", file, { kind, caption, skill, isPublic: String(publishable && isPublic), customerConsent: String(publishable && consent) })).then((ok) => {
          setBusy(false);
          if (ok) { form.reset(); setFile(null); setCaption(""); setSkill(""); setPublic(false); setConsent(false); }
        });
      }}>
        <div className={s.form}>
          <Field label={t("upload")}><select value={kind} onChange={(e) => setKind(e.target.value as TalentFileKind)}>{TALENT_FILE_KINDS.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</select></Field>
          <Field label="JPG, PNG, WebP, MP4, WebM, PDF"><input type="file" accept={ACCEPT[kind]} required onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          <Field label={t("caption")}><input value={caption} maxLength={200} onChange={(e) => setCaption(e.target.value)} /></Field>
          <Field label={t("skills")}><input value={skill} maxLength={60} onChange={(e) => setSkill(e.target.value)} /></Field>
          {publishable && <><Check label={t("customerOk")} checked={consent} onChange={setConsent} /><Check label={t("showPublicly")} checked={isPublic} onChange={setPublic} /></>}
        </div>
        <div><button className={`${s.btn} ${s.primary}`} disabled={!file || busy || (publishable && isPublic && !consent)}>{busy ? t("loading") : t("upload")}</button></div>
      </form>
      {p.files.length === 0 ? <Empty>{t("guide1")}</Empty> : (
        <div className={s.gallery}>
          {p.files.map((f) => (
            <figure key={f.id} className={s.card}>
              <PrivateMedia path={f.path} mime={f.mimeType} alt={f.caption ?? KIND[f.kind]} />
              <figcaption className={s.meta}>{KIND[f.kind]}{f.caption ? ` · ${f.caption}` : ""}</figcaption>
              {!["PHOTO", "CERTIFICATE"].includes(f.kind) && <>
                <Check label={t("customerOk")} checked={f.customerConsent} onChange={(v) => void act(talentSend(`me/files/${f.id}`, { caption: f.caption, skill: f.skill, customerConsent: v, isPublic: v && f.isPublic }, "PATCH"))} />
                {f.customerConsent && <Check label={t("showPublicly")} checked={f.isPublic} onChange={(v) => void act(talentSend(`me/files/${f.id}`, { caption: f.caption, skill: f.skill, customerConsent: true, isPublic: v }, "PATCH"))} />}
              </>}
              <button type="button" className={`${s.btn} ${s.danger}`} onClick={() => void act(talentSend(`me/files/${f.id}`, undefined, "DELETE"))}>{t("remove")}</button>
            </figure>
          ))}
        </div>
      )}
    </>
  );
}

function History({ p, act }: { p: TalentProfileDto; act: Act }) {
  const { t } = useTalentCopy();
  const [h, setH] = useState({ employerName: "", title: "", fromMonth: "", toMonth: "", description: "", isPublic: false });
  const [r, setR] = useState({ name: "", relationship: "", phone: "", consented: false });
  return (
    <>
      <section className={s.card}>
        <h2 className={s.h2}>{t("history")}</h2>
        {p.history.map((x) => <div key={x.id} className={s.split}><div><b>{x.title}</b><p className={s.meta}>{x.employerName} · {x.fromMonth} – {x.toMonth ?? "…"} · {t("selfDeclared")}</p></div><button type="button" className={s.btn} onClick={() => void act(talentSend(`me/history/${x.id}`, undefined, "DELETE"))}>{t("remove")}</button></div>)}
        <form onSubmit={(e) => { e.preventDefault(); void act(talentSend("me/history", { ...h, toMonth: h.toMonth || null })).then((ok) => ok && setH({ employerName: "", title: "", fromMonth: "", toMonth: "", description: "", isPublic: false })); }}>
          <div className={s.form}>
            <Field label="Salon / business"><input required minLength={2} maxLength={120} value={h.employerName} onChange={(e) => setH({ ...h, employerName: e.target.value })} /></Field>
            <Field label={t("work")}><input required minLength={2} maxLength={100} value={h.title} onChange={(e) => setH({ ...h, title: e.target.value })} /></Field>
            <Field label="From"><input type="month" required value={h.fromMonth} onChange={(e) => setH({ ...h, fromMonth: e.target.value })} /></Field>
            <Field label="To"><input type="month" value={h.toMonth} onChange={(e) => setH({ ...h, toMonth: e.target.value })} /></Field>
            <Field label={t("description")} wide><textarea maxLength={600} value={h.description} onChange={(e) => setH({ ...h, description: e.target.value })} /></Field>
            <Check label={t("showPublicly")} checked={h.isPublic} onChange={(v) => setH({ ...h, isPublic: v })} />
          </div>
          <button className={`${s.btn} ${s.primary}`}>{t("add")}</button>
        </form>
      </section>
      <section className={s.card}>
        <h2 className={s.h2}>{t("references")}</h2>
        <p className={s.meta}>{t("privacyNote")}</p>
        {p.references.map((x) => <div key={x.id} className={s.split}><div><b>{x.name}</b><p className={s.meta}>{x.relationship} · {x.phone}</p></div><button type="button" className={s.btn} onClick={() => void act(talentSend(`me/references/${x.id}`, undefined, "DELETE"))}>{t("remove")}</button></div>)}
        <form onSubmit={(e) => { e.preventDefault(); void act(talentSend("me/references", r)).then((ok) => ok && setR({ name: "", relationship: "", phone: "", consented: false })); }}>
          <div className={s.form}>
            <Field label={t("fullName")}><input required minLength={2} value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} /></Field>
            <Field label="Relationship"><input required minLength={2} value={r.relationship} onChange={(e) => setR({ ...r, relationship: e.target.value })} /></Field>
            <Field label="Mobile"><input required type="tel" value={r.phone} onChange={(e) => setR({ ...r, phone: e.target.value })} /></Field>
            <Check label="This person agreed to be my reference" checked={r.consented} onChange={(v) => setR({ ...r, consented: v })} />
          </div>
          <button className={`${s.btn} ${s.primary}`} disabled={!r.consented}>{t("add")}</button>
        </form>
      </section>
    </>
  );
}

function Privacy({ p, act, publicOn }: { p: TalentProfileDto; act: Act; publicOn: boolean }) {
  const { t } = useTalentCopy();
  const router = useRouter();
  const [v, setV] = useState({ visibility: p.visibility, showRates: p.showRates, showHistory: p.showHistory, featuredOptIn: p.featuredOptIn, visibleToCurrentEmployer: p.visibleToCurrentEmployer });
  const [publicConsent, setPC] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const going = v.visibility === "PUBLIC" && p.visibility !== "PUBLIC";
  const url = typeof window === "undefined" ? "" : `${window.location.origin}/talent/professionals/${p.slug}`;
  const opts: [TalentVisibility, TalentCopyKey][] = [["PRIVATE", "visPrivate"], ["EMPLOYERS", "visEmployers"], ["PUBLIC", "visPublic"]];
  return (
    <>
      <section className={s.card}>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className={s.field}>{t("privacy")}</legend>
          {opts.filter(([k]) => k !== "PUBLIC" || publicOn).map(([k, label]) => <label key={k} className={s.check}><input type="radio" name="vis" checked={v.visibility === k} onChange={() => setV({ ...v, visibility: k })} /> <span>{t(label)}</span></label>)}
        </fieldset>
        {going && <Check label={t("publicConsent")} checked={publicConsent} onChange={setPC} />}
        <Check label={t("showRates")} checked={v.showRates} onChange={(x) => setV({ ...v, showRates: x })} />
        <Check label={t("showHistory")} checked={v.showHistory} onChange={(x) => setV({ ...v, showHistory: x })} />
        {v.visibility === "PUBLIC" && <Check label={t("featured")} checked={v.featuredOptIn} onChange={(x) => setV({ ...v, featuredOptIn: x })} />}
        <Check label={t("currentEmployer")} checked={v.visibleToCurrentEmployer} onChange={(x) => setV({ ...v, visibleToCurrentEmployer: x })} />
        <p className={s.meta}>{t("privacyNote")}</p>
        <div><button type="button" className={`${s.btn} ${s.primary}`} disabled={going && !publicConsent} onClick={() => void act(talentSend("me/privacy", { ...v, publicConsent }, "PUT"))}>{t("saveChanges")}</button></div>
      </section>
      {p.visibility === "PUBLIC" && publicOn && (
        <section className={s.card}>
          <h2 className={s.h2}>{t("share")}</h2>
          <QRCodeSVG value={url} size={144} title={t("viewPublic")} />
          <div className={s.row}><button type="button" className={s.btn} onClick={() => void navigator.clipboard?.writeText(url)}>{t("share")}</button><a className={s.btn} href={`https://wa.me/?text=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer">WhatsApp</a></div>
        </section>
      )}
      {p.blocks.length > 0 && <section className={s.card}><h2 className={s.h2}>{t("blocked")}</h2>{p.blocks.map((b) => <div key={b.employerId} className={s.split}><span>{b.name}</span><button type="button" className={s.btn} onClick={() => void act(talentSend(`me/blocks/${b.employerId}`, undefined, "DELETE"))}>{t("unblock")}</button></div>)}</section>}
      <section className={s.card}>
        {error && <p className={`${s.msg} ${s.bad}`} role="alert">{error}</p>}
        <div className={s.row}>
          <button type="button" className={s.btn} onClick={() => {
            talentExport().catch((e) => setError(talentError(e)));
          }}>{t("exportData")}</button>
          <button type="button" className={`${s.btn} ${s.danger}`} onClick={() => {
            if (window.confirm(`${t("deleteProfile")}?`)) talentSend("me", undefined, "DELETE").then(() => router.push("/talent")).catch((e) => setError(talentError(e)));
          }}>{t("deleteProfile")}</button>
        </div>
      </section>
    </>
  );
}
async function talentExport() {
  const { talentGet } = await import("../../lib/talent");
  const data = await talentGet<unknown>("me/export");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  a.download = "fastque-talent-data.json";
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Printable résumé: the browser's "Save as PDF" keeps Hindi text correct. The owner's own view only. */
export function Resume() {
  const { t, lang, prof } = useTalentCopy();
  const hi = lang === "hi";
  const { data: p, error } = useTalentLoad<TalentProfileDto>("me");
  if (error) return <TalentPage narrow><ErrorNote error={error} /></TalentPage>;
  if (!p) return <TalentPage narrow><Skeletons n={1} /></TalentPage>;
  return (
    <TalentPage narrow>
      <div className={s.noPrint}><button type="button" className={`${s.btn} ${s.primary}`} onClick={() => window.print()}>{t("print")}</button></div>
      <article className={s.card}>
        <h1 className={s.h1}>{p.fullName}</h1>
        <p className={s.sub}>{prof(p.category)} · {[p.locality, p.city].filter(Boolean).join(", ")} · {experience(p.experienceMonths, hi)}</p>
        <p className={s.meta}>{[p.phone, p.email].filter(Boolean).join(" · ")}</p>
        {p.bio && <p className={s.pre}>{p.bio}</p>}
        <dl className={s.dl}>
          <div><dt>{t("availability")}</dt><dd>{p.availability.map((a) => word(a, hi)).join(", ")}</dd></div>
          <div><dt>{t("languages").split("(")[0]}</dt><dd>{p.languages.join(", ") || "—"}</dd></div>
          {p.expectedSalaryPaise && <div><dt>{t("salary")}</dt><dd>{rupees(p.expectedSalaryPaise)}</dd></div>}
          <div><dt>{t("notice")}</dt><dd>{p.noticeDays}</dd></div>
        </dl>
        {p.skills.length > 0 && <section><h2 className={s.h2}>{t("skills")}</h2><div className={s.chips}>{p.skills.map((k) => <SkillChip key={k.name} skill={k} />)}</div></section>}
        {p.history.length > 0 && <section><h2 className={s.h2}>{t("history")}</h2>{p.history.map((h) => <div key={h.id}><b>{h.title}</b>, {h.employerName} <span className={s.meta}>({h.fromMonth} – {h.toMonth ?? "…"})</span>{h.description && <p className={s.pre}>{h.description}</p>}</div>)}</section>}
      </article>
    </TalentPage>
  );
}
