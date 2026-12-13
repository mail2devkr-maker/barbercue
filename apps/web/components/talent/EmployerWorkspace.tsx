"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  TALENT_EMPLOYER_STAGE_NEXT, TALENT_EMPLOYER_TYPES, TALENT_JOB_TYPES, TALENT_PROFESSIONS, type TalentCandidateDto, type TalentCopyKey, type TalentEmployerDto, type TalentEmployerVacancy, type TalentPage as PageDto, type TalentPublicProfile, type TalentStage,
} from "@barbercue/shared";
import { date, fromPaise, list, payRange, talentError, talentSend, toPaise, useTalentCopy, useTalentLoad, word } from "../../lib/talent";
import { Check, Empty, ErrorNote, Field, Pager, ProCard, ProfileBody, Skeletons, Tabs } from "./TalentUi";
import { Assisted, Board, HiringLists, InviteButton } from "./EmployerHiring";
import { EmployerInstant } from "./Instant";
import { AnalyticsView, Badges, EmployerPlans, EmployerTrust, FieldInvites } from "./Trust";
import { ProFilters } from "./TalentPublicPages";
import s from "./talent.module.css";

/** Owner dashboard tab: finds or creates the salon's Talent employer from the salon already on file. */
export function SalonHireStaff({ salonId }: { salonId: string }) {
  const [e, setE] = useState<TalentEmployerDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let live = true;
    talentSend<TalentEmployerDto>(`employers/salon/${salonId}`).then((x) => live && setE(x)).catch((x) => live && setError(x));
    return () => { live = false; };
  }, [salonId]);
  return <div className={s.page}>{error ? <ErrorNote error={error} /> : e ? <EmployerWorkspace employerId={e.id} /> : <Skeletons />}</div>;
}

type Tab = "overview" | "post" | "vacancies" | "find" | "applications" | "shortlisted" | "board" | "interviews" | "offers" | "hires" | "assisted" | "instant" | "trust" | "plans" | "analytics";
const TABS: { id: Tab; key: TalentCopyKey }[] = [{ id: "overview", key: "overview" }, { id: "post", key: "postJob" }, { id: "vacancies", key: "myVacancies" }, { id: "find", key: "findPros" }, { id: "applications", key: "applications" }, { id: "shortlisted", key: "shortlisted" }, { id: "board", key: "board" }, { id: "interviews", key: "interviews" }, { id: "offers", key: "offers" }, { id: "hires", key: "hires" }, { id: "assisted", key: "assisted" }, { id: "instant", key: "instantHiring" }, { id: "trust", key: "trustTab" }, { id: "plans", key: "plansTab" }, { id: "analytics", key: "analyticsTab" }];

export function EmployerWorkspace({ employerId }: { employerId: string }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const path = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const { data: e, error, reload } = useTalentLoad<TalentEmployerDto>(`employers/${employerId}`);
  const tab = (TABS.find((x) => x.id === params.get("tab"))?.id ?? "overview") as Tab;
  const go = (x: Tab, extra = "") => router.replace(`${path}?tab=${x}${extra}`);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!e) return <Skeletons />;
  return (
    <>
      <div className={s.split}><div><h1 className={s.h1}>{t("hireStaff")}</h1><p className={s.sub}>{e.displayName} · {e.city}</p></div><span className={`${s.chip} ${e.status === "APPROVED" ? s.ok : s.hot}`}>{word(e.status, hi)}</span></div>
      <Badges list={e.badges} />
      {e.status !== "APPROVED" && <p className={s.msg}>{e.status === "PENDING" ? (hi ? "FastQue आपके व्यवसाय की समीक्षा करेगा। तब तक आप ड्राफ़्ट बना सकते हैं।" : "FastQue will review your business. You can prepare drafts meanwhile.") : e.reviewNote}</p>}
      <Tabs label={t("hireStaff")} tabs={TABS.map((x) => ({ id: x.id, label: t(x.key) }))} value={tab} onChange={(x) => go(x)} />
      {tab === "overview" && <Overview e={e} go={go} />}
      {tab === "post" && <VacancyForm e={e} editId={params.get("edit")} done={() => go("vacancies")} />}
      {tab === "vacancies" && <Vacancies e={e} go={go} />}
      {tab === "find" && (e.status === "APPROVED" ? <Find e={e} /> : <Empty>{word(e.status, hi)}</Empty>)}
      {tab === "applications" && <Candidates e={e} vacancyId={params.get("vacancy")} />}
      {tab === "shortlisted" && <Candidates e={e} stage="SHORTLISTED" />}
      {tab === "board" && <Board e={e} />}
      {tab === "interviews" && <HiringLists e={e} show="interviews" />}
      {tab === "offers" && <HiringLists e={e} show="offers" />}
      {tab === "hires" && <HiringLists e={e} show="placements" />}
      {tab === "assisted" && <Assisted e={e} />}
      {tab === "instant" && <EmployerInstant e={e} />}
      {tab === "trust" && <EmployerTrust e={e} />}
      {tab === "plans" && <EmployerPlans e={e} />}
      {tab === "analytics" && <AnalyticsView path={`employers/${e.id}/analytics`} />}
    </>
  );
}

type Go = (t: Tab, extra?: string) => void;
function Overview({ e, go }: { e: TalentEmployerDto; go: Go }) {
  const { t } = useTalentCopy();
  const { data, error } = useTalentLoad<Record<string, number>>(`employers/${e.id}/overview`);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Skeletons n={2} />;
  const k: [string, string][] = [["active", word("ACTIVE")], ["drafts", word("DRAFT")], ["waitingReview", word("PENDING_REVIEW")], ["applications", t("applications")], ["shortlisted", t("shortlisted")]];
  return (
    <>
      <div className={s.kpis}>{k.map(([id, label]) => <div key={id} className={`${s.card} ${s.kpi}`}><b>{data[id]}</b><span className={s.meta}>{label}</span></div>)}</div>
      <div className={s.row}><button type="button" className={`${s.btn} ${s.primary}`} onClick={() => go("post")}>{t("postJob")}</button><button type="button" className={s.btn} onClick={() => go("find")}>{t("findPros")}</button></div>
    </>
  );
}

const plus = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
interface D { title: string; profession: string; jobType: string; city: string; locality: string; min: string; max: string; payPeriod: string; commissionText: string; incentiveText: string; years: string; skills: string; description: string; responsibilities: string; workingHours: string; workingDays: string; weeklyLeave: string; accommodation: boolean; food: boolean; transport: boolean; openings: string; joiningDate: string; immediateJoining: boolean; urgent: boolean; relocationOk: boolean; applyBy: string }
const blank = (e: TalentEmployerDto): D => ({ title: "", profession: "", jobType: "FULL_TIME", city: e.city, locality: e.locality ?? "", min: "", max: "", payPeriod: "MONTH", commissionText: "", incentiveText: "", years: "0", skills: "", description: "", responsibilities: "", workingHours: "", workingDays: "", weeklyLeave: "", accommodation: false, food: false, transport: false, openings: "1", joiningDate: "", immediateJoining: false, urgent: false, relocationOk: false, applyBy: plus(30) });
const fill = (v: TalentEmployerVacancy): D => ({ ...v, locality: v.locality ?? "", min: fromPaise(v.salaryMinPaise), max: fromPaise(v.salaryMaxPaise), commissionText: v.commissionText ?? "", incentiveText: v.incentiveText ?? "", years: String(v.experienceMinMonths / 12), skills: v.skills.join(", "), responsibilities: v.responsibilities ?? "", weeklyLeave: v.weeklyLeave ?? "", openings: String(v.openings), joiningDate: v.joiningDate ?? "" });

function VacancyForm({ e, editId, done }: { e: TalentEmployerDto; editId: string | null; done: () => void }) {
  const { data, error } = useTalentLoad<TalentEmployerVacancy[]>(editId ? `employers/${e.id}/vacancies` : null);
  if (error) return <ErrorNote error={error} />;
  if (editId && !data) return <Skeletons n={1} />;
  const v = data?.find((x) => x.id === editId);
  return <VacancyFields key={editId ?? "new"} e={e} editId={v?.id ?? null} initial={v ? fill(v) : blank(e)} draft={!v || v.status === "DRAFT"} done={done} />;
}
function VacancyFields({ e, editId, initial, draft, done }: { e: TalentEmployerDto; editId: string | null; initial: D; draft: boolean; done: () => void }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const [d, setD] = useState(initial);
  const [saved, setSaved] = useState(editId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof D>(k: K, v: D[K]) => setD((o) => ({ ...o, [k]: v }));
  const input = (k: keyof D, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => <Field label={label}><input value={String(d[k])} onChange={(ev) => set(k, ev.target.value as never)} {...extra} /></Field>;
  const save = async (publish: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const body = { title: d.title, profession: d.profession, jobType: d.jobType, city: d.city, locality: d.locality || null, salaryMinPaise: toPaise(d.min), salaryMaxPaise: toPaise(d.max), payPeriod: d.payPeriod, commissionText: d.commissionText || null, incentiveText: d.incentiveText || null, experienceMinMonths: Math.round(Number(d.years || 0) * 12), skills: list(d.skills), description: d.description, responsibilities: d.responsibilities || null, workingHours: d.workingHours, workingDays: d.workingDays, weeklyLeave: d.weeklyLeave || null, accommodation: d.accommodation, food: d.food, transport: d.transport, openings: Number(d.openings), joiningDate: d.joiningDate || null, immediateJoining: d.immediateJoining, urgent: d.urgent, relocationOk: d.relocationOk, applyBy: d.applyBy };
      const v = await talentSend<TalentEmployerVacancy>(`employers/${e.id}/vacancies${saved ? `/${saved}` : ""}`, body, saved ? "PUT" : "POST");
      setSaved(v.id); // a failed publish after this keeps the saved draft instead of creating a second one
      if (publish) await talentSend(`employers/${e.id}/vacancies/${v.id}/action`, { action: "PUBLISH" });
      done();
    } catch (err) {
      setError(talentError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className={s.card} onSubmit={(ev) => { ev.preventDefault(); const b = (ev.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null; void save(b?.value === "publish"); }}>
      <div className={s.form}>
        {input("title", t("jobTitle"), { required: true, minLength: 4, maxLength: 120 })}
        <Field label={t("profession")}><select required value={d.profession} onChange={(ev) => set("profession", ev.target.value)}><option value="">…</option>{TALENT_PROFESSIONS.map((p) => <option key={p[0]} value={p[0]}>{hi ? p[2] : p[1]}</option>)}</select></Field>
        <Field label={t("jobType")}><select value={d.jobType} onChange={(ev) => set("jobType", ev.target.value)}>{TALENT_JOB_TYPES.map((x) => <option key={x} value={x}>{word(x, hi)}</option>)}</select></Field>
        {input("openings", t("openings"), { type: "number", min: 1, max: 100, required: true })}
        {input("city", t("city"), { required: true, minLength: 2 })}{input("locality", t("locality"))}
        <Field label={`${t("guaranteed")} (₹)`}><div className={s.row} style={{ flexWrap: "nowrap" }}><input aria-label="Minimum" type="number" min={1} required value={d.min} onChange={(ev) => set("min", ev.target.value)} placeholder="Min" /><input aria-label="Maximum" type="number" min={1} value={d.max} onChange={(ev) => set("max", ev.target.value)} placeholder="Max" /></div></Field>
        <Field label="Per"><select value={d.payPeriod} onChange={(ev) => set("payPeriod", ev.target.value)}><option value="MONTH">Month</option><option value="DAY">Day</option><option value="HOUR">Hour</option></select></Field>
        {input("commissionText", t("commission"), { maxLength: 200 })}{input("incentiveText", t("incentives"), { maxLength: 200 })}
        {input("years", t("years"), { type: "number", min: 0, max: 50, step: 0.5 })}{input("skills", t("skills"), { placeholder: "haircut, colour, keratin" })}
        {input("workingHours", t("hours"), { required: true, minLength: 2, placeholder: "10 AM to 8 PM" })}{input("workingDays", t("days"), { required: true, minLength: 2, placeholder: "Tuesday to Sunday" })}
        {input("weeklyLeave", t("weeklyLeave"))}{input("joiningDate", t("joining"), { type: "date" })}
        {input("applyBy", t("applyBy"), { type: "date", required: true, min: plus(0) })}
        <div />
        <Field label={t("description")} wide><textarea required minLength={30} maxLength={4000} value={d.description} onChange={(ev) => set("description", ev.target.value)} /></Field>
        <Field label={t("responsibilities")} wide><textarea maxLength={3000} value={d.responsibilities} onChange={(ev) => set("responsibilities", ev.target.value)} /></Field>
        {(["accommodation", "food", "transport", "immediateJoining", "urgent", "relocationOk"] as const).map((k) => <Check key={k} label={t(k === "immediateJoining" ? "immediate" : k === "relocationOk" ? "relocation" : k)} checked={d[k]} onChange={(v) => set(k, v)} />)}
      </div>
      <p className={s.meta}>{hi ? "फीस माँगना, लिंग/धर्म/जाति की शर्त और भ्रामक विज्ञापन रोके जाते हैं।" : "Adverts that ask for fees, restrict by gender, religion or caste, or mislead are blocked."}</p>
      {error && <p className={`${s.msg} ${s.bad}`} role="alert">{error}</p>}
      <div className={s.row}><button className={s.btn} value="draft" disabled={busy}>{draft ? t("saveDraft") : t("saveChanges")}</button>{draft && <button className={`${s.btn} ${s.primary}`} value="publish" disabled={busy || e.status !== "APPROVED"}>{t("publish")}</button>}</div>
    </form>
  );
}

function Vacancies({ e, go }: { e: TalentEmployerDto; go: Go }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const { data, error, reload } = useTalentLoad<TalentEmployerVacancy[]>(`employers/${e.id}/vacancies`);
  const [msg, setMsg] = useState<string | null>(null);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Skeletons n={2} />;
  if (!data.length) return <Empty>{t("noJobsYet")}</Empty>;
  const act = (id: string, action: string) => { setMsg(null); talentSend(`employers/${e.id}/vacancies/${id}/${action === "DUPLICATE" ? "duplicate" : "action"}`, action === "DUPLICATE" ? undefined : { action }).then(reload).catch((x) => setMsg(talentError(x))); };
  const actions: Record<string, [string, TalentCopyKey][]> = { DRAFT: [["PUBLISH", "publish"]], PENDING_REVIEW: [["CLOSE", "close"]], ACTIVE: [["PAUSE", "pause"], ["CLOSE", "close"]], PAUSED: [["REOPEN", "reopen"], ["CLOSE", "close"]], CLOSED: [["REOPEN", "reopen"]], EXPIRED: [["CLOSE", "close"]], REJECTED: [["PUBLISH", "publish"]] };
  return (
    <>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      <div className={s.grid}>
        {data.map((v) => (
          <article key={v.id} className={s.card}>
            <div className={s.split}><h3>{v.title}</h3><span className={`${s.chip} ${v.status === "ACTIVE" ? s.ok : ""}`}>{word(v.status, hi)}</span></div>
            <span className={s.pay}>{payRange(v, hi)}</span>
            <p className={s.meta}>{v.applications} {t("candidates")} · {v.shortlisted} {t("shortlisted")} · {t("applyBy")} {date(v.applyBy)}</p>
            {v.flags.length > 0 && v.status === "PENDING_REVIEW" && <ul className={s.meta}>{v.flags.map((f) => <li key={f.code}>{f.label}</li>)}</ul>}
            {v.reviewNote && ["REJECTED", "PAUSED"].includes(v.status) && <p className={s.msg}>{v.reviewNote}</p>}
            <div className={s.row}>
              <button type="button" className={s.btn} onClick={() => go("applications", `&vacancy=${v.id}`)}>{t("applications")}</button>
              {v.status !== "CLOSED" && <button type="button" className={s.btn} onClick={() => go("post", `&edit=${v.id}`)}>{t("edit")}</button>}
              {(actions[v.status] ?? []).map(([a, k]) => <button key={a} type="button" className={s.btn} onClick={() => { if (a !== "CLOSE" || window.confirm(`${t("close")}: ${v.title}?`)) act(v.id, a); }}>{t(k)}</button>)}
              <button type="button" className={s.btn} onClick={() => act(v.id, "DUPLICATE")}>{t("duplicate")}</button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

function Find({ e }: { e: TalentEmployerDto }) {
  const { t, lang } = useTalentCopy();
  const [f, setF] = useState<Record<string, string>>({});
  const [q, setQ] = useState("");
  const { data, error, reload } = useTalentLoad<PageDto<TalentPublicProfile>>(`employers/${e.id}/professionals?${q}`);
  const run = (page = "") => setQ(new URLSearchParams(Object.entries({ ...f, page }).filter(([, v]) => v)).toString());
  return (
    <>
      <ProFilters f={f} setF={setF} onSearch={() => run()} hi={lang === "hi"} />
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons /> : !data.items.length ? <Empty>{t("noPros")}</Empty> : <><div className={s.grid}>{data.items.map((p) => <ProCard key={p.id} p={p} open={false}><details><summary className={s.btn}>{t("fullProfile")}</summary><ProfileBody p={p} open={false} compact /></details><InviteButton e={e} professionalId={p.id} /></ProCard>)}</div><Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={(p) => run(String(p))} /></>}
    </>
  );
}

const STAGE_LABEL: Partial<Record<TalentStage, TalentCopyKey>> = { UNDER_REVIEW: "review", SHORTLISTED: "shortlist", REJECTED: "reject" };
function Candidates({ e, stage, vacancyId }: { e: TalentEmployerDto; stage?: TalentStage; vacancyId?: string | null }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const [page, setPage] = useState(1);
  const [msg, setMsg] = useState<string | null>(null);
  const q = new URLSearchParams({ page: String(page), ...(stage ? { stage } : {}), ...(vacancyId ? { vacancyId } : {}) });
  const { data, error, reload } = useTalentLoad<PageDto<TalentCandidateDto>>(`employers/${e.id}/applications?${q}`);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Skeletons n={2} />;
  if (!data.items.length) return <Empty>0 {t("candidates")}</Empty>;
  return (
    <>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      <div className={s.grid}>
        {data.items.map((a) => (
          <ProCard key={a.id} p={a.professional} open={false}>
            <p className={s.meta}>{a.vacancyTitle} · {date(a.createdAt)}</p>
            <div className={s.chips}><span className={`${s.chip} ${s.ok}`}>{word(a.stage, hi)}</span>{a.interviewRequestedAt && <span className={`${s.chip} ${s.hot}`}>{t("interviewRequested")}</span>}</div>
            {a.note && <p className={s.pre}>{a.note}</p>}
            {a.phone && <a className={s.btn} href={`tel:${a.phone}`}>{a.phone}</a>}
            <details><summary className={s.btn}>{t("fullProfile")}</summary><ProfileBody p={a.professional} open={false} compact /></details>
            <div className={s.row}>
              {(TALENT_EMPLOYER_STAGE_NEXT[a.stage] ?? []).map((x) => <button key={x} type="button" className={`${s.btn} ${x === "SHORTLISTED" ? s.primary : ""}`} onClick={() => { setMsg(null); talentSend(`employers/${e.id}/applications/${a.id}/stage`, { stage: x }).then(reload).catch((z) => setMsg(talentError(z))); }}>{t(STAGE_LABEL[x] ?? "review")}</button>)}
            </div>
          </ProCard>
        ))}
      </div>
      <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
    </>
  );
}

/** /talent/employers: what it is, the businesses you already have, and registration for non-partners. */
export function EmployersHome({ signedIn }: { signedIn: boolean }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const router = useRouter();
  const { data } = useTalentLoad<TalentEmployerDto[]>(signedIn ? "employers" : null);
  const [d, setD] = useState({ type: "SALON", displayName: "", legalName: "", contactName: "", contactPhone: "", contactEmail: "", city: "", locality: "", addressLine: "", about: "", registrationNumber: "", authorized: false });
  const [error, setError] = useState<string | null>(null);
  const f = (k: keyof typeof d, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => <Field label={label}><input value={String(d[k])} onChange={(e) => setD({ ...d, [k]: e.target.value })} {...extra} /></Field>;
  return (
    <>
      <div><h1 className={s.h1}>{t("empTitle")}</h1><p className={s.sub}>{t("benefit1")} {t("benefit2")}</p></div>
      {signedIn && <FieldInvites kind="EMPLOYER" />}
      <p className={s.msg}>{hi ? "FastQue पार्टनर सैलून? अपने डैशबोर्ड में “Hire Staff” खोलें; दोबारा रजिस्टर न करें।" : "FastQue partner salon? Open “Hire Staff” in your salon dashboard. You do not need to register again."} <Link href="/dashboard/salons">Dashboard</Link></p>
      {data && data.length > 0 && <div className={s.grid}>{data.map((e) => <Link key={e.id} className={s.card} href={`/talent/employers/${e.id}`}><h3>{e.displayName}</h3><p className={s.meta}>{word(e.type, hi)} · {e.city} · {word(e.status, hi)}</p></Link>)}</div>}
      {!signedIn ? <div><Link className={`${s.btn} ${s.primary}`} href="/login?next=/talent/employers">{t("signIn")}</Link></div> : (
        <form className={s.card} onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          talentSend<TalentEmployerDto>("employers", d).then((x) => router.push(`/talent/employers/${x.id}`)).catch((x) => setError(talentError(x)));
        }}>
          <h2 className={s.h2}>{t("registerEmployer")}</h2>
          <div className={s.form}>
            <Field label="Business type"><select value={d.type} onChange={(e) => setD({ ...d, type: e.target.value })}>{TALENT_EMPLOYER_TYPES.map((x) => <option key={x} value={x}>{word(x, hi)}</option>)}</select></Field>
            {f("displayName", "Business name", { required: true, minLength: 2, maxLength: 120 })}{f("legalName", "Legal name (optional)")}{f("registrationNumber", "Registration / GST number (optional)", { maxLength: 60 })}
            {f("contactName", t("fullName"), { required: true, minLength: 2 })}{f("contactPhone", "Mobile", { required: true, type: "tel" })}{f("contactEmail", t("email"), { type: "email" })}{f("city", t("city"), { required: true, minLength: 2 })}
            {f("locality", t("locality"))}{f("addressLine", "Address", { required: true, minLength: 5 })}
            <Check wide label="I am authorised to hire for this business and the details are true." checked={d.authorized} onChange={(v) => setD({ ...d, authorized: v })} />
          </div>
          {error && <p className={`${s.msg} ${s.bad}`} role="alert">{error}</p>}
          <div><button className={`${s.btn} ${s.primary}`} disabled={!d.authorized}>{t("registerEmployer")}</button></div>
        </form>
      )}
    </>
  );
}
