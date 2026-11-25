"use client";

import { useState } from "react";
import { Role, TALENT_INTERVIEW_STATUS, TALENT_PLACEMENT_STATUS, TALENT_REPLACEMENT_COST, TALENT_REPLACEMENT_DAYS, TALENT_REQUEST_NEXT, TALENT_REQUEST_STATUS, type TalentManagedDto, type TalentPage as PageDto, type TalentPlacementDto, type TalentPublicProfile } from "@barbercue/shared";
import { useAuth } from "../../lib/auth-context";
import { rupees, talentError, talentSend, toPaise, useTalentLoad, word } from "../../lib/talent";
import { Ask, dateTime, InviteForm, PlacementFacts } from "./EmployerHiring";
import { Empty, ErrorNote, Field, Pager, ProCard, Skeletons } from "./TalentUi";
import s from "./talent.module.css";

interface Staff { userId: string; email: string; role: string }
interface Me { all: boolean; role: string | null }

/** Assisted hiring desk: recruiters see only the requests assigned to them. */
export function AdminAssisted() {
  const { data: me } = useTalentLoad<Me>("admin/hiring/me");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const { data, error, reload } = useTalentLoad<{ total: number; pageSize: number; items: TalentManagedDto[] }>(me?.role ? `admin/hiring/requests?page=${page}${status ? `&status=${status}` : ""}` : null);
  const { user } = useAuth();
  const isAdmin = !!user?.roles.includes(Role.PLATFORM_ADMIN);
  const { data: staff, reload: reloadStaff } = useTalentLoad<Staff[]>(isAdmin ? "admin/hiring/staff" : null);
  if (me && !me.role) return <Empty>Assisted hiring needs a Talent recruiter role. A platform admin can grant it.</Empty>;
  return (
    <>
      <div className={s.form}><Field label="Status"><select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All</option>{TALENT_REQUEST_STATUS.map((x) => <option key={x} value={x}>{word(x)}</option>)}</select></Field></div>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons /> : !data.items.length ? <Empty>Nothing here.</Empty> : data.items.map((r) => <Request key={`${r.id}${r.status}`} r={r} me={me!} staff={staff ?? []} reload={reload} />)}
      {data && <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />}
      {isAdmin && <StaffPanel staff={staff ?? []} reload={reloadStaff} />}
    </>
  );
}

function Request({ r, me, staff, reload }: { r: TalentManagedDto; me: Me; staff: Staff[]; reload: () => void }) {
  const [f, setF] = useState({ status: "", recruiter: r.recruiterUserId ?? "", fee: r.feePaise ? String(r.feePaise / 100) : "", days: String(r.replacementDays), cost: r.replacementCost, note: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <article className={s.card}>
      <div className={s.split}><h3>{r.employerName}: {word(r.profession)} × {r.count}</h3><span className={s.chip}>{word(r.status)}</span></div>
      <p className={s.pre}>{r.requirement}</p>
      <p className={s.meta}>{r.city} · {rupees(r.salaryMinPaise)}{r.salaryMaxPaise ? ` – ${rupees(r.salaryMaxPaise)}` : ""} · {r.vacancyTitle ?? "no linked job"} · recruiter: {r.recruiterName ?? "none"} · confirmed {r.filled}/{r.count} · fee {r.feePaise ? rupees(r.feePaise) : "none"}</p>
      <form className={s.form} onSubmit={(e) => {
        e.preventDefault();
        setMsg(null);
        const body: Record<string, unknown> = { note: f.note };
        if (f.status) body.status = f.status;
        if (me.all) {
          if (f.recruiter !== (r.recruiterUserId ?? "")) body.recruiterUserId = f.recruiter || null;
          if ((toPaise(f.fee) ?? 0) !== (r.feePaise ?? 0)) body.feePaise = toPaise(f.fee);
          if (Number(f.days) !== r.replacementDays) body.replacementDays = Number(f.days);
          if (f.cost !== r.replacementCost) body.replacementCost = f.cost;
        }
        talentSend(`admin/hiring/requests/${r.id}`, body, "PUT").then(() => { setF({ ...f, status: "", note: "" }); reload(); }).catch((x) => setMsg(talentError(x)));
      }}>
        <Field label="Next step"><select value={f.status} onChange={set("status")}><option value="">No change</option>{TALENT_REQUEST_NEXT[r.status].map((x) => <option key={x} value={x}>{word(x)}</option>)}</select></Field>
        {me.all && <>
          {staff.length > 0 && <Field label="Recruiter"><select value={f.recruiter} onChange={set("recruiter")}><option value="">None</option>{staff.map((x) => <option key={x.userId} value={x.userId}>{x.email}</option>)}</select></Field>}
          <Field label="Fee (₹)" hint="Only when recruitment fees are switched on"><input type="number" min={0} value={f.fee} onChange={set("fee")} /></Field>
          <Field label="Replacement period"><select value={f.days} onChange={set("days")}>{TALENT_REPLACEMENT_DAYS.map((d) => <option key={d} value={d}>{d ? `${d} days` : "None"}</option>)}</select></Field>
          <Field label="Replacement cost"><select value={f.cost} onChange={set("cost")}>{TALENT_REPLACEMENT_COST.map((x) => <option key={x} value={x}>{word(x)}</option>)}</select></Field>
        </>}
        <Field label="Working note (internal)"><input required minLength={3} maxLength={1000} value={f.note} onChange={set("note")} /></Field>
        <div><button className={`${s.btn} ${s.primary}`}>Save</button></div>
      </form>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      <ol className={s.timeline}>{r.history.map((h, i) => <li key={i}>{word(h.action)}{h.to ? `: ${word(h.to)}` : ""} · {dateTime(h.at)}{h.note ? ` · ${h.note}` : ""}</li>)}</ol>
      <div><button type="button" className={s.btn} aria-expanded={open} onClick={() => setOpen(!open)}>Source candidates</button></div>
      {open && <Sourcing id={r.id} linked={r.vacancyId} />}
    </article>
  );
}
interface Pipeline { vacancies: { id: string; title: string }[]; invitations: Record<string, number>; stages: Record<string, number>; placements: TalentPlacementDto[] }
function Sourcing({ id, linked }: { id: string; linked: string | null }) {
  const { data: p, reload } = useTalentLoad<Pipeline>(`admin/hiring/requests/${id}/pipeline`);
  const { data, error } = useTalentLoad<PageDto<TalentPublicProfile>>(`admin/hiring/requests/${id}/professionals`);
  if (error) return <ErrorNote error={error} />;
  if (!p || !data) return <Skeletons n={2} />;
  const jobs = p.vacancies.filter((v) => !linked || v.id === linked);
  return (
    <>
      <div className={s.chips}>{Object.entries(p.invitations).map(([k, n]) => <span key={k} className={s.chip}>invited, {word(k)}: {n}</span>)}{Object.entries(p.stages).map(([k, n]) => <span key={k} className={s.chip}>{word(k)}: {n}</span>)}</div>
      {p.placements.map((x) => <div key={x.id} className={s.card}><PlacementFacts p={x} /></div>)}
      {!jobs.length && <p className={s.msg}>The employer has no live job to invite people to.</p>}
      {data.items.length ? <div className={s.grid}>{data.items.map((x) => <ProCard key={x.id} p={x} open={false}><InviteForm label="Invite" jobs={jobs} send={(vacancyId) => talentSend(`admin/hiring/requests/${id}/invitations`, { professionalId: x.id, vacancyId }).then(reload)} /></ProCard>)}</div> : <Empty>No discoverable professionals match.</Empty>}
    </>
  );
}
function StaffPanel({ staff, reload }: { staff: Staff[]; reload: () => void }) {
  const [f, setF] = useState({ email: "", role: "RECRUITER" });
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <section className={s.card}>
      <h2 className={s.h2}>Recruiters</h2>
      {staff.map((x) => <div key={x.userId} className={s.split}><span>{x.email} · {word(x.role)}</span><button type="button" className={s.btn} onClick={() => { if (window.confirm(`Remove ${x.email}?`)) talentSend(`admin/hiring/staff/${x.userId}`, undefined, "DELETE").then(reload).catch((e) => setMsg(talentError(e))); }}>Remove</button></div>)}
      <form className={s.form} onSubmit={(e) => { e.preventDefault(); setMsg(null); talentSend("admin/hiring/staff", f).then(() => { setF({ ...f, email: "" }); reload(); }).catch((x) => setMsg(talentError(x))); }}>
        <Field label="Email of an existing internal admin"><input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Role"><select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="RECRUITER">Recruiter (assigned requests)</option><option value="RECRUITMENT_ADMIN">Recruitment admin (all requests and terms)</option></select></Field>
        <div><button className={`${s.btn} ${s.primary}`}>Grant</button></div>
      </form>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
    </section>
  );
}

export function AdminPlacements({ canWrite }: { canWrite: boolean }) {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [msg, setMsg] = useState<string | null>(null);
  const { data, error, reload } = useTalentLoad<{ total: number; pageSize: number; items: TalentPlacementDto[] }>(`admin/hiring/placements?page=${page}${status ? `&status=${status}` : ""}`);
  const act = (path: string, body: object) => talentSend(`admin/hiring/placements/${path}`, body).then(reload).catch((e) => setMsg(talentError(e)));
  return (
    <>
      <div className={s.form}><Field label="Status"><select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All</option>{TALENT_PLACEMENT_STATUS.map((x) => <option key={x} value={x}>{word(x)}</option>)}</select></Field></div>
      {msg && <p className={`${s.msg} ${s.bad}`} role="alert">{msg}</p>}
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons /> : !data.items.length ? <Empty>Nothing here.</Empty> : <div className={s.grid}>{data.items.map((p) => (
        <article key={p.id} className={s.card}><p className={s.meta}>{p.employerName}{p.managed ? " · assisted" : ""}</p><PlacementFacts p={p} />
          {canWrite && ["AWAITING_JOINING", "JOINED"].includes(p.status) && <Ask label="Cancel joining" go={(note) => act(`${p.id}/cancel`, { note })} />}
          {canWrite && p.status === "REPLACEMENT_REQUESTED" && <div className={s.row}><Ask label="Approve replacement" go={(note) => act(`${p.id}/replacement`, { approve: true, note })} /><Ask label="Decline replacement" go={(note) => act(`${p.id}/replacement`, { approve: false, note })} /></div>}</article>
      ))}</div>}
      {data && <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />}
    </>
  );
}

interface AdminInterview { id: string; startsAt: string; status: string; reply: string; reason: string | null; replyNote: string | null; application: { vacancy: { title: string; employer: { displayName: string } }; professional: { fullName: string } } }
export function AdminInterviews() {
  const [status, setStatus] = useState("DISPUTED");
  const [page, setPage] = useState(1);
  const { data, error, reload } = useTalentLoad<{ total: number; pageSize: number; items: AdminInterview[] }>(`admin/hiring/interviews?page=${page}&status=${status}`);
  return (
    <>
      <div className={s.form}><Field label="Status"><select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>{TALENT_INTERVIEW_STATUS.map((x) => <option key={x} value={x}>{word(x)}</option>)}</select></Field></div>
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons /> : !data.items.length ? <Empty>Nothing here.</Empty> : <div className={s.grid}>{data.items.map((i) => <article key={i.id} className={s.card}><h3>{i.application.professional.fullName}</h3><p className={s.meta}>{i.application.vacancy.employer.displayName} · {i.application.vacancy.title}</p><b>{dateTime(i.startsAt)}</b><p className={s.meta}>{[i.reason && `Employer: ${i.reason}`, i.replyNote && `Candidate: ${i.replyNote}`].filter(Boolean).join(" · ")}</p></article>)}</div>}
      {data && <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />}
    </>
  );
}
