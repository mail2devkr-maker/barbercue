"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { RECRUIT_EMPLOYMENT_LABEL, RECRUIT_PROFESSIONS, RECRUIT_PROFESSION_LABEL } from "@barbercue/shared";
import { connectErrorText, whenLabel } from "../../../lib/connect";
import { istDay, PAY_UNIT, recruitApi, recruitmentEnabled, rupeesFromPaise, type RecruitAgreementDto, type RecruitJobDto, type RecruitProfileDto, type RecruitShiftDto } from "../../../lib/connect-recruitment";
import s from "../connect.module.css";

const TABS = [["jobs", "Jobs"], ["applications", "Applications"], ["discover", "Discover professionals"], ["requests", "Requests sent"], ["shifts", "Shifts"], ["schedule", "Schedule"], ["past", "Past hires"], ["analytics", "Analytics"]] as const;

/** The salon's hiring workspace. Conversations themselves live in the FastQue Connect inbox. */
export function OwnerHiring({ salonId }: { salonId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const tab = params.get("tab") ?? "jobs";
  const base = `/dashboard/salons/${salonId}/hiring`;
  const inbox = (c: string) => `/dashboard/salons/${salonId}/connect?c=${c}`;
  if (!recruitmentEnabled()) return <div className={`${s.root} ${s.darkDefault} ${s.page}`}><h1 className={s.h1}>Hiring</h1><p className={s.muted}>Hiring on FastQue Connect is not switched on yet.</p></div>;
  return (
    <div className={`${s.root} ${s.darkDefault} ${s.page}`}>
      <div className={s.between}>
        <h1 className={s.h1}>Hiring</h1>
        <Link className={`${s.ghost} ${s.small}`} href={`/dashboard/salons/${salonId}/connect`}>Open Connect inbox</Link>
      </div>
      <nav className={s.tabs} aria-label="Hiring sections">
        {TABS.map(([id, label]) => <button key={id} type="button" className={s.tab} aria-pressed={tab === id} onClick={() => router.replace(`${base}?tab=${id}`)}>{label}</button>)}
      </nav>
      {tab === "applications" ? <Applications salonId={salonId} inbox={inbox} /> : tab === "discover" ? <Discover salonId={salonId} inbox={inbox} /> : tab === "requests" ? <Requests salonId={salonId} inbox={inbox} /> : tab === "shifts" ? <Shifts salonId={salonId} /> : tab === "schedule" ? <Schedule salonId={salonId} inbox={inbox} /> : tab === "past" ? <PastHires salonId={salonId} inbox={inbox} /> : tab === "analytics" ? <Analytics salonId={salonId} /> : <Jobs salonId={salonId} />}
    </div>
  );
}

function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => void recruitApi<T>(path).then((d) => { setData(d); setErr(null); }).catch((e) => setErr(connectErrorText(e))), [path]);
  useEffect(load, [load]);
  return { data, err, load };
}

function Jobs({ salonId }: { salonId: string }) {
  const { data, err, load } = useLoad<RecruitJobDto[]>(`salons/${salonId}/jobs`);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [f, setF] = useState({ title: "", profession: "HAIR_STYLIST", employmentType: "FULL_TIME", description: "", payMin: 15000, payMax: 25000, payUnit: "MONTH", hours: "", vacancies: 1 });
  const set = (k: keyof typeof f, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const create = async () => {
    try {
      await recruitApi(`salons/${salonId}/jobs`, "POST", { title: f.title, profession: f.profession, employmentType: f.employmentType, description: f.description, payMinPaise: Math.round(f.payMin * 100), payMaxPaise: Math.round(f.payMax * 100), payUnit: f.payUnit, hours: f.hours || undefined, vacancies: Number(f.vacancies) });
      setOpen(false);
      setMsg("Job posted.");
      load();
    } catch (e) {
      setMsg(connectErrorText(e));
    }
  };
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {(err || msg) && <p className={s.banner}>{err ?? msg}</p>}
      <div className={s.row}><button className={`${s.btn} ${s.small}`} onClick={() => setOpen((x) => !x)}>Post a job</button></div>
      {open && (
        <form className={s.card} onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <div className={s.row}>
            <label className={s.field} style={{ flex: "2 1 200px" }}>Title<input className={s.input} required maxLength={120} value={f.title} onChange={(e) => set("title", e.target.value)} /></label>
            <label className={s.field} style={{ flex: "1 1 150px" }}>Profession<select className={s.input} value={f.profession} onChange={(e) => set("profession", e.target.value)}>{RECRUIT_PROFESSIONS.map((p) => <option key={p} value={p}>{RECRUIT_PROFESSION_LABEL[p]}</option>)}</select></label>
            <label className={s.field} style={{ flex: "1 1 140px" }}>Type<select className={s.input} value={f.employmentType} onChange={(e) => set("employmentType", e.target.value)}>{Object.entries(RECRUIT_EMPLOYMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>
          <label className={s.field}>Description<textarea className={s.input} required rows={3} maxLength={3000} value={f.description} onChange={(e) => set("description", e.target.value)} /></label>
          <div className={s.row}>
            <label className={s.field}>Pay from ₹<input className={s.input} type="number" min={0} value={f.payMin} onChange={(e) => set("payMin", Number(e.target.value))} /></label>
            <label className={s.field}>to ₹<input className={s.input} type="number" min={0} value={f.payMax} onChange={(e) => set("payMax", Number(e.target.value))} /></label>
            <label className={s.field}>per<select className={s.input} value={f.payUnit} onChange={(e) => set("payUnit", e.target.value)}>{Object.entries(PAY_UNIT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className={s.field}>Openings<input className={s.input} type="number" min={1} max={50} value={f.vacancies} onChange={(e) => set("vacancies", e.target.value)} /></label>
            <label className={s.field} style={{ flex: "1 1 160px" }}>Hours<input className={s.input} maxLength={120} value={f.hours} onChange={(e) => set("hours", e.target.value)} placeholder="10 AM – 8 PM, Tue–Sun" /></label>
          </div>
          <button className={s.btn} type="submit">Publish</button>
        </form>
      )}
      {data?.length === 0 && <div className={s.empty}><p>No jobs yet.</p></div>}
      {data?.map((j) => (
        <div key={j.id} className={s.card}>
          <div className={s.between}><b>{j.title}</b><span className={`${s.badge} ${j.status === "OPEN" ? s.ok : ""}`}>{j.status.toLowerCase()}</span></div>
          <span className={s.muted}>{j.employmentLabel} · {rupeesFromPaise(j.payMinPaise)}–{rupeesFromPaise(j.payMaxPaise)}/{PAY_UNIT[j.payUnit]} · {j.vacancies} opening(s) · {j.applications ?? 0} application(s)</span>
          <div className={s.row}>
            <Link className={`${s.ghost} ${s.small}`} href={`/jobs/${j.id}`}>Public page</Link>
            {j.status === "OPEN" && <button className={`${s.ghost} ${s.small}`} onClick={() => window.confirm("Close this job? Applicants are told in their conversation.") && void recruitApi(`salons/${salonId}/jobs/${j.id}/close`, "POST").then(load)}>Close job</button>}
          </div>
        </div>
      ))}
    </div>
  );
}

function ProCard({ p, children }: { p: RecruitProfileDto; children?: React.ReactNode }) {
  return (
    <div className={s.card}>
      <div className={s.between}>
        <b>{p.displayName} · {p.professionLabel}</b>
        <span className={s.row}>{p.badges.map((b) => <span key={b.kind} className={`${s.badge} ${b.kind === "UNAVAILABLE" ? "" : s.ok}`}>{b.kind === "NEXT_SHIFT" && b.at ? `Next shift ${whenLabel(b.at)}` : b.label}</span>)}</span>
      </div>
      <span className={s.muted}>
        {p.experienceYears} yr · {[p.locality, p.city].filter(Boolean).join(", ")}{p.distanceKm != null ? ` · ${p.distanceKm} km` : ""} · {p.completedShifts} completed shift(s){p.phoneVerified ? " · phone verified" : ""}
        {p.expectedPayPaise ? ` · expects ${rupeesFromPaise(p.expectedPayPaise)}/${PAY_UNIT[p.expectedPayUnit ?? ""] ?? ""}` : ""}
      </span>
      {!!p.skills.length && <div className={s.row}>{p.skills.map((k) => <span key={k} className={s.badge}>{k}</span>)}</div>}
      {children}
    </div>
  );
}

function Discover({ salonId, inbox }: { salonId: string; inbox: (c: string) => string }) {
  const router = useRouter();
  const [q, setQ] = useState({ profession: "", skill: "", minExperience: "", city: "", maxDistanceKm: "", availability: "", maxPay: "", verifiedOnly: false });
  const [rows, setRows] = useState<RecruitProfileDto[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    const qs = new URLSearchParams();
    if (q.profession) qs.set("profession", q.profession);
    if (q.skill) qs.set("skill", q.skill);
    if (q.minExperience) qs.set("minExperience", q.minExperience);
    if (q.city) qs.set("city", q.city);
    if (q.maxDistanceKm) qs.set("maxDistanceKm", q.maxDistanceKm);
    if (q.availability) qs.set("availability", q.availability);
    if (q.maxPay) qs.set("maxPayPaise", String(Math.round(Number(q.maxPay) * 100)));
    if (q.verifiedOnly) qs.set("verifiedOnly", "true");
    recruitApi<{ professionals: RecruitProfileDto[] }>(`salons/${salonId}/discover?${qs}`).then((r) => setRows(r.professionals)).catch((e) => setMsg(connectErrorText(e)));
  }, [q, salonId]);
  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);
  const reach = async (p: RecruitProfileDto, purpose: "CONNECT" | "INVITE_TO_APPLY" | "OFFER_SHIFT") => {
    if (p.conversationId) return router.push(inbox(p.conversationId));
    const message = window.prompt(purpose === "OFFER_SHIFT" ? "A short note about the shift (sent with the request)" : "A short note (sent with the request)") ?? undefined;
    try {
      const r = await recruitApi<{ mode: string; conversationId: string | null }>(`salons/${salonId}/reach-out`, "POST", { professionalId: p.userId, purpose, message: message || undefined });
      if (r.conversationId) router.push(inbox(r.conversationId));
      else { setMsg(`Connection request sent to ${p.displayName}. You can message once they accept.`); load(); }
    } catch (e) {
      setMsg(connectErrorText(e));
    }
  };
  const set = (k: keyof typeof q, v: unknown) => setQ((x) => ({ ...x, [k]: v }));
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <section className={s.card} aria-label="Filters">
        <div className={s.row}>
          <select className={s.input} style={{ flex: "1 1 150px" }} value={q.profession} onChange={(e) => set("profession", e.target.value)} aria-label="Profession"><option value="">Any profession</option>{RECRUIT_PROFESSIONS.map((p) => <option key={p} value={p}>{RECRUIT_PROFESSION_LABEL[p]}</option>)}</select>
          <input className={s.input} style={{ flex: "1 1 120px" }} placeholder="Skill" value={q.skill} onChange={(e) => set("skill", e.target.value)} aria-label="Skill" />
          <input className={s.input} style={{ flex: "0 1 110px" }} type="number" min={0} placeholder="Min years" value={q.minExperience} onChange={(e) => set("minExperience", e.target.value)} aria-label="Minimum experience" />
          <input className={s.input} style={{ flex: "1 1 120px" }} placeholder="City (default: yours)" value={q.city} onChange={(e) => set("city", e.target.value)} aria-label="City" />
          <input className={s.input} style={{ flex: "0 1 110px" }} type="number" min={1} max={100} placeholder="Within km" value={q.maxDistanceKm} onChange={(e) => set("maxDistanceKm", e.target.value)} aria-label="Distance" />
          <select className={s.input} style={{ flex: "1 1 130px" }} value={q.availability} onChange={(e) => set("availability", e.target.value)} aria-label="Availability"><option value="">Any availability</option><option value="NOW">Available now</option><option value="TODAY">Today</option><option value="WEEKEND">This weekend</option><option value="PART_TIME">Part-time</option><option value="FULL_TIME">Full-time</option></select>
          <input className={s.input} style={{ flex: "0 1 120px" }} type="number" min={0} placeholder="Max pay ₹" value={q.maxPay} onChange={(e) => set("maxPay", e.target.value)} aria-label="Maximum expected pay" />
          <label className={s.row}><input type="checkbox" checked={q.verifiedOnly} onChange={(e) => set("verifiedOnly", e.target.checked)} /> Verified only</label>
        </div>
        <span className={s.muted}>Only professionals who chose to be discoverable appear. Phone numbers are never shown here.</span>
      </section>
      {msg && <p className={s.banner} role="status">{msg}</p>}
      {rows?.length === 0 && <div className={s.empty}><p>No discoverable professionals match.</p></div>}
      {rows?.map((p) => (
        <ProCard key={p.userId} p={p}>
          <div className={s.row}>
            {p.conversationId ? <Link className={`${s.btn} ${s.small}`} href={inbox(p.conversationId)}>Open conversation</Link> : p.requestPending ? <span className={s.badge}>Request pending</span> : (
              <>
                <button className={`${s.btn} ${s.small}`} onClick={() => void reach(p, "CONNECT")}>Connect</button>
                <button className={`${s.ghost} ${s.small}`} onClick={() => void reach(p, "INVITE_TO_APPLY")}>Invite to apply</button>
                <button className={`${s.ghost} ${s.small}`} onClick={() => void reach(p, "OFFER_SHIFT")}>Offer shift</button>
              </>
            )}
            {p.portfolioUrl && <a className={`${s.ghost} ${s.small}`} href={p.portfolioUrl} target="_blank" rel="noreferrer noopener nofollow">Portfolio</a>}
          </div>
        </ProCard>
      ))}
    </div>
  );
}

function Applications({ salonId, inbox }: { salonId: string; inbox: (c: string) => string }) {
  const { data, err, load } = useLoad<{ id: string; jobTitle: string; status: string; note: string | null; conversationId: string | null; createdAt: string; professional: RecruitProfileDto | null }[]>(`salons/${salonId}/applications`);
  const setStatus = (id: string, status: string) => void recruitApi(`salons/${salonId}/applications/${id}/status`, "POST", { status }).then(load);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {err && <p className={s.bannerError}>{err}</p>}
      {data?.length === 0 && <div className={s.empty}><p>No applications yet.</p></div>}
      {data?.map((a) => a.professional && (
        <ProCard key={a.id} p={a.professional}>
          <span className={s.muted}>Applied for <b>{a.jobTitle}</b> · {whenLabel(a.createdAt)} · <span className={s.badge}>{a.status.toLowerCase()}</span></span>
          {a.note && <p className={s.body}>“{a.note}”</p>}
          <div className={s.row}>
            {a.conversationId && <Link className={`${s.btn} ${s.small}`} href={inbox(a.conversationId)}>Message</Link>}
            {["APPLIED", "ACKNOWLEDGED"].includes(a.status) && <button className={`${s.ghost} ${s.small}`} onClick={() => setStatus(a.id, "SHORTLISTED")}>Shortlist</button>}
            {!["HIRED", "REJECTED", "WITHDRAWN", "CLOSED"].includes(a.status) && <button className={`${s.ghost} ${s.small}`} onClick={() => window.confirm("Decline this application?") && setStatus(a.id, "REJECTED")}>Decline</button>}
          </div>
        </ProCard>
      ))}
    </div>
  );
}

function Requests({ salonId, inbox }: { salonId: string; inbox: (c: string) => string }) {
  const { data, err } = useLoad<{ id: string; purpose: string; status: string; createdAt: string; conversationId: string | null; professional: { name: string; profession: string | null } }[]>(`salons/${salonId}/requests`);
  return (
    <section className={s.card}>
      {err && <p className={s.bannerError}>{err}</p>}
      {data?.length === 0 && <span className={s.muted}>No connection requests sent.</span>}
      <table className={s.table}>
        <thead><tr><th>Professional</th><th>Purpose</th><th>Status</th><th>Sent</th></tr></thead>
        <tbody>
          {data?.map((r) => (
            <tr key={r.id}>
              <td>{r.conversationId ? <Link href={inbox(r.conversationId)}>{r.professional.name}</Link> : r.professional.name}</td>
              <td>{r.purpose.replace(/_/g, " ").toLowerCase()}</td>
              <td>{r.status === "PENDING" ? "waiting" : r.status.toLowerCase()}</td>
              <td>{whenLabel(r.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Shifts({ salonId }: { salonId: string }) {
  const { data, err, load } = useLoad<RecruitShiftDto[]>(`salons/${salonId}/shifts`);
  const [f, setF] = useState({ title: "Shift cover", date: istDay(1), start: "10:00", end: "15:00", total: 1000, vacancies: 1, report: "", emergency: false });
  const [msg, setMsg] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const create = async () => {
    try {
      await recruitApi(`salons/${salonId}/shifts`, "POST", { title: f.title, vacancies: Number(f.vacancies), emergencyReplacement: f.emergency, expiresInHours: 24, terms: { kind: "SHIFT", date: f.date, startTime: f.start, endTime: f.end, totalPaise: Math.round(f.total * 100), reportingTime: f.report || undefined } });
      setMsg("Shift created. Offer it to professionals from their conversation.");
      load();
    } catch (e) {
      setMsg(connectErrorText(e));
    }
  };
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <form className={s.card} onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <b>New open shift</b>
        <div className={s.row}>
          <label className={s.field} style={{ flex: "2 1 160px" }}>Title<input className={s.input} value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={120} /></label>
          <label className={s.field}>Date<input className={s.input} type="date" value={f.date} onChange={(e) => set("date", e.target.value)} /></label>
          <label className={s.field}>Start<input className={s.input} type="time" value={f.start} onChange={(e) => set("start", e.target.value)} /></label>
          <label className={s.field}>End<input className={s.input} type="time" value={f.end} onChange={(e) => set("end", e.target.value)} /></label>
          <label className={s.field}>Guaranteed ₹<input className={s.input} type="number" min={0} value={f.total} onChange={(e) => set("total", Number(e.target.value))} /></label>
          <label className={s.field}>Vacancies<input className={s.input} type="number" min={1} max={50} value={f.vacancies} onChange={(e) => set("vacancies", e.target.value)} /></label>
          <label className={s.field}>Report by<input className={s.input} type="time" value={f.report} onChange={(e) => set("report", e.target.value)} /></label>
        </div>
        <label className={s.row}><input type="checkbox" checked={f.emergency} onChange={(e) => set("emergency", e.target.checked)} /> Emergency replacement</label>
        <button className={`${s.btn} ${s.small}`} type="submit">Create shift</button>
      </form>
      {(err || msg) && <p className={s.banner}>{err ?? msg}</p>}
      {data?.map((x) => (
        <div key={x.id} className={s.card}>
          <div className={s.between}><b>{x.title}{x.emergencyReplacement ? " · emergency" : ""}</b><span className={`${s.badge} ${x.status === "FILLED" ? s.ok : s.high}`}>{x.filled}/{x.vacancies} filled</span></div>
          <span className={s.muted}>{x.line}</span>
        </div>
      ))}
    </div>
  );
}

function Schedule({ salonId, inbox }: { salonId: string; inbox: (c: string) => string }) {
  const { data, err } = useLoad<{ agreements: RecruitAgreementDto[]; interviews: { id: string; conversationId: string; status: string; mode: string; startsAt: string; durationMinutes: number; professionalName: string | null }[] }>(`salons/${salonId}/schedule`);
  if (err) return <p className={s.bannerError}>{err}</p>;
  if (!data) return <div className={s.skeleton} />;
  const items = [
    ...data.agreements.map((a) => ({ at: a.startsAt ?? "", key: a.id, conv: a.conversationId, text: `${a.professionalName ?? "Professional"} · ${a.line}`, tag: a.status.toLowerCase() })),
    ...data.interviews.map((i) => ({ at: i.startsAt, key: i.id, conv: i.conversationId, text: `Interview · ${i.professionalName ?? "Professional"} · ${i.mode.replace("_", " ").toLowerCase()} · ${i.durationMinutes} min`, tag: i.status.toLowerCase() })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <section className={s.card}>
      <b>Hiring calendar</b>
      {!items.length && <span className={s.muted}>No confirmed shifts or interviews.</span>}
      {items.map((x) => <Link key={x.key} className={s.item} href={inbox(x.conv)}><span className={s.between}><span className={s.muted}>{x.at ? whenLabel(x.at) : "Date to be agreed"}</span><span className={s.badge}>{x.tag}</span></span><span>{x.text}</span></Link>)}
    </section>
  );
}

function PastHires({ salonId, inbox }: { salonId: string; inbox: (c: string) => string }) {
  const { data, err } = useLoad<(RecruitProfileDto & { completedHere: number; lastCompletedAt: string | null; conversationId: string | null })[]>(`salons/${salonId}/past-hires`);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {err && <p className={s.bannerError}>{err}</p>}
      {data?.length === 0 && <div className={s.empty}><p>No completed shifts yet.</p></div>}
      {data?.map((p) => (
        <ProCard key={p.userId} p={p}>
          <span className={s.muted}>{p.completedHere} completed here{p.lastCompletedAt ? ` · last ${whenLabel(p.lastCompletedAt)}` : ""}</span>
          {p.conversationId && <Link className={`${s.btn} ${s.small}`} href={inbox(p.conversationId)}>Offer another shift</Link>}
        </ProCard>
      ))}
    </div>
  );
}

function Analytics({ salonId }: { salonId: string }) {
  const { data, err } = useLoad<Record<string, unknown>>(`salons/${salonId}/analytics`);
  if (err) return <p className={s.bannerError}>{err}</p>;
  if (!data) return <div className={s.skeleton} />;
  const n = (k: string) => (data[k] == null ? "—" : String(data[k]));
  const req = data.connectionRequests as { total: number };
  const avg = data.averageResponseSeconds as number | null;
  const L: [string, string][] = [["conversations", "Recruitment conversations"], ["unanswered", "Waiting for your reply"], ["professionalsContacted", "Professionals replied to"], ["interviews", "Interviews"], ["offersSent", "Offers sent"], ["offersAccepted", "Offers accepted"], ["confirmedShifts", "Confirmed shifts"], ["hires", "Hires (job offers)"]];
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <p className={s.muted}>Last 30 days, counted from recorded events. A dash means there is not enough data yet.</p>
      <div className={s.stats}>
        {L.map(([k, l]) => <div key={k} className={s.stat}><span className={s.muted}>{l}</span><span className={s.statValue}>{n(k)}</span></div>)}
        <div className={s.stat}><span className={s.muted}>Connection requests</span><span className={s.statValue}>{req?.total ?? 0}</span></div>
        <div className={s.stat}><span className={s.muted}>Average first reply</span><span className={s.statValue}>{avg == null ? "—" : avg < 3600 ? `${Math.round(avg / 60)} min` : `${Math.round(avg / 3600)} h`}</span></div>
        <div className={s.stat}><span className={s.muted}>Offer conversion</span><span className={s.statValue}>{data.conversionRate == null ? "—" : `${n("conversionRate")}%`}</span></div>
        <div className={s.stat}><span className={s.muted}>Repeat-hire rate</span><span className={s.statValue}>{data.repeatHireRate == null ? "—" : `${n("repeatHireRate")}%`}</span></div>
      </div>
    </div>
  );
}
