"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  TALENT_AVAILABILITY, TALENT_JOB_TYPES, TALENT_PROFESSIONS, type TalentLandingDto, type TalentPage as PageDto, type TalentPublicProfile, type TalentStage, type TalentVacancyCard, type TalentVacancyDto,
} from "@barbercue/shared";
import { useAuth } from "../../lib/auth-context";
import { ApiError } from "../../lib/api";
import { date, experience, payRange, talentError, talentSend, toPaise, useTalentCopy, useTalentLoad, word } from "../../lib/talent";
import { Check, Empty, ErrorNote, Field, JobCard, Pager, ProCard, ProfileBody, ReportButton, Skeletons, TalentPage } from "./TalentUi";
import { Badges, PublicReviews } from "./Trust";
import s from "./talent.module.css";

/** Asks the browser for the position only when the person taps the button; it is never stored. */
function useHere(onHere: (lat: number, lng: number) => void) {
  const [denied, setDenied] = useState(false);
  const ask = () => {
    if (!navigator.geolocation) return setDenied(true);
    navigator.geolocation.getCurrentPosition((p) => onHere(+p.coords.latitude.toFixed(3), +p.coords.longitude.toFixed(3)), () => setDenied(true), { timeout: 10_000 });
  };
  return { ask, denied };
}

export function Landing() {
  const { t, prof } = useTalentCopy();
  const router = useRouter();
  const { data, error, reload } = useTalentLoad<TalentLandingDto>("public/landing");
  const [q, setQ] = useState("");
  const [city, setCity] = useState("");
  const here = useHere((lat, lng) => router.push(`/talent/jobs?lat=${lat}&lng=${lng}`));
  return (
    <TalentPage>
      <section className={s.hero}>
        <p>{t("brand")} · {t("tagline")}</p>
        <h1>{t("heroTitle")}</h1>
        <p>{t("heroLead")}</p>
        <div className={s.ways}>
          <Link href="/talent/jobs">{t("findJob")}</Link>
          <Link href="/talent/employers">{t("hireStaff")}</Link>
          <Link href="/talent/instant-hiring">{t("instantHiring")}</Link>
        </div>
        <form className={s.search} role="search" onSubmit={(e) => {
          e.preventDefault();
          const p = new URLSearchParams();
          if (q) p.set("q", q);
          if (city) p.set("city", city);
          router.push(`/talent/jobs?${p}`);
        }}>
          <input aria-label={t("what")} placeholder={t("what")} value={q} maxLength={80} onChange={(e) => setQ(e.target.value)} />
          <input aria-label={t("where")} placeholder={t("where")} value={city} maxLength={80} onChange={(e) => setCity(e.target.value)} />
          <button className={`${s.btn} ${s.primary}`}>{t("search")}</button>
          <button type="button" className={s.btn} onClick={here.ask}>{t("nearMe")}</button>
        </form>
        {here.denied && <p role="status">{t("locationDenied")}</p>}
      </section>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons /> : (
        <>
          {data.featured.length > 0 && <section><h2 className={s.h2}>{t("featuredJobs")}</h2><div className={s.grid}>{data.featured.map((j) => <JobCard key={j.id} job={j} />)}</div></section>}
          {data.urgent.length > 0 && <section><h2 className={s.h2}>{t("urgentJobs")}</h2><div className={s.grid}>{data.urgent.map((j) => <JobCard key={j.id} job={j} />)}</div></section>}
          <section>
            <h2 className={s.h2}>{t("recentJobs")}</h2>
            {data.recent.length ? <div className={s.grid}>{data.recent.map((j) => <JobCard key={j.id} job={j} />)}</div> : <Empty>{t("noJobsYet")}</Empty>}
          </section>
          {data.professions.length > 0 && <section><h2 className={s.h2}>{t("popularProfessions")}</h2><div className={s.chips}>{data.professions.map((p) => <Link key={p.slug} className={s.chip} href={`/talent/jobs?profession=${p.slug}`}>{prof(p.slug)} ({p.count})</Link>)}</div></section>}
          {data.cities.length > 0 && <section><h2 className={s.h2}>{t("popularCities")}</h2><div className={s.chips}>{data.cities.map((c) => <Link key={c.name} className={s.chip} href={`/talent/jobs?city=${encodeURIComponent(c.name)}`}>{c.name} ({c.count})</Link>)}</div></section>}
          {data.featuredProfessionals.length > 0 && <section><h2 className={s.h2}>{t("featuredPros")}</h2><div className={s.grid}>{data.featuredProfessionals.map((p) => <ProCard key={p.id} p={p} open />)}</div></section>}
        </>
      )}
      <div className={s.grid}>
        <section className={s.card}>
          <h2 className={s.h2}>{t("guidance")}</h2>
          {(["guide1", "guide2", "guide3"] as const).map((k) => <p key={k} className={s.pre}>{t(k)}</p>)}
          <Link className={`${s.btn} ${s.primary}`} href="/talent/register">{t("registerPro")}</Link>
        </section>
        <section className={s.card}>
          <h2 className={s.h2}>{t("employerBenefits")}</h2>
          {(["benefit1", "benefit2", "benefit3"] as const).map((k) => <p key={k} className={s.pre}>{t(k)}</p>)}
          <Link className={`${s.btn} ${s.primary}`} href="/talent/employers">{t("registerEmployer")}</Link>
        </section>
      </div>
    </TalentPage>
  );
}

const TOGGLES = ["accommodation", "food", "immediate", "verified", "relocation", "urgent"] as const;
/** Remounted per query, so the form always matches the address bar (back button included). */
export function JobsSearch() {
  const key = useSearchParams().toString();
  return <JobsResults key={key} />;
}
function JobsResults() {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const router = useRouter();
  const params = useSearchParams();
  const key = params.toString();
  const { data, error, reload } = useTalentLoad<PageDto<TalentVacancyCard>>(`public/jobs?${key}`);
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(params));
  const go = (next: Record<string, string>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    router.push(`/talent/jobs?${p}`);
  };
  const set = (k: string, v: string) => setF((o) => ({ ...o, [k]: v }));
  const here = useHere((lat, lng) => go({ ...f, lat: String(lat), lng: String(lng), page: "" }));
  return (
    <TalentPage>
      <h1 className={s.h1}>{t("jobs")}</h1>
      <form className={s.card} role="search" onSubmit={(e) => { e.preventDefault(); go({ ...f, page: "" }); }}>
        <div className={s.form}>
          <Field label={t("what")}><input value={f.q ?? ""} maxLength={80} onChange={(e) => set("q", e.target.value)} /></Field>
          <Field label={t("where")}><input value={f.city ?? ""} maxLength={80} onChange={(e) => set("city", e.target.value)} /></Field>
        </div>
        <details>
          <summary className={s.btn}>{t("filters")}</summary>
          <div className={s.form} style={{ marginTop: 12 }}>
            <Field label={t("profession")}><select value={f.profession ?? ""} onChange={(e) => set("profession", e.target.value)}><option value="">{t("anyProfession")}</option>{TALENT_PROFESSIONS.map((p) => <option key={p[0]} value={p[0]}>{hi ? p[2] : p[1]}</option>)}</select></Field>
            <Field label={t("jobType")}><select value={f.jobType ?? ""} onChange={(e) => set("jobType", e.target.value)}><option value="">{t("any")}</option>{TALENT_JOB_TYPES.map((x) => <option key={x} value={x}>{word(x, hi)}</option>)}</select></Field>
            <Field label={t("minPay")}><input type="number" inputMode="numeric" min={0} value={f.minPaise ? String(Number(f.minPaise) / 100) : ""} onChange={(e) => set("minPaise", e.target.value ? String(toPaise(e.target.value)) : "")} /></Field>
            <Field label={`${t("years")} ≤`}><input type="number" min={0} max={50} value={f.maxExperienceMonths ? String(Number(f.maxExperienceMonths) / 12) : ""} onChange={(e) => set("maxExperienceMonths", e.target.value ? String(Number(e.target.value) * 12) : "")} /></Field>
            <Field label={t("skills")}><input value={f.skill ?? ""} onChange={(e) => set("skill", e.target.value)} /></Field>
            <Field label={t("hours")}><input value={f.hours ?? ""} onChange={(e) => set("hours", e.target.value)} /></Field>
            <Field label={t("posted")}><select value={f.postedDays ?? ""} onChange={(e) => set("postedDays", e.target.value)}><option value="">{t("any")}</option>{[1, 7, 30].map((d) => <option key={d} value={d}>{d} {t("days")}</option>)}</select></Field>
            {f.lat && <Field label="km"><select value={f.km ?? "25"} onChange={(e) => set("km", e.target.value)}>{[5, 10, 25, 50, 100].map((k) => <option key={k}>{k}</option>)}</select></Field>}
            {TOGGLES.map((k) => <Check key={k} label={t(k)} checked={f[k] === "true"} onChange={(v) => set(k, v ? "true" : "")} />)}
          </div>
        </details>
        <div className={s.row}>
          <button className={`${s.btn} ${s.primary}`}>{t("search")}</button>
          <button type="button" className={s.btn} onClick={here.ask}>{t("nearMe")}</button>
          {key && <button type="button" className={s.btn} onClick={() => go({})}>{t("clear")}</button>}
        </div>
        {here.denied && <p role="status" className={s.meta}>{t("locationDenied")}</p>}
      </form>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons n={6} /> : data.items.length === 0 ? <Empty>{key ? t("noJobs") : t("noJobsYet")}</Empty> : (
        <>
          <p className={s.meta} role="status">{data.total} {t("jobs")}</p>
          <div className={s.grid}>{data.items.map((j) => <JobCard key={j.id} job={j} />)}</div>
          <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={(p) => go({ ...f, page: String(p) })} />
        </>
      )}
    </TalentPage>
  );
}

interface JobState { hasProfile: boolean; saved: boolean; application: { id: string; stage: TalentStage } | null }
export function JobDetail({ id }: { id: string }) {
  const { t, lang, prof } = useTalentCopy();
  const hi = lang === "hi";
  const { status } = useAuth();
  const { data: job, error, reload } = useTalentLoad<TalentVacancyDto>(`public/jobs/${id}`);
  const { data: me, setData: setMe } = useTalentLoad<JobState>(status === "authenticated" ? `me/jobs/${id}` : null);
  const [note, setNote] = useState("");
  const [sharePhone, setSharePhone] = useState(false);
  const [own, setOwn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (error) return <TalentPage narrow><ErrorNote error={error} retry={reload} /><Link className={s.btn} href="/talent/jobs">{t("jobs")}</Link></TalentPage>;
  if (!job) return <TalentPage narrow><Skeletons n={2} /></TalentPage>;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (err) {
      if (err instanceof ApiError && err.code === "TALENT_CURRENT_EMPLOYER") setOwn(true);
      else setMsg(talentError(err));
    } finally {
      setBusy(false);
    }
  };
  const apply = (confirmCurrentEmployer = false) => run(async () => setMe(await talentSend<JobState>(`jobs/${id}/apply`, { note, sharePhone, confirmCurrentEmployer })));
  const rows: [string, string | null][] = [
    [t("jobType"), word(job.jobType, hi)], [t("experience"), `${experience(job.experienceMinMonths, hi)}${job.experienceMinMonths ? "+" : ""}`], [t("hours"), job.workingHours], [t("days"), job.workingDays],
    [t("weeklyLeave"), job.weeklyLeave], [t("openings"), String(job.openings)], [t("joining"), job.immediateJoining ? t("immediate") : job.joiningDate && date(job.joiningDate)], [t("posted"), job.postedAt && date(job.postedAt)], [t("applyBy"), date(job.applyBy)],
  ];
  const applied = me?.application && me.application.stage !== "WITHDRAWN";
  return (
    <TalentPage narrow>
      <div>
        <p className={s.meta}>{prof(job.profession)}</p>
        <h1 className={s.h1}>{job.title}</h1>
        <p className={s.sub}>{job.employer.displayName} · {[job.locality, job.city].filter(Boolean).join(", ")}</p>
        <div className={s.chips} style={{ marginTop: 8 }}>
          {job.urgent && <span className={`${s.chip} ${s.hot}`}>{t("urgent")}</span>}
          {job.employer.verified && <span className={`${s.chip} ${s.ok}`}>✓ {t("verified")}</span>}
          {job.accommodation && <span className={s.chip}>{t("accommodation")}</span>}
          {job.food && <span className={s.chip}>{t("food")}</span>}
          {job.transport && <span className={s.chip}>{t("transport")}</span>}
        </div>
      </div>
      <Badges list={job.employer.badges} />
      <PublicReviews path={`public/employers/${job.employer.id}/reviews`} />
      <section className={s.card}>
        <p className={s.meta}>{t("guaranteed")}</p>
        <span className={s.pay} style={{ fontSize: "1.4rem" }}>{payRange(job, hi)}</span>
        {job.commissionText && <p className={s.pre}><b>{t("commission")}:</b> {job.commissionText}</p>}
        {job.incentiveText && <p className={s.pre}><b>{t("incentives")}:</b> {job.incentiveText}</p>}
      </section>
      <dl className={s.dl}>{rows.filter((r) => r[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <section><h2 className={s.h2}>{t("description")}</h2><p className={s.pre}>{job.description}</p></section>
      {job.responsibilities && <section><h2 className={s.h2}>{t("responsibilities")}</h2><p className={s.pre}>{job.responsibilities}</p></section>}
      {job.skills.length > 0 && <section><h2 className={s.h2}>{t("skills")}</h2><div className={s.chips}>{job.skills.map((x) => <span key={x} className={s.chip}>{x}</span>)}</div></section>}
      <section className={s.card}>
        {status === "unauthenticated" ? <Link className={`${s.btn} ${s.primary}`} href={`/login?next=/talent/jobs/${id}`}>{t("signIn")}</Link>
          : me && !me.hasProfile ? <><p className={s.meta}>{t("needProfile")}</p><Link className={`${s.btn} ${s.primary}`} href={`/talent/register?next=/talent/jobs/${id}`}>{t("registerPro")}</Link></>
          : applied ? <p className={`${s.msg} ${s.good}`} role="status">✓ {t("applied")} · {word(me!.application!.stage, hi)} · <Link href="/talent/profile?tab=applications">{t("applications")}</Link></p>
          : me && (
            <>
              <Field label={t("note")}><textarea value={note} maxLength={800} onChange={(e) => setNote(e.target.value)} /></Field>
              <Check label={t("sharePhone")} checked={sharePhone} onChange={setSharePhone} />
              {own ? <><p className={`${s.msg} ${s.bad}`} role="alert">{t("yourEmployer")}</p><button type="button" className={`${s.btn} ${s.danger}`} disabled={busy} onClick={() => void apply(true)}>{t("confirmApply")}</button></>
                : <button type="button" className={`${s.btn} ${s.primary}`} disabled={busy} onClick={() => void apply()}>{t("apply")}</button>}
            </>
          )}
        {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
        <div className={s.row}>
          {me?.hasProfile && <button type="button" className={s.btn} disabled={busy} aria-pressed={me.saved} onClick={() => void run(async () => { await talentSend(`me/saved/${id}`, undefined, me.saved ? "DELETE" : "PUT"); setMe({ ...me, saved: !me.saved }); })}>{me.saved ? `♥ ${t("saved")}` : `♡ ${t("save")}`}</button>}
          <button type="button" className={s.btn} onClick={() => void shareLink(job.title)}>{t("share")}</button>
          {status === "authenticated" && <ReportButton targetType="VACANCY" targetId={id} />}
        </div>
      </section>
    </TalentPage>
  );
}
export async function shareLink(title: string) {
  try {
    if (navigator.share) await navigator.share({ title, url: location.href });
    else await navigator.clipboard.writeText(location.href);
  } catch {
    /* the person closed the share sheet */
  }
}

export function ProfessionalsSearch() {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const [f, setF] = useState<Record<string, string>>({});
  const [q, setQ] = useState("");
  const { data, error, reload } = useTalentLoad<PageDto<TalentPublicProfile>>(`public/professionals?${q}`);
  const run = (page = "") => setQ(new URLSearchParams(Object.entries({ ...f, page }).filter(([, v]) => v)).toString());
  return (
    <TalentPage>
      <h1 className={s.h1}>{t("pros")}</h1>
      <ProFilters f={f} setF={setF} onSearch={() => run()} hi={hi} />
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons n={6} /> : data.items.length === 0 ? <Empty>{t("noPros")}</Empty> : (
        <><div className={s.grid}>{data.items.map((p) => <ProCard key={p.id} p={p} open />)}</div><Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={(p) => run(String(p))} /></>
      )}
    </TalentPage>
  );
}
export function ProFilters({ f, setF, onSearch, hi }: { f: Record<string, string>; setF: (f: Record<string, string>) => void; onSearch: () => void; hi: boolean }) {
  const { t } = useTalentCopy();
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  return (
    <form className={s.card} role="search" onSubmit={(e) => { e.preventDefault(); onSearch(); }}>
      <div className={s.form}>
        <Field label={t("profession")}><select value={f.profession ?? ""} onChange={(e) => set("profession", e.target.value)}><option value="">{t("anyProfession")}</option>{TALENT_PROFESSIONS.map((p) => <option key={p[0]} value={p[0]}>{hi ? p[2] : p[1]}</option>)}</select></Field>
        <Field label={t("where")}><input value={f.city ?? ""} maxLength={80} onChange={(e) => set("city", e.target.value)} /></Field>
        <Field label={t("skills")}><input value={f.skill ?? ""} maxLength={60} onChange={(e) => set("skill", e.target.value)} /></Field>
        <Field label={t("availability")}><select value={f.availability ?? ""} onChange={(e) => set("availability", e.target.value)}><option value="">{t("any")}</option>{TALENT_AVAILABILITY.filter((x) => x !== "NOT_LOOKING").map((x) => <option key={x} value={x}>{word(x, hi)}</option>)}</select></Field>
      </div>
      <div className={s.row}><button className={`${s.btn} ${s.primary}`}>{t("search")}</button></div>
    </form>
  );
}

export function PublicProfile({ slug }: { slug: string }) {
  const { t } = useTalentCopy();
  const { status } = useAuth();
  const { data, error } = useTalentLoad<TalentPublicProfile>(`public/professionals/${encodeURIComponent(slug)}`);
  return (
    <TalentPage narrow>
      {error ? <ErrorNote error={error} /> : !data ? <Skeletons n={2} /> : (
        <><ProfileBody p={data} open /><PublicReviews path={`public/professionals/${data.id}/reviews`} /><div className={`${s.row} ${s.noPrint}`}><button type="button" className={s.btn} onClick={() => void shareLink(data.fullName)}>{t("share")}</button>{status === "authenticated" && <ReportButton targetType="PROFESSIONAL" targetId={data.id} />}</div></>
      )}
    </TalentPage>
  );
}

