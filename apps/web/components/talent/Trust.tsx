"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  TALENT_CHECK_LABEL, TALENT_EMPLOYER_CHECKS, TALENT_EMPLOYER_CRITERIA, TALENT_PRO_CHECKS, TALENT_PRO_CRITERIA, TALENT_PROFESSIONS,
  type TalentAnalytics, type TalentCheckDto, type TalentCheckType, type TalentEmployerDto, type TalentEmployerVacancy, type TalentFeeConfig,
  type TalentFieldInvite, type TalentFieldSubmissionDto, type TalentInvoiceDto, type TalentProfileDto, type TalentRatingSummary, type TalentReviewable, type TalentReviewDto,
} from "@barbercue/shared";
import { apiFetchBlob } from "../../lib/api";
import { date, experience as experienceText, rupees, talentError, talentSend, toPaise, useTalentCopy, useTalentLoad, word } from "../../lib/talent";
import { Ask, dateTime } from "./EmployerHiring";
import { Empty, ErrorNote, Field, Pager, Skeletons } from "./TalentUi";
import s from "./talent.module.css";

const LABEL: Record<string, [string, string]> = {
  skills: ["Skills", "कौशल"], punctuality: ["Punctuality", "समय पर आना"], communication: ["Communication", "बातचीत"], conduct: ["Conduct", "व्यवहार"], reliability: ["Reliability", "भरोसा"],
  environment: ["Work environment", "काम का माहौल"], paymentReliability: ["Paid on time", "समय पर भुगतान"], descriptionAccuracy: ["Job as described", "नौकरी वैसी ही थी"], conditions: ["Working conditions", "काम की स्थिति"],
};
const crit = (k: string, hi: boolean) => LABEL[k]?.[hi ? 1 : 0] ?? k;
export const checkLabel = (k: string, hi = false) => TALENT_CHECK_LABEL[k as TalentCheckType]?.[hi ? 1 : 0] ?? k;
const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

export function Badges({ list }: { list: string[] }) {
  const { lang } = useTalentCopy();
  if (!list.length) return null;
  return <div className={s.chips}>{list.map((b) => <span key={b} className={`${s.chip} ${s.ok}`}>✓ {checkLabel(b, lang === "hi")}</span>)}</div>;
}
export function RatingLine({ r }: { r: TalentRatingSummary }) {
  const { t } = useTalentCopy();
  if (!r.count) return null;
  return <p className={s.meta}>{r.average !== null ? `★ ${r.average} · ` : ""}{r.count} {t("reviewsWord")}{r.average === null ? ` · ${t("fewReviews")}` : ""}</p>;
}
export function PublicReviews({ path }: { path: string }) {
  const { t, lang } = useTalentCopy();
  const { data } = useTalentLoad<{ summary: TalentRatingSummary; items: TalentReviewDto[] }>(path);
  if (!data || !data.items.length) return null;
  return (
    <section>
      <h2 className={s.h2}>{t("reviewsWord")}</h2>
      <RatingLine r={data.summary} />
      <div className={s.grid}>{data.items.slice(0, 6).map((r) => <ReviewCard key={r.id} r={r} hi={lang === "hi"} />)}</div>
    </section>
  );
}
function ReviewCard({ r, hi, children }: { r: TalentReviewDto; hi: boolean; children?: React.ReactNode }) {
  const { t } = useTalentCopy();
  return (
    <article className={s.card}>
      <div className={s.split}><b aria-label={`${r.overall} / 5`}>{stars(r.overall)}</b><span className={s.meta}>{r.aboutName} · {date(r.createdAt)}</span></div>
      <div className={s.chips}>{Object.entries(r.ratings).map(([k, v]) => <span key={k} className={s.chip}>{crit(k, hi)} {v}/5</span>)}</div>
      {r.comment && <p className={s.pre}>{r.comment}</p>}
      {r.response && <p className={s.msg}><b>{t("reply")}:</b> {r.response}</p>}
      {r.status !== "PUBLISHED" && <p className={s.meta}>{r.status === "SUBMITTED" ? `${t("blindUntil")} ${r.publishAt ? date(r.publishAt) : ""}` : word(r.status, hi)}</p>}
      {children}
    </article>
  );
}

// ---------- Shared by professionals and employers ----------
interface MyReviews { reviewable: TalentReviewable[]; written: TalentReviewDto[]; received: TalentReviewDto[]; summary: TalentRatingSummary }
function ReviewsPanel({ base, author }: { base: string; author: "EMPLOYER" | "PROFESSIONAL" }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const { data, error, reload } = useTalentLoad<MyReviews>(`${base}/reviews`);
  const [msg, setMsg] = useState<string | null>(null);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Skeletons n={1} />;
  const todo = data.reviewable.filter((x) => !x.reviewed);
  const act = (p: Promise<unknown>) => p.then(reload).catch((e) => setMsg(talentError(e)));
  return (
    <section>
      <h2 className={s.h2}>{t("reviewsWord")}</h2>
      <RatingLine r={data.summary} />
      <p className={s.meta}>{t("blindNote")}</p>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      {todo.map((x) => <WriteReview key={x.engagementId} x={x} author={author} save={(b) => act(talentSend(`${base}/reviews`, b))} />)}
      {data.received.length > 0 && <><h3>{t("aboutYou")}</h3><div className={s.grid}>{data.received.map((r) => (
        <ReviewCard key={r.id} r={r} hi={hi}>
          {!r.response && <ReplyForm save={(response) => act(talentSend(`${base}/reviews/${r.id}/response`, { response }))} />}
          <div className={s.row}><Ask label={t("appeal")} go={(reason) => act(talentSend("me/appeals", { subjectType: "REVIEW", subjectId: r.id, reason }))} /><Ask label={t("report")} go={(details) => act(talentSend("reports", { targetType: "REVIEW", targetId: r.id, reason: "HARASSMENT", details }))} /></div>
        </ReviewCard>
      ))}</div></>}
      {data.written.length > 0 && <><h3>{t("youWrote")}</h3><div className={s.grid}>{data.written.map((r) => <ReviewCard key={r.id} r={r} hi={hi}>{r.status === "HIDDEN" && <Ask label={t("appeal")} go={(reason) => act(talentSend("me/appeals", { subjectType: "REVIEW", subjectId: r.id, reason }))} />}</ReviewCard>)}</div></>}
      {!todo.length && !data.received.length && !data.written.length && <Empty>{t("noReviewsYet")}</Empty>}
    </section>
  );
}
function WriteReview({ x, author, save }: { x: TalentReviewable; author: "EMPLOYER" | "PROFESSIONAL"; save: (b: object) => unknown }) {
  const { t, lang } = useTalentCopy();
  const keys = author === "EMPLOYER" ? TALENT_EMPLOYER_CRITERIA : TALENT_PRO_CRITERIA;
  const [r, setR] = useState<Record<string, number>>({});
  const [comment, setComment] = useState("");
  return (
    <form className={s.card} onSubmit={(e) => { e.preventDefault(); void save({ engagement: x.engagement, engagementId: x.engagementId, ratings: r, comment: comment || null }); }}>
      <b>{x.title} · {x.otherName}</b>
      <p className={s.meta}>{date(x.endedAt)}</p>
      {keys.map((k) => (
        <fieldset key={k} className={s.row} style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className={s.meta} style={{ minWidth: 160 }}>{crit(k, lang === "hi")}</legend>
          {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" className={`${s.chip} ${r[k] === n ? s.ok : ""}`} aria-pressed={r[k] === n} aria-label={`${crit(k, lang === "hi")} ${n}`} onClick={() => setR({ ...r, [k]: n })}>{n}★</button>)}
        </fieldset>
      ))}
      <Field label={t("comment")}><textarea maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
      <div><button className={`${s.btn} ${s.primary}`} disabled={keys.some((k) => !r[k])}>{t("submitReview")}</button></div>
    </form>
  );
}
function ReplyForm({ save }: { save: (v: string) => unknown }) {
  const { t } = useTalentCopy();
  const [v, setV] = useState("");
  return <form className={s.row} onSubmit={(e) => { e.preventDefault(); void save(v); }}><Field label={t("reply")}><input required minLength={2} maxLength={600} value={v} onChange={(e) => setV(e.target.value)} /></Field><button className={s.btn}>{t("reply")}</button></form>;
}

function ChecksPanel({ base, types, files, skills }: { base: string; types: readonly string[]; files?: TalentProfileDto["files"]; skills?: string[] }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const { data, error, reload } = useTalentLoad<TalentCheckDto[]>(`${base}/checks`);
  const [f, setF] = useState({ type: types[0], skill: skills?.[0] ?? "", fileId: "", note: "" });
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <section>
      <h2 className={s.h2}>{t("verification")}</h2>
      <p className={s.meta}>{t("checkNote")}</p>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons n={1} /> : (
        <div className={s.grid}>{data.map((c) => (
          <article key={c.id} className={s.card}>
            <div className={s.split}><b>{checkLabel(c.type, hi)}{c.skill ? `: ${c.skill}` : ""}</b><span className={`${s.chip} ${c.active ? s.ok : ""}`}>{c.active ? t("verifiedSkill") : word(c.status === "VERIFIED" ? "EXPIRED" : c.status, hi)}</span></div>
            {c.reason && <p className={s.meta}>{c.reason}</p>}
            {c.expiresAt && <p className={s.meta}>{t("validUntil")} {date(c.expiresAt)}</p>}
            {["REJECTED", "REVOKED"].includes(c.status) && <Ask label={t("appeal")} go={(reason) => talentSend("me/appeals", { subjectType: "VERIFICATION", subjectId: c.id, reason }).then(reload).catch((e) => setMsg(talentError(e)))} />}
          </article>
        ))}</div>
      )}
      <form className={s.card} onSubmit={(e) => { e.preventDefault(); setMsg(null); talentSend(`${base}/checks`, { type: f.type, skill: f.type === "SKILL" ? f.skill : null, fileId: f.fileId || null, note: f.note }).then(reload).catch((x) => setMsg(talentError(x))); }}>
        <div className={s.form}>
          <Field label={t("askCheck")}><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{types.map((x) => <option key={x} value={x}>{checkLabel(x, hi)}</option>)}</select></Field>
          {f.type === "SKILL" && skills && <Field label={t("skills")}><select value={f.skill} onChange={(e) => setF({ ...f, skill: e.target.value })}>{skills.map((k) => <option key={k} value={k}>{k}</option>)}</select></Field>}
          {files && <Field label={t("evidence")} hint={t("evidenceNote")}><select value={f.fileId} onChange={(e) => setF({ ...f, fileId: e.target.value })}><option value="">—</option>{files.map((x) => <option key={x.id} value={x.id}>{word(x.kind, hi)}{x.caption ? `: ${x.caption}` : ""}</option>)}</select></Field>}
          <Field label={t("note")} wide><textarea required minLength={5} maxLength={800} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>
        {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
        <div><button className={`${s.btn} ${s.primary}`}>{t("askCheck")}</button></div>
      </form>
    </section>
  );
}

/** Professional: verification, reviews and appeals. */
export function MyTrust({ p }: { p: TalentProfileDto }) {
  const { t, lang } = useTalentCopy();
  const { data: appeals } = useTalentLoad<{ id: string; subjectType: string; status: string; decisionNote: string | null; createdAt: string }[]>("me/appeals");
  return (
    <>
      <ChecksPanel base="me" types={TALENT_PRO_CHECKS} files={p.files} skills={p.skills.map((k) => k.name.toLowerCase())} />
      <ReviewsPanel base="me" author="PROFESSIONAL" />
      {p.status === "SUSPENDED" && <section className={s.card}><h2 className={s.h2}>{t("restricted")}</h2><Ask label={t("appeal")} go={(reason) => talentSend("me/appeals", { subjectType: "RESTRICTION", subjectId: p.id, reason })} /></section>}
      {!!appeals?.length && <section><h2 className={s.h2}>{t("appeals")}</h2>{appeals.map((a) => <p key={a.id} className={s.msg}>{word(a.subjectType, lang === "hi")} · {word(a.status, lang === "hi")} · {date(a.createdAt)}{a.decisionNote ? ` · ${a.decisionNote}` : ""}</p>)}</section>}
    </>
  );
}

/** Shown above registration: details a FastQue executive entered, waiting for this person's own yes or no. */
const FIELD_LABEL: Record<string, [string, string]> = {
  fullName: ["Name", "नाम"], displayName: ["Business", "व्यवसाय"], contactName: ["Contact person", "संपर्क व्यक्ति"], city: ["City", "शहर"], category: ["Profession", "पेशा"],
  experienceMonths: ["Experience", "अनुभव"], skills: ["Skills", "कौशल"], addressLine: ["Address", "पता"], type: ["Type", "प्रकार"], need: ["Staff needed", "ज़रूरी स्टाफ"], note: ["Note", "नोट"],
};
export function FieldInvites({ kind, onPrefill }: { kind: "PROFESSIONAL" | "EMPLOYER"; onPrefill?: (p: Record<string, unknown>) => void }) {
  const { t, lang, prof } = useTalentCopy();
  const hi = lang === "hi";
  const router = useRouter();
  const { data, reload } = useTalentLoad<TalentFieldInvite[]>("me/field-invites");
  const [consent, setConsent] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const list = (data ?? []).filter((x) => x.kind === kind);
  if (!list.length) return null;
  return (
    <>{list.map((i) => (
      <section key={i.id} className={s.card} aria-live="polite">
        <h2 className={s.h2}>{t("fieldInvite")}</h2>
        <p className={s.meta}>{i.executiveName} · {date(i.createdAt)}</p>
        <dl className={s.dl}>{Object.entries(i.payload).filter(([k, v]) => FIELD_LABEL[k] && v !== null && v !== "" && !(Array.isArray(v) && !v.length)).map(([k, v]) => <div key={k}><dt>{FIELD_LABEL[k][hi ? 1 : 0]}</dt><dd>{k === "category" ? prof(String(v)) : k === "experienceMonths" ? experienceText(Number(v), hi) : k === "type" ? word(String(v), hi) : Array.isArray(v) ? v.join(", ") : String(v)}</dd></div>)}</dl>
        <label className={s.check}><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> <span>{kind === "EMPLOYER" ? t("fieldConsentBiz") : t("fieldConsent")}</span></label>
        {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
        <div className={s.row}>
          <button type="button" className={`${s.btn} ${s.primary}`} disabled={!consent} onClick={() => talentSend<{ kind: string; employerId?: string; prefill?: Record<string, unknown> }>(`me/field-invites/${i.id}/confirm`, { consent: true }).then((r) => { if (r.employerId) router.push(`/talent/employers/${r.employerId}`); else if (r.prefill) { onPrefill?.(r.prefill); reload(); } }).catch((e) => setMsg(talentError(e)))}>{t("useDetails")}</button>
          <button type="button" className={s.btn} onClick={() => talentSend(`me/field-invites/${i.id}/decline`).then(reload).catch((e) => setMsg(talentError(e)))}>{t("notMe")}</button>
        </div>
      </section>
    ))}</>
  );
}

// ---------- Employer ----------
export function EmployerTrust({ e }: { e: TalentEmployerDto }) {
  return <><ChecksPanel base={`employers/${e.id}`} types={TALENT_EMPLOYER_CHECKS} /><ReviewsPanel base={`employers/${e.id}`} author="EMPLOYER" /></>;
}
export function EmployerPlans({ e }: { e: TalentEmployerDto }) {
  const { t, lang } = useTalentCopy();
  const hi = lang === "hi";
  const { data, error, reload } = useTalentLoad<{ invoices: TalentInvoiceDto[]; fees: { active: boolean; config: TalentFeeConfig | null } }>(`employers/${e.id}/invoices`);
  const { data: jobs } = useTalentLoad<TalentEmployerVacancy[]>(`employers/${e.id}/vacancies`);
  const [v, setV] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Skeletons n={1} />;
  const c = data.fees.config;
  const act = (p: Promise<unknown>) => p.then(() => { setMsg({ ok: true, text: t("invoiceSent") }); reload(); }).catch((x) => setMsg({ ok: false, text: talentError(x) }));
  return (
    <>
      {!data.fees.active || !c ? <p className={s.msg}>{t("freeForNow")}</p> : (
        <section className={s.card}>
          <h2 className={s.h2}>{t("plans")}</h2>
          <dl className={s.dl}>
            <div><dt>{t("freePosts")}</dt><dd>{c.freePostsPerMonth} / {hi ? "महीना" : "month"}</dd></div>
            <div><dt>{t("planWord")}</dt><dd>{rupees(c.subscriptionPaise)} / {hi ? "महीना" : "month"} · +{c.subscriptionPosts}</dd></div>
            <div><dt>{t("featuredWord")}</dt><dd>{rupees(c.featuredPaise)} · {c.featuredDays} {t("days")}</dd></div>
            <div><dt>{t("placementFee")}</dt><dd>{rupees(c.placementPaise)}</dd></div>
            <div><dt>{t("assistedFee")}</dt><dd>{rupees(c.assistedPaise)}</dd></div>
            <div><dt>{t("shiftFee")}</dt><dd>{c.shiftFeeMode === "FIXED" ? rupees(c.shiftFeePaise) : `${c.shiftFeeBps / 100}%`}</dd></div>
          </dl>
          {c.gstNote && <p className={s.meta}>{c.gstNote}</p>}
          <p className={s.meta}>{t("offlineFees")}</p>
          <div className={s.row}>
            <button type="button" className={s.btn} onClick={() => act(talentSend(`employers/${e.id}/subscription`))}>{t("askPlan")}</button>
            <select aria-label={t("myVacancies")} value={v} onChange={(x) => setV(x.target.value)} style={{ maxWidth: 220 }}><option value="">{t("myVacancies")}…</option>{jobs?.filter((j) => j.status === "ACTIVE").map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</select>
            <button type="button" className={s.btn} disabled={!v} onClick={() => act(talentSend(`employers/${e.id}/featured`, { vacancyId: v }))}>{t("askFeatured")}</button>
          </div>
        </section>
      )}
      {msg && <p className={`${s.msg} ${msg.ok ? s.good : s.bad}`} role="status">{msg.text}</p>}
      {data.invoices.length ? <div className={s.grid}>{data.invoices.map((i) => <InvoiceCard key={i.id} i={i} />)}</div> : <Empty>{t("noInvoices")}</Empty>}
    </>
  );
}
function InvoiceCard({ i, children }: { i: TalentInvoiceDto; children?: React.ReactNode }) {
  const { t, lang } = useTalentCopy();
  return (
    <article className={s.card}>
      <div className={s.split}><b>{i.number}</b><span className={`${s.chip} ${i.status === "PAID" || i.status === "WAIVED" ? s.ok : ""}`}>{word(`INV_${i.status}`, lang === "hi")}</span></div>
      <p className={s.meta}>{i.employerName} · {word(i.source, lang === "hi")}{i.dueAt ? ` · ${t("dueOn")} ${date(i.dueAt)}` : ""}</p>
      {i.lines.map((l, n) => <div key={n} className={s.split}><span>{l.description}</span><span>{rupees(l.amountPaise)}</span></div>)}
      {i.discountPaise > 0 && <div className={s.split}><span>{t("discount")}</span><span>−{rupees(i.discountPaise)}</span></div>}
      <div className={s.split}><b>{t("total")}</b><b>{rupees(i.totalPaise)}</b></div>
      <p className={s.meta}>{t("received")} {rupees(i.paidPaise)} · {t("balance")} {rupees(i.balancePaise)}{i.reason ? ` · ${i.reason}` : ""}</p>
      {i.payments.map((p) => <p key={p.id} className={s.meta}>{date(p.receivedOn)} · {rupees(p.amountPaise)} · {word(p.method, lang === "hi")}{p.reference ? ` · ${p.reference}` : ""}</p>)}
      {children}
    </article>
  );
}
const KPI: [string, string][] = [["vacancies", "Jobs posted"], ["applications", "Applications"], ["interviews", "Interviews"], ["offers", "Offers"], ["offersAccepted", "Offers accepted"], ["placements", "Confirmed hires"], ["shifts", "Shifts posted"], ["shiftsBooked", "Shifts booked"], ["shiftsCompleted", "Shifts completed"], ["shiftNoShows", "No-shows"]];
export function AnalyticsView({ path, admin }: { path: string; admin?: boolean }) {
  const { t, lang } = useTalentCopy();
  const [r, setR] = useState({ from: "", to: "" });
  const q = new URLSearchParams(Object.entries(r).filter(([, v]) => v)).toString();
  const { data, error, reload } = useTalentLoad<TalentAnalytics>(`${path}${q ? `?${q}` : ""}`);
  return (
    <>
      <div className={s.form}><Field label={t("from")}><input type="date" value={r.from} onChange={(e) => setR({ ...r, from: e.target.value })} /></Field><Field label={t("to")}><input type="date" value={r.to} onChange={(e) => setR({ ...r, to: e.target.value })} /></Field></div>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons n={2} /> : (
        <>
          <p className={s.meta}>{date(data.range.from)} – {date(data.range.to)}</p>
          <div className={s.kpis}>
            {(admin ? [["professionals", "New professionals"], ["employers", "Employers approved"], ...KPI] : KPI).map(([k, l]) => <div key={k} className={`${s.card} ${s.kpi}`}><b>{data.counts[k] ?? 0}</b><span className={s.meta}>{l}</span></div>)}
            {data.counts.tempSpendPaise !== undefined && <div className={`${s.card} ${s.kpi}`}><b>{rupees(data.counts.tempSpendPaise)}</b><span className={s.meta}>Shift pay confirmed received</span></div>}
            {admin && <div className={`${s.card} ${s.kpi}`}><b>{rupees(data.feesCollectedPaise)}</b><span className={s.meta}>FastQue fees collected</span></div>}
          </div>
          <div className={s.kpis}>
            {Object.entries(data.rates).map(([k, v]) => <div key={k} className={`${s.card} ${s.kpi}`}><b>{v === null ? "—" : `${v}%`}</b><span className={s.meta}>{k.replace(/([A-Z])/g, " $1").toLowerCase()}</span></div>)}
            <div className={`${s.card} ${s.kpi}`}><b>{data.medianDaysToHire ?? "—"}</b><span className={s.meta}>median days to hire</span></div>
          </div>
          {admin && <section><h2 className={s.h2}>Advertised pay (median of the minimum)</h2>{data.wages.length ? <div className={s.tableWrap}><table className={s.table}><thead><tr><th>Profession</th><th>City</th><th>Per</th><th>Median</th><th>Jobs</th></tr></thead><tbody>{data.wages.map((w) => <tr key={w.profession + w.city + w.payPeriod}><td>{TALENT_PROFESSIONS.find((p) => p[0] === w.profession)?.[lang === "hi" ? 2 : 1] ?? w.profession}</td><td>{w.city}</td><td>{w.payPeriod.toLowerCase()}</td><td>{rupees(w.medianPaise)}</td><td>{w.samples}</td></tr>)}</tbody></table></div> : <p className={s.meta}>Not enough jobs yet: a figure appears only from {data.minSample} jobs of one profession in one city. Wages are never mixed with FastQue fees.</p>}</section>}
        </>
      )}
    </>
  );
}

// ---------- Admin desks ----------
function useAdminList<T>(path: string, init = "") {
  const [status, setStatus] = useState(init);
  const [page, setPage] = useState(1);
  const r = useTalentLoad<{ total: number; pageSize: number; items: T[] }>(`${path}?page=${page}${status ? `&status=${status}` : ""}`);
  return { ...r, status, setStatus: (v: string) => { setStatus(v); setPage(1); }, page, setPage };
}
export function AdminChecks() {
  const l = useAdminList<TalentCheckDto>("admin/trust/checks", "REQUESTED");
  const [msg, setMsg] = useState<string | null>(null);
  const decide = (id: string, status: string, reason: string) => talentSend(`admin/trust/checks/${id}/decide`, { status, reason }).then(l.reload).catch((e) => setMsg(talentError(e)));
  const open = (id: string) => apiFetchBlob(`talent/admin/trust/checks/${id}/evidence`).then(({ blob }) => window.open(URL.createObjectURL(blob), "_blank", "noopener")).catch((e) => setMsg(talentError(e)));
  return (
    <>
      <div className={s.form}><Field label="Status"><select value={l.status} onChange={(e) => l.setStatus(e.target.value)}>{["REQUESTED", "VERIFIED", "REJECTED", "REVOKED"].map((x) => <option key={x}>{x}</option>)}</select></Field></div>
      <p className={s.meta}>Verifier: PLATFORM_ADMIN, or a verification officer / recruitment admin. Nobody decides a check about themself or their own business.</p>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      {l.error ? <ErrorNote error={l.error} retry={l.reload} /> : !l.data ? <Skeletons /> : !l.data.items.length ? <Empty>Nothing here.</Empty> : <div className={s.grid}>{l.data.items.map((c) => (
        <article key={c.id} className={s.card}><b>{checkLabel(c.type)}{c.skill ? `: ${c.skill}` : ""}</b><p className={s.meta}>{c.subject.toLowerCase()} · {c.subjectName} · {dateTime(c.createdAt)}</p>{c.note && <p className={s.pre}>{c.note}</p>}{c.reason && <p className={s.msg}>{c.reason}</p>}
          <div className={s.row}>{c.hasFile && <button type="button" className={s.btn} onClick={() => void open(c.id)}>Open evidence</button>}
            {c.status === "REQUESTED" && <><Ask label="Verify" go={(r) => decide(c.id, "VERIFIED", r)} /><Ask label="Reject" go={(r) => decide(c.id, "REJECTED", r)} /></>}
            {c.status === "VERIFIED" && <Ask label="Revoke" go={(r) => decide(c.id, "REVOKED", r)} />}</div></article>
      ))}</div>}
      {l.data && <Pager page={l.page} total={l.data.total} pageSize={l.data.pageSize} onPage={l.setPage} />}
    </>
  );
}
export function AdminReviews() {
  const l = useAdminList<TalentReviewDto & { flagged: boolean; moderationNote: string | null }>("admin/trust/reviews", "");
  const [msg, setMsg] = useState<string | null>(null);
  const mod = (id: string, status: string, reason: string) => talentSend(`admin/trust/reviews/${id}/moderate`, { status, reason }).then(l.reload).catch((e) => setMsg(talentError(e)));
  return (
    <>
      <div className={s.form}><Field label="Show"><select value={l.status} onChange={(e) => l.setStatus(e.target.value)}><option value="">Reported</option><option value="HIDDEN">Hidden</option><option value="ALL">All</option></select></Field></div>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      {l.error ? <ErrorNote error={l.error} retry={l.reload} /> : !l.data ? <Skeletons /> : !l.data.items.length ? <Empty>Nothing here.</Empty> : <div className={s.grid}>{l.data.items.map((r) => (
        <ReviewCard key={r.id} r={r} hi={false}><p className={s.meta}>by {r.authorParty.toLowerCase()} · {r.status}{r.flagged ? " · reported" : ""}{r.moderationNote ? ` · ${r.moderationNote}` : ""}</p>
          <div className={s.row}>{r.status === "PUBLISHED" && <Ask label="Hide" go={(x) => mod(r.id, "HIDDEN", x)} />}{r.status === "HIDDEN" && <Ask label="Show again" go={(x) => mod(r.id, "PUBLISHED", x)} />}{r.flagged && <Ask label="Keep visible" go={(x) => mod(r.id, "PUBLISHED", x)} />}</div></ReviewCard>
      ))}</div>}
      {l.data && <Pager page={l.page} total={l.data.total} pageSize={l.data.pageSize} onPage={l.setPage} />}
    </>
  );
}
export function AdminAppeals() {
  const l = useAdminList<{ id: string; subjectType: string; subjectId: string; reason: string; status: string; decisionNote: string | null; createdAt: string }>("admin/trust/appeals", "OPEN");
  const [msg, setMsg] = useState<string | null>(null);
  const decide = (id: string, upheld: boolean, note: string) => talentSend(`admin/trust/appeals/${id}/decide`, { upheld, note }).then(l.reload).catch((e) => setMsg(talentError(e)));
  return (
    <>
      <div className={s.form}><Field label="Status"><select value={l.status} onChange={(e) => l.setStatus(e.target.value)}>{["OPEN", "UPHELD", "REJECTED"].map((x) => <option key={x}>{x}</option>)}</select></Field></div>
      <p className={s.meta}>Reviews: support. Verifications: verification officer. Restrictions: platform admin only. Upholding an appeal undoes the decision.</p>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      {l.error ? <ErrorNote error={l.error} retry={l.reload} /> : !l.data ? <Skeletons /> : !l.data.items.length ? <Empty>Nothing here.</Empty> : <div className={s.grid}>{l.data.items.map((a) => (
        <article key={a.id} className={s.card}><b>{a.subjectType.toLowerCase()}</b><p className={s.meta}>{a.subjectId} · {dateTime(a.createdAt)}</p><p className={s.pre}>{a.reason}</p>{a.decisionNote && <p className={s.msg}>{a.decisionNote}</p>}
          {a.status === "OPEN" && <div className={s.row}><Ask label="Uphold" go={(n) => decide(a.id, true, n)} /><Ask label="Reject" go={(n) => decide(a.id, false, n)} /></div>}</article>
      ))}</div>}
      {l.data && <Pager page={l.page} total={l.data.total} pageSize={l.data.pageSize} onPage={l.setPage} />}
    </>
  );
}
export function AdminFees({ isAdmin }: { isAdmin: boolean }) {
  const { data: cfg, reload: reloadCfg } = useTalentLoad<TalentFeeConfig>("admin/trust/fees");
  const l = useAdminList<TalentInvoiceDto>("admin/trust/invoices", "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (p: Promise<unknown>, ok = "Saved.") => p.then(() => { setMsg({ ok: true, text: ok }); l.reload(); reloadCfg(); }).catch((e) => setMsg({ ok: false, text: talentError(e) }));
  return (
    <>
      {cfg && <FeeForm key={JSON.stringify(cfg)} cfg={cfg} canEdit={isAdmin} save={(v) => run(talentSend("admin/trust/fees", v, "PUT"))} />}
      <div className={s.row}><button type="button" className={s.btn} onClick={() => run(talentSend<{ created: number }>("admin/trust/invoices/accrue").then((r) => setMsg({ ok: true, text: `${r.created} draft invoices created.` })))}>Create drafts for hires and shifts</button></div>
      {msg && <p className={`${s.msg} ${msg.ok ? s.good : s.bad}`} role="status">{msg.text}</p>}
      <div className={s.form}><Field label="Status"><select value={l.status} onChange={(e) => l.setStatus(e.target.value)}><option value="">All</option>{["DRAFT", "ISSUED", "PARTIALLY_PAID", "PAID", "WAIVED", "VOID"].map((x) => <option key={x}>{x}</option>)}</select></Field></div>
      {l.error ? <ErrorNote error={l.error} retry={l.reload} /> : !l.data ? <Skeletons /> : !l.data.items.length ? <Empty>No invoices.</Empty> : <div className={s.grid}>{l.data.items.map((i) => (
        <InvoiceCard key={i.id} i={i}>
          <div className={s.row}>
            {i.status === "DRAFT" && <button type="button" className={`${s.btn} ${s.primary}`} onClick={() => run(talentSend(`admin/trust/invoices/${i.id}/issue`, { dueInDays: 15 }))}>Issue</button>}
            {["DRAFT", "ISSUED"].includes(i.status) && !i.payments.length && <><Ask label="Waive" go={(reason) => run(talentSend(`admin/trust/invoices/${i.id}/adjust`, { discountPaise: i.discountPaise, waive: true, reason }))} /><Ask label="Void" go={(reason) => run(talentSend(`admin/trust/invoices/${i.id}/void`, { reason }))} /></>}
            {["ISSUED", "PARTIALLY_PAID"].includes(i.status) && <PayForm max={i.balancePaise} save={(b) => run(talentSend(`admin/trust/invoices/${i.id}/payments`, b))} />}
          </div>
        </InvoiceCard>
      ))}</div>}
      {l.data && <Pager page={l.page} total={l.data.total} pageSize={l.data.pageSize} onPage={l.setPage} />}
    </>
  );
}
function FeeForm({ cfg, canEdit, save }: { cfg: TalentFeeConfig; canEdit: boolean; save: (v: TalentFeeConfig) => unknown }) {
  const [f, setF] = useState(cfg);
  const money = (k: keyof TalentFeeConfig, label: string) => <Field label={`${label} (₹)`}><input type="number" min={0} disabled={!canEdit} value={Number(f[k]) / 100} onChange={(e) => setF({ ...f, [k]: toPaise(e.target.value) ?? 0 })} /></Field>;
  const num = (k: keyof TalentFeeConfig, label: string) => <Field label={label}><input type="number" min={0} disabled={!canEdit} value={Number(f[k])} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} /></Field>;
  return (
    <form className={s.card} onSubmit={(e) => { e.preventDefault(); void save(f); }}>
      <h2 className={s.h2}>Plans and fees</h2>
      <p className={s.meta}>Example amounts, all editable. Nothing is charged unless this is switched on here AND TALENT_RECRUITMENT_MONETIZATION_ENABLED is true. Payments are recorded offline; there is no gateway.</p>
      <label className={s.check}><input type="checkbox" disabled={!canEdit} checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> <span>Fees switched on</span></label>
      <div className={s.form}>
        {num("freePostsPerMonth", "Free job posts a month")}{num("postValidityDays", "Job post valid for (days)")}{money("featuredPaise", "Featured job")}{num("featuredDays", "Featured for (days)")}
        {money("placementPaise", "Placement fee")}{money("assistedPaise", "Assisted hire fee")}{money("subscriptionPaise", "Monthly plan")}{num("subscriptionPosts", "Extra posts with a plan")}
        <Field label="Shift fee type"><select disabled={!canEdit} value={f.shiftFeeMode} onChange={(e) => setF({ ...f, shiftFeeMode: e.target.value as "FIXED" | "PERCENT" })}><option value="FIXED">Fixed per completed shift</option><option value="PERCENT">Percent of shift pay</option></select></Field>
        {f.shiftFeeMode === "FIXED" ? money("shiftFeePaise", "Shift fee") : num("shiftFeeBps", "Shift fee (basis points, 500 = 5%)")}
        <Field label="Tax note shown on plans" wide><input disabled={!canEdit} maxLength={300} value={f.gstNote ?? ""} onChange={(e) => setF({ ...f, gstNote: e.target.value || null })} /></Field>
      </div>
      {canEdit && <div><button className={`${s.btn} ${s.primary}`}>Save</button></div>}
    </form>
  );
}
function PayForm({ max, save }: { max: number; save: (b: object) => unknown }) {
  const [f, setF] = useState({ a: String(max / 100), m: "BANK_TRANSFER", r: "", d: new Date().toISOString().slice(0, 10) });
  return (
    <form className={s.form} onSubmit={(e) => { e.preventDefault(); void save({ amountPaise: toPaise(f.a), method: f.m, reference: f.r || null, receivedOn: f.d }); }}>
      <Field label="Received (₹)"><input type="number" min={1} max={max / 100} step="0.01" value={f.a} onChange={(e) => setF({ ...f, a: e.target.value })} /></Field>
      <Field label="How"><select value={f.m} onChange={(e) => setF({ ...f, m: e.target.value })}>{["BANK_TRANSFER", "UPI_DIRECT", "CASH", "CHEQUE", "OTHER"].map((x) => <option key={x}>{x}</option>)}</select></Field>
      <Field label="Reference"><input maxLength={80} value={f.r} onChange={(e) => setF({ ...f, r: e.target.value })} /></Field>
      <Field label="Date"><input type="date" value={f.d} onChange={(e) => setF({ ...f, d: e.target.value })} /></Field>
      <div><button className={s.btn}>Record payment</button></div>
    </form>
  );
}
interface Perf { employeeProfileId: string; name: string; territory: string | null; submitted: number; confirmed: number; duplicates: number; declined: number; verified: number; placed: number }
export function AdminField() {
  const { data, error, reload } = useTalentLoad<Perf[]>("admin/trust/field");
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Skeletons />;
  if (!data.length) return <Empty>No field registrations in the last 30 days.</Empty>;
  return (
    <>
      <p className={s.meta}>Ranked by verified results (hires and checked profiles), then by people who confirmed. Raw registrations count least.</p>
      <div className={s.tableWrap}><table className={s.table}><thead><tr><th>Executive</th><th>Territory</th><th>Placed</th><th>Verified</th><th>Confirmed</th><th>Submitted</th><th>Duplicates</th><th>Declined</th></tr></thead>
        <tbody>{data.map((p) => <tr key={p.employeeProfileId}><td>{p.name}</td><td>{p.territory ?? "—"}</td><td>{p.placed}</td><td>{p.verified}</td><td>{p.confirmed}</td><td>{p.submitted}</td><td>{p.duplicates}</td><td>{p.declined}</td></tr>)}</tbody></table></div>
    </>
  );
}
const EXPORTS = ["professionals", "employers", "vacancies", "applications", "placements", "shifts", "invoices"];
export function AdminData({ canExport }: { canExport: boolean }) {
  const [r, setR] = useState({ from: "", to: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [audit, setAudit] = useState({ entityType: "", entityId: "" });
  const [page, setPage] = useState(1);
  const aq = new URLSearchParams(Object.entries({ ...audit, page: String(page) }).filter(([, v]) => v)).toString();
  const { data } = useTalentLoad<{ total: number; pageSize: number; items: { id: string; entityType: string; entityId: string; action: string; fromStatus: string | null; toStatus: string | null; note: string | null; createdAt: string }[] }>(`admin/trust/audit?${aq}`);
  const download = (e: string) => {
    const q = new URLSearchParams(Object.entries(r).filter(([, v]) => v)).toString();
    apiFetchBlob(`talent/admin/trust/export/${e}${q ? `?${q}` : ""}`).then(({ blob }) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `fastque-talent-${e}.csv`; a.click(); URL.revokeObjectURL(a.href); }).catch((x) => setMsg(talentError(x)));
  };
  return (
    <>
      {canExport && (
        <section className={s.card}>
          <h2 className={s.h2}>Exports (CSV, opens in Excel)</h2>
          <p className={s.meta}>Professionals are exported without phone, email or date of birth. Every export is recorded in the audit trail.</p>
          <div className={s.form}><Field label="From"><input type="date" value={r.from} onChange={(e) => setR({ ...r, from: e.target.value })} /></Field><Field label="To"><input type="date" value={r.to} onChange={(e) => setR({ ...r, to: e.target.value })} /></Field></div>
          <div className={s.row}>{EXPORTS.map((e) => <button key={e} type="button" className={s.btn} onClick={() => download(e)}>{e}</button>)}</div>
          {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
        </section>
      )}
      <section className={s.card}>
        <h2 className={s.h2}>Audit trail</h2>
        <div className={s.form}><Field label="Type"><select value={audit.entityType} onChange={(e) => { setAudit({ ...audit, entityType: e.target.value }); setPage(1); }}><option value="">All</option>{["PROFESSIONAL", "EMPLOYER", "VACANCY", "APPLICATION", "REQUEST", "SHIFT", "BOOKING", "CHECK", "REVIEW", "APPEAL", "FIELD", "INVOICE", "CONFIG", "STAFF"].map((x) => <option key={x}>{x}</option>)}</select></Field><Field label="Record id"><input value={audit.entityId} maxLength={80} onChange={(e) => { setAudit({ ...audit, entityId: e.target.value.trim() }); setPage(1); }} /></Field></div>
        {!data ? <Skeletons n={1} /> : <div className={s.tableWrap}><table className={s.table}><thead><tr><th>When</th><th>Type</th><th>Action</th><th>Change</th><th>Note</th></tr></thead><tbody>{data.items.map((a) => <tr key={a.id}><td>{dateTime(a.createdAt)}</td><td>{a.entityType}</td><td>{a.action}</td><td>{[a.fromStatus, a.toStatus].filter(Boolean).join(" → ")}</td><td>{a.note}</td></tr>)}</tbody></table></div>}
        {data && <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />}
      </section>
    </>
  );
}

/** Field executive page: register people and businesses; they confirm on their own phones. */
export function FieldDesk() {
  const { data, error, reload } = useTalentLoad<TalentFieldSubmissionDto[]>("field/submissions");
  const [kind, setKind] = useState<"PROFESSIONAL" | "EMPLOYER">("PROFESSIONAL");
  const [f, setF] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const inp = (k: string, label: string, x: React.InputHTMLAttributes<HTMLInputElement> = {}) => <Field label={label}><input value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...x} /></Field>;
  const body = () => kind === "PROFESSIONAL"
    ? { kind, phone: f.phone, fullName: f.name, city: f.city, category: f.category || "barber", experienceMonths: Math.round(Number(f.years || 0) * 12), skills: (f.skills ?? "").split(",").map((x) => x.trim()).filter(Boolean), note: f.note || null }
    : { kind, phone: f.phone, displayName: f.name, contactName: f.contact, city: f.city, addressLine: f.address, type: f.type || "SALON", need: f.need || null, note: f.note || null };
  return (
    <div className={s.light}>
      <p className={styles_note}>People and salon owners receive a notice and confirm on their own phone, after signing in with the same mobile number. Nothing is published until they do. Your results count when profiles are verified and people are hired.</p>
      <form className={s.card} onSubmit={(e) => { e.preventDefault(); setMsg(null); talentSend<TalentFieldSubmissionDto>("field/submissions", body()).then((r) => { setMsg({ ok: r.status !== "DUPLICATE", text: r.status === "DUPLICATE" ? `Not sent: ${r.duplicateReason}` : "Sent for their confirmation." }); setF({}); reload(); }).catch((x) => setMsg({ ok: false, text: talentError(x) })); }}>
        <div className={s.row}>{(["PROFESSIONAL", "EMPLOYER"] as const).map((k) => <button key={k} type="button" className={`${s.chip} ${kind === k ? s.ok : ""}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "PROFESSIONAL" ? "Professional" : "Salon or business"}</button>)}</div>
        <div className={s.form}>
          {inp("phone", "Their mobile number", { type: "tel", required: true })}
          {inp("name", kind === "PROFESSIONAL" ? "Full name" : "Business name", { required: true, minLength: 2 })}
          {inp("city", "City", { required: true, minLength: 2 })}
          {kind === "PROFESSIONAL" ? <>
            <Field label="Profession"><select value={f.category ?? "barber"} onChange={(e) => setF({ ...f, category: e.target.value })}>{TALENT_PROFESSIONS.map((p) => <option key={p[0]} value={p[0]}>{p[1]}</option>)}</select></Field>
            {inp("years", "Years of experience", { type: "number", min: 0, max: 60, step: 0.5 })}{inp("skills", "Skills (comma separated)")}
          </> : <>
            {inp("contact", "Owner or manager name", { required: true, minLength: 2 })}{inp("address", "Address", { required: true, minLength: 5 })}
            <Field label="Type"><select value={f.type ?? "SALON"} onChange={(e) => setF({ ...f, type: e.target.value })}>{["SALON", "CHAIN", "SPA", "BEAUTY_STUDIO", "MAKEUP_STUDIO", "ACADEMY", "BRIDAL", "OTHER"].map((x) => <option key={x} value={x}>{word(x)}</option>)}</select></Field>
            <Field label="Staff they need (optional)" wide><textarea maxLength={1000} value={f.need ?? ""} onChange={(e) => setF({ ...f, need: e.target.value })} /></Field>
          </>}
          <Field label="Note (optional)" wide><input maxLength={600} value={f.note ?? ""} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>
        {msg && <p className={`${s.msg} ${msg.ok ? s.good : s.bad}`} role="status">{msg.text}</p>}
        <div><button className={`${s.btn} ${s.primary}`}>Send for confirmation</button></div>
      </form>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons n={1} /> : !data.length ? <Empty>Nothing yet.</Empty> : (
        <div className={s.tableWrap}><table className={s.table}><thead><tr><th>Name</th><th>Type</th><th>Mobile</th><th>City</th><th>Status</th><th>Verified</th><th>Hired</th><th>Sent</th></tr></thead>
          <tbody>{data.map((x) => <tr key={x.id}><td>{x.name}</td><td>{x.kind === "PROFESSIONAL" ? "Professional" : "Business"}</td><td>{x.phoneMasked}</td><td>{x.city}</td><td>{word(x.status)}{x.duplicateReason ? `: ${x.duplicateReason}` : ""}</td><td>{x.resultVerified ? "✓" : ""}</td><td>{x.resultPlaced ? "✓" : ""}</td><td>{date(x.createdAt)}</td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}
const styles_note = s.msg;
