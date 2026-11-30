"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { RECRUIT_EMPLOYMENT_LABEL, RECRUIT_PROFESSIONS, RECRUIT_PROFESSION_LABEL, RECRUIT_STARTERS } from "@barbercue/shared";
import { useAuth } from "../../../lib/auth-context";
import { connectErrorText } from "../../../lib/connect";
import { PAY_UNIT, recruitApi, rupeesFromPaise, type RecruitJobDto } from "../../../lib/connect-recruitment";
import { ApiError } from "../../../lib/api";
import s from "../connect.module.css";

const pay = (j: RecruitJobDto) => `${rupeesFromPaise(j.payMinPaise)}${j.payMaxPaise !== j.payMinPaise ? `–${rupeesFromPaise(j.payMaxPaise)}` : ""}/${PAY_UNIT[j.payUnit] ?? j.payUnit}`;

/** /jobs: browse salon jobs. No sign-in needed. */
export function JobsList() {
  const [jobs, setJobs] = useState<RecruitJobDto[] | null>(null);
  const [city, setCity] = useState("");
  const [profession, setProfession] = useState("");
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    const qs = new URLSearchParams();
    if (city) qs.set("city", city);
    if (profession) qs.set("profession", profession);
    if (type) qs.set("employmentType", type);
    if (q) qs.set("q", q);
    recruitApi<{ jobs: RecruitJobDto[] }>(`jobs?${qs}`).then((r) => { setJobs(r.jobs); setError(null); }).catch((e) => setError(connectErrorText(e)));
  }, [city, profession, type, q]);
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);
  return (
    <div className={`${s.root} ${s.page}`} style={{ maxWidth: 960 }}>
      <div className={s.between}>
        <h1 className={s.h1}>Salon jobs & shifts</h1>
        <Link className={`${s.ghost} ${s.small}`} href="/account/recruitment">My work profile</Link>
      </div>
      <p className={s.muted}>Message a salon owner directly, ask a question first or apply. Your phone number is never shown without your consent.</p>
      <section className={s.card} aria-label="Filters">
        <div className={s.row}>
          <input className={s.input} style={{ flex: "2 1 180px" }} type="search" placeholder="Search jobs or salons" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
          <input className={s.input} style={{ flex: "1 1 120px" }} placeholder="City" value={city} onChange={(e) => setCity(e.target.value)} aria-label="City" />
          <select className={s.input} style={{ flex: "1 1 140px" }} value={profession} onChange={(e) => setProfession(e.target.value)} aria-label="Profession">
            <option value="">All professions</option>
            {RECRUIT_PROFESSIONS.map((p) => <option key={p} value={p}>{RECRUIT_PROFESSION_LABEL[p]}</option>)}
          </select>
          <select className={s.input} style={{ flex: "1 1 120px" }} value={type} onChange={(e) => setType(e.target.value)} aria-label="Job type">
            <option value="">Any type</option>
            {Object.entries(RECRUIT_EMPLOYMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      </section>
      {error && <p className={s.bannerError} role="alert">{error}</p>}
      {jobs === null && <><div className={s.skeleton} /><div className={s.skeleton} /></>}
      {jobs?.length === 0 && <div className={s.empty}><p>No open jobs match these filters yet.</p></div>}
      <div style={{ display: "grid", gap: 10 }}>
        {jobs?.map((j) => (
          <Link key={j.id} href={`/jobs/${j.id}`} className={s.card} style={{ textDecoration: "none", color: "inherit" }}>
            <div className={s.between}><b>{j.title}</b><span className={s.badge}>{j.employmentLabel}</span></div>
            <span>{j.salon?.name}{j.salon?.verified ? " ✓" : ""} · {[j.salon?.locality, j.salon?.city].filter(Boolean).join(", ")}</span>
            <span className={s.muted}>{pay(j)}{j.hours ? ` · ${j.hours}` : ""} · {j.vacancies} opening{j.vacancies > 1 ? "s" : ""}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

type Intent = "CONNECT" | "ASK" | "REQUEST_INTERVIEW" | "APPLY";
const INTENT_LABEL: Record<Intent, string> = { APPLY: "Apply now", CONNECT: "Connect with owner", ASK: "Ask a question", REQUEST_INTERVIEW: "Request interview" };

/** /jobs/[id]: the job, the salon's public facts and the actions. Contacting needs a quick OTP sign-in and a minimal profile. */
export function JobDetail({ jobId }: { jobId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const { status } = useAuth();
  const authed = status === "authenticated";
  const [job, setJob] = useState<RecruitJobDto | null>(null);
  const [mine, setMine] = useState<{ conversationId: string | null; applied: boolean } | null>(null);
  const [intent, setIntent] = useState<Intent | null>(null);
  const [needProfile, setNeedProfile] = useState(false);
  const [body, setBody] = useState("");
  const [starter, setStarter] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status === "loading") return;
    recruitApi<{ job: RecruitJobDto; mine: typeof mine }>(authed ? `me/jobs/${jobId}` : `jobs/${jobId}`)
      .then((r) => { setJob(r.job); setMine(r.mine); })
      .catch((e) => setMsg(connectErrorText(e)));
  }, [jobId, authed, status]);

  // Coming back from the OTP sign-in with the action the visitor tapped.
  const act = params.get("act") as Intent | null;
  const [resumed, setResumed] = useState(false);
  if (authed && act && !resumed && INTENT_LABEL[act]) {
    setResumed(true);
    setIntent(act);
  }

  const start = (i: Intent) => {
    if (!authed) {
      router.push(`/login?next=${encodeURIComponent(`/jobs/${jobId}?act=${i}`)}`);
      return;
    }
    setIntent(i);
  };
  const submit = async () => {
    if (!intent) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await recruitApi<{ conversationId: string }>(`me/jobs/${jobId}/contact`, "POST", { intent, starterKey: starter ?? undefined, body: body.trim() || undefined });
      router.push(`/account/messages?c=${r.conversationId}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "RECRUIT_PROFILE_REQUIRED") setNeedProfile(true);
      else setMsg(connectErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  const share = async () => {
    const url = window.location.origin + `/jobs/${jobId}`;
    try {
      if (navigator.share) await navigator.share({ title: job?.title, url });
      else {
        await navigator.clipboard.writeText(url);
        setMsg("Link copied.");
      }
    } catch {
      /* the visitor closed the share sheet */
    }
  };
  const save = async () => {
    if (!authed) return router.push(`/login?next=${encodeURIComponent(`/jobs/${jobId}`)}`);
    if (!job) return;
    try {
      const r = await recruitApi<{ saved: boolean }>(`me/saved/${jobId}`, job.saved ? "DELETE" : "POST");
      setJob({ ...job, saved: r.saved });
    } catch (e) {
      setMsg(connectErrorText(e));
    }
  };

  if (!job) return <div className={`${s.root} ${s.page}`} style={{ maxWidth: 820 }}>{msg ? <p className={s.bannerError}>{msg}</p> : <div className={s.skeleton} />}</div>;
  return (
    <div className={`${s.root} ${s.page}`} style={{ maxWidth: 820 }}>
      <Link className={s.muted} href="/jobs">← All jobs</Link>
      <section className={s.card}>
        <div className={s.between}><h1 className={s.h1}>{job.title}</h1><span className={s.badge}>{job.employmentLabel}</span></div>
        {job.salon && (
          <div className={s.row}>
            <b>{job.salon.name}</b>
            {job.salon.verified && <span className={`${s.badge} ${s.ok}`}>Verified salon</span>}
            {job.salon.rating != null && <span className={s.badge}>★ {job.salon.rating} ({job.salon.reviewCount})</span>}
            <span className={s.muted}>{[job.salon.locality, job.salon.city].filter(Boolean).join(", ")}</span>
          </div>
        )}
        <div className={s.kv}>
          <div><span>Pay</span><b>{pay(job)}</b></div>
          {job.hours && <div><span>Hours</span><b>{job.hours}</b></div>}
          <div><span>Openings</span><b>{job.vacancies}</b></div>
          <div><span>Role</span><b>{job.professionLabel}</b></div>
        </div>
        <p className={s.body}>{job.description}</p>
        {!!job.skills.length && <div className={s.row}>{job.skills.map((k) => <span key={k} className={s.badge}>{k}</span>)}</div>}
        {job.status !== "OPEN" && <p className={s.banner}>This job is closed. You can still message the salon.</p>}
      </section>
      {msg && <p className={s.banner} role="status">{msg}</p>}
      {mine?.conversationId && <Link className={s.btn} href={`/account/messages?c=${mine.conversationId}`}>Open your conversation with {job.salon?.name}</Link>}
      <div className={s.row}>
        {job.status === "OPEN" && !mine?.applied && <button className={s.btn} onClick={() => start("APPLY")}>Apply now</button>}
        {mine?.applied && <span className={`${s.badge} ${s.ok}`}>Applied</span>}
        <button className={s.ghost} onClick={() => start("CONNECT")}>Connect with owner</button>
        <button className={s.ghost} onClick={() => start("ASK")}>Ask a question</button>
        <button className={s.ghost} onClick={() => start("REQUEST_INTERVIEW")}>Request interview</button>
        {job.salon?.profilePath && <Link className={s.ghost} href={job.salon.profilePath}>View salon profile</Link>}
        <button className={s.ghost} onClick={() => void share()}>Share job</button>
        <button className={s.ghost} aria-pressed={job.saved} onClick={() => void save()}>{job.saved ? "Saved ✓" : "Save job"}</button>
      </div>
      {!authed && <p className={s.muted}>Browsing needs no account. To message the salon you sign in once with your mobile number (OTP).</p>}
      {intent && needProfile && <QuickProfile onDone={() => { setNeedProfile(false); void submit(); }} />}
      {intent && !needProfile && (
        <section className={s.card} aria-label={INTENT_LABEL[intent]}>
          <b>{INTENT_LABEL[intent]}</b>
          {intent !== "APPLY" && (
            <div className={s.chips} style={{ padding: 0, flexWrap: "wrap" }}>
              {RECRUIT_STARTERS.map((t) => <button key={t.key} type="button" className={s.chip} aria-pressed={starter === t.key} onClick={() => { setStarter(t.key); setBody(""); }}>{t.text}</button>)}
            </div>
          )}
          <textarea className={s.input} rows={3} maxLength={2000} placeholder={intent === "APPLY" ? "A short note for the salon (optional)" : "Or write your own message"} value={body} onChange={(e) => { setBody(e.target.value); setStarter(null); }} />
          <div className={s.row}>
            <button className={s.btn} disabled={busy} onClick={() => void submit()}>{intent === "APPLY" ? "Send application" : "Send"}</button>
            <button className={s.ghost} onClick={() => setIntent(null)}>Cancel</button>
          </div>
          <span className={s.muted}>The job is attached to the conversation automatically. FastQue never asks you to pay to get a job.</span>
        </section>
      )}
    </div>
  );
}

/** The minimum a salon needs to reply: name, profession, city. Everything else can come later. */
export function QuickProfile({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [profession, setProfession] = useState<string>("HAIR_STYLIST");
  const [city, setCity] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <form className={s.card} onSubmit={(e) => { e.preventDefault(); recruitApi("me/profile", "PUT", { displayName: name, profession, city }).then(onDone).catch((x) => setErr(connectErrorText(x))); }}>
      <b>Tell the salon who you are</b>
      <div className={s.row}>
        <label className={s.field} style={{ flex: "1 1 160px" }}>Your name<input className={s.input} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className={s.field} style={{ flex: "1 1 160px" }}>Profession
          <select className={s.input} value={profession} onChange={(e) => setProfession(e.target.value)}>{RECRUIT_PROFESSIONS.map((p) => <option key={p} value={p}>{RECRUIT_PROFESSION_LABEL[p]}</option>)}</select>
        </label>
        <label className={s.field} style={{ flex: "1 1 120px" }}>City<input className={s.input} required maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} /></label>
      </div>
      {err && <p className={s.bannerError}>{err}</p>}
      <button className={s.btn} type="submit">Continue</button>
      <span className={s.muted}>Salons cannot find you in search unless you turn that on later in your work profile.</span>
    </form>
  );
}
