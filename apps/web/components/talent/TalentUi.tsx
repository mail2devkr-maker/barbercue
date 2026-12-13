"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { TalentFileDto, TalentPublicProfile, TalentVacancyCard } from "@barbercue/shared";
import { apiFetchBlob } from "../../lib/api";
import { date, experience, payRange, publicFileUrl, rupees, setTalentLang, talentError, talentSend, useTalentCopy, word } from "../../lib/talent";
import { checkLabel } from "./Trust";
import s from "./talent.module.css";

export function TalentPage({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  const path = usePathname();
  const { t, lang } = useTalentCopy();
  const items = [
    ["/talent/jobs", t("navJobs")],
    ["/talent/professionals", t("navPros")],
    ["/talent/employers", t("navEmployers")],
    ["/talent/profile", t("navProfile")],
  ];
  return (
    <main className={`${s.page} ${narrow ? s.narrow : ""}`} lang={lang}>
      <nav className={`${s.bar} ${s.noPrint}`} aria-label="FastQue Talent">
        <Link href="/talent" className={s.brand}>Talent</Link>
        {items.map(([href, label]) => (
          <Link key={href} href={href} aria-current={path.startsWith(href) ? "page" : undefined}>{label}</Link>
        ))}
        <button type="button" className={s.lang} lang={lang === "hi" ? "en" : "hi"} onClick={() => setTalentLang(lang === "hi" ? "en" : "hi")}>
          {lang === "hi" ? "English" : "हिंदी"}
        </button>
      </nav>
      {children}
    </main>
  );
}

export function ErrorNote({ error, retry }: { error: unknown; retry?: () => void }) {
  const { t } = useTalentCopy();
  return (
    <div className={`${s.msg} ${s.bad}`} role="alert">
      {talentError(error, t("error"))} {retry && <button type="button" className={s.btn} onClick={retry}>{t("retry")}</button>}
    </div>
  );
}
export function Skeletons({ n = 3 }: { n?: number }) {
  const { t } = useTalentCopy();
  return (
    <div className={s.grid} role="status" aria-label={t("loading")}>
      {Array.from({ length: n }, (_, i) => <div key={i} className={s.skel} />)}
    </div>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className={s.empty}>{children}</div>;
}
export function Field({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`${s.field} ${wide ? s.wide : ""}`}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Check({ label, checked, onChange, wide }: { label: string; checked: boolean; onChange: (v: boolean) => void; wide?: boolean }) {
  return (
    <label className={`${s.check} ${wide ? s.wide : ""}`}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> <span>{label}</span>
    </label>
  );
}
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string }[]; value: T; onChange: (t: T) => void; label: string }) {
  return (
    <div className={`${s.bar} ${s.noPrint}`} role="tablist" aria-label={label}>
      {tabs.map((x, i) => (
        <button
          key={x.id} type="button" role="tab" aria-selected={x.id === value} tabIndex={x.id === value ? 0 : -1} className={s.tab} onClick={() => onChange(x.id)}
          onKeyDown={(e) => {
            const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
            if (!d) return;
            const next = (i + d + tabs.length) % tabs.length;
            onChange(tabs[next].id);
            (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
          }}
        >{x.label}</button>
      ))}
    </div>
  );
}
export function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (p: number) => void }) {
  const pages = Math.ceil(total / pageSize);
  if (pages <= 1) return null;
  return (
    <div className={s.row}>
      <button type="button" className={s.btn} disabled={page <= 1} onClick={() => onPage(page - 1)}>‹</button>
      <span className={s.meta}>{page} / {pages}</span>
      <button type="button" className={s.btn} disabled={page >= pages} onClick={() => onPage(page + 1)}>›</button>
    </div>
  );
}

export function JobCard({ job }: { job: TalentVacancyCard }) {
  const { t, lang, prof } = useTalentCopy();
  const hi = lang === "hi";
  return (
    <Link href={`/talent/jobs/${job.id}`} className={s.card}>
      <p className={s.meta}>{prof(job.profession)}</p>
      <h3>{job.title}</h3>
      <p className={s.meta}>
        {job.employer.displayName} · {[job.locality, job.city].filter(Boolean).join(", ")}
        {job.distanceKm !== null && ` · ${job.distanceKm} ${t("away")}`}
      </p>
      <span className={s.pay}>{payRange(job, hi)}</span>
      <div className={s.chips}>
        {job.featured && <span className={`${s.chip} ${s.hot}`}>★ {t("featuredLabel")}</span>}
        {job.urgent && <span className={`${s.chip} ${s.hot}`}>{t("urgent")}</span>}
        {job.employer.verified && <span className={`${s.chip} ${s.ok}`}>✓ {t("verified")}</span>}
        <span className={s.chip}>{word(job.jobType, hi)}</span>
        <span className={s.chip}>{experience(job.experienceMinMonths, hi)}{job.experienceMinMonths ? "+" : ""}</span>
        {job.accommodation && <span className={s.chip}>{t("accommodation")}</span>}
        {job.food && <span className={s.chip}>{t("food")}</span>}
        {job.immediateJoining && <span className={s.chip}>{t("immediate")}</span>}
      </div>
      <p className={s.meta}>{t("applyBy")} {date(job.applyBy)}</p>
    </Link>
  );
}

/** A file only the signed-in owner or an allowed employer may read: fetched with the session. */
export function PrivateMedia({ path, mime, alt, className }: { path: string; mime?: string; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null;
    let gone = false;
    apiFetchBlob(path)
      .then(({ blob }) => {
        if (gone) return;
        u = URL.createObjectURL(blob);
        setUrl(u);
      })
      .catch(() => setUrl(null));
    return () => {
      gone = true;
      if (u) URL.revokeObjectURL(u);
    };
  }, [path]);
  if (!url) return <span className={className} aria-hidden="true" />;
  if (mime?.startsWith("video/")) return <video src={url} controls preload="metadata" className={className} aria-label={alt} />;
  if (mime === "application/pdf") return <a href={url} target="_blank" rel="noreferrer" className={s.btn}>PDF</a>;
  // eslint-disable-next-line @next/next/no-img-element -- private blob URL
  return <img src={url} alt={alt} className={className} />;
}
function Media({ f, open }: { f: TalentFileDto; open: boolean }) {
  const alt = f.caption ?? f.skill ?? "Portfolio";
  if (!open) return <PrivateMedia path={f.path} mime={f.mimeType} alt={alt} />;
  if (f.mimeType.startsWith("video/")) return <video src={publicFileUrl(f.path)} controls preload="none" aria-label={alt} />;
  // eslint-disable-next-line @next/next/no-img-element -- served by the API, already resized and compressed
  return <img src={publicFileUrl(f.path)} alt={alt} loading="lazy" />;
}

export function Avatar({ p, open }: { p: TalentPublicProfile; open: boolean }) {
  if (!p.photoPath) return <span className={s.avatar} aria-hidden="true">{p.fullName.slice(0, 1)}</span>;
  // eslint-disable-next-line @next/next/no-img-element -- see Media
  return open ? <img className={s.avatar} src={publicFileUrl(p.photoPath)} alt={p.fullName} loading="lazy" /> : <PrivateMedia className={s.avatar} path={p.photoPath} alt={p.fullName} />;
}

export function ProCard({ p, open, children }: { p: TalentPublicProfile; open: boolean; children?: ReactNode }) {
  const { t, lang, prof } = useTalentCopy();
  const hi = lang === "hi";
  return (
    <article className={s.card}>
      <div className={s.row} style={{ flexWrap: "nowrap" }}>
        <Avatar p={p} open={open} />
        <div style={{ minWidth: 0 }}>
          <h3>{open ? <Link href={`/talent/professionals/${p.slug}`}>{p.fullName}</Link> : p.fullName}</h3>
          <p className={s.meta}>{prof(p.category)} · {p.city} · {experience(p.experienceMonths, hi)}</p>
        </div>
      </div>
      {p.bio && <p className={s.meta}>{p.bio.length > 160 ? `${p.bio.slice(0, 160)}…` : p.bio}</p>}
      <div className={s.chips}>
        {p.phoneVerified && <span className={`${s.chip} ${s.ok}`} title={t("phoneOnly")}>{t("phoneVerified")}</span>}
        {p.availability.map((a) => <span key={a} className={s.chip}>{word(a, hi)}</span>)}
        {p.skills.slice(0, 6).map((k) => <SkillChip key={k.name} skill={k} />)}
      </div>
      {children}
    </article>
  );
}
export function SkillChip({ skill }: { skill: { name: string; verified: boolean } }) {
  const { t } = useTalentCopy();
  return <span className={`${s.chip} ${skill.verified ? s.ok : ""}`}>{skill.verified ? "✓ " : ""}{skill.name} · {t(skill.verified ? "verifiedSkill" : "selfDeclared")}</span>;
}

export function ProfileBody({ p, open, compact }: { p: TalentPublicProfile; open: boolean; compact?: boolean }) {
  const { t, lang, prof } = useTalentCopy();
  const hi = lang === "hi";
  return (
    <>
      <div className={s.row} hidden={compact}>
        <Avatar p={p} open={open} />
        <div>
          <h1 className={s.h1}>{p.fullName}</h1>
          <p className={s.sub}>{prof(p.category)} · {p.city} · {experience(p.experienceMonths, hi)}</p>
        </div>
      </div>
      <div className={s.chips}>
        {p.phoneVerified && <span className={`${s.chip} ${s.ok}`}>{t("phoneVerified")}</span>}
        {p.badges.map((b) => <span key={b} className={`${s.chip} ${s.ok}`}>✓ {checkLabel(b, hi)}</span>)}
        {p.availability.map((a) => <span key={a} className={s.chip}>{word(a, hi)}</span>)}
        {p.languages.map((l) => <span key={l} className={s.chip}>{l}</span>)}
      </div>
      {p.phoneVerified && <p className={s.meta}>{t("phoneOnly")}</p>}
      {p.bio && <p className={s.pre}>{p.bio}</p>}
      {(p.expectedSalaryPaise || p.dailyRatePaise || p.hourlyRatePaise) && (
        <dl className={s.dl}>
          {p.expectedSalaryPaise && <div><dt>{t("salary")}</dt><dd>{rupees(p.expectedSalaryPaise)}</dd></div>}
          {p.dailyRatePaise && <div><dt>{t("daily")}</dt><dd>{rupees(p.dailyRatePaise)}</dd></div>}
          {p.hourlyRatePaise && <div><dt>{t("hourly")}</dt><dd>{rupees(p.hourlyRatePaise)}</dd></div>}
        </dl>
      )}
      {(p.skills.length > 0 || p.specializations.length > 0) && (
        <section><h2 className={s.h2}>{t("skills")}</h2><div className={s.chips}>{p.skills.map((k) => <SkillChip key={k.name} skill={k} />)}{p.specializations.map((x) => <span key={x} className={s.chip}>{x}</span>)}</div></section>
      )}
      {p.certificates.length > 0 && <section><h2 className={s.h2}>{t("selfDeclared")}: certificates</h2><div className={s.chips}>{p.certificates.map((c) => <span key={c} className={s.chip}>{c}</span>)}</div></section>}
      {p.history.length > 0 && (
        <section><h2 className={s.h2}>{t("history")}</h2><div className={s.grid}>{p.history.map((h) => <div key={h.id} className={s.card}><h3>{h.title}</h3><p className={s.meta}>{h.employerName} · {h.fromMonth} – {h.toMonth ?? "…"} · {t("selfDeclared")}</p>{h.description && <p className={s.pre}>{h.description}</p>}</div>)}</div></section>
      )}
      {p.files.length > 0 && (
        <section><h2 className={s.h2}>{t("portfolio")}</h2><div className={s.gallery}>{p.files.map((f) => <figure key={f.id}><Media f={f} open={open} />{f.caption && <figcaption className={s.meta}>{f.caption}</figcaption>}</figure>)}</div></section>
      )}
    </>
  );
}

const REASONS = ["FAKE_EMPLOYER", "FAKE_JOB", "IMPERSONATION", "MISLEADING_PAY", "NON_PAYMENT", "UNSAFE_WORK", "HARASSMENT", "DISCRIMINATION", "UNAUTHORIZED_PROFILE", "OTHER"];
export function ReportButton({ targetType, targetId }: { targetType: "VACANCY" | "EMPLOYER" | "PROFESSIONAL"; targetId: string }) {
  const { t } = useTalentCopy();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(REASONS[targetType === "PROFESSIONAL" ? 2 : 1]);
  const [details, setDetails] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!open) return <button type="button" className={s.btn} onClick={() => setOpen(true)}>{t("report")}</button>;
  return (
    <form className={s.card} onSubmit={(e) => {
      e.preventDefault();
      talentSend("reports", { targetType, targetId, reason, details })
        .then(() => setMsg({ ok: true, text: "✓" }))
        .catch((err) => setMsg({ ok: false, text: talentError(err) }));
    }}>
      <Field label={t("report")}><select value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map((r) => <option key={r} value={r}>{word(r)}</option>)}</select></Field>
      <Field label={t("description")}><textarea value={details} maxLength={1000} onChange={(e) => setDetails(e.target.value)} /></Field>
      {msg && <p className={`${s.msg} ${msg.ok ? s.good : s.bad}`} role="status">{msg.text}</p>}
      <div className={s.row}><button className={`${s.btn} ${s.primary}`} disabled={msg?.ok}>{t("report")}</button><button type="button" className={s.btn} onClick={() => setOpen(false)}>{t("back")}</button></div>
    </form>
  );
}
