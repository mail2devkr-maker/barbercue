"use client";

import { useState } from "react";
import { Role, type TalentAdFlag, type TalentFlags } from "@barbercue/shared";
import { useAuth } from "../../lib/auth-context";
import { rupees, talentError, talentSend, useTalentLoad, word } from "../../lib/talent";
import { Empty, ErrorNote, Field, Pager, Skeletons, Tabs } from "./TalentUi";
import { AdminAssisted, AdminInterviews, AdminPlacements } from "./AdminHiring";
import { AdminInstant } from "./Instant";
import { AdminAppeals, AdminChecks, AdminData, AdminFees, AdminField, AdminReviews, AnalyticsView } from "./Trust";
import s from "./talent.module.css";

type Tab = "overview" | "employers" | "vacancies" | "professionals" | "reports" | "assisted" | "interviews" | "placements" | "instant" | "checks" | "reviews" | "appeals" | "fees" | "field" | "analytics" | "data";
const TABS: { id: Tab; label: string }[] = [{ id: "overview", label: "Overview" }, { id: "employers", label: "Employers" }, { id: "vacancies", label: "Vacancies" }, { id: "professionals", label: "Professionals" }, { id: "reports", label: "Reports" }, { id: "assisted", label: "Assisted hiring" }, { id: "interviews", label: "Interviews" }, { id: "placements", label: "Placements" }, { id: "instant", label: "Shifts and disputes" }, { id: "checks", label: "Verification" }, { id: "reviews", label: "Reviews" }, { id: "appeals", label: "Appeals" }, { id: "fees", label: "Plans and invoices" }, { id: "field", label: "Field performance" }, { id: "analytics", label: "Analytics" }, { id: "data", label: "Exports and audit" }];
type ListTab = Exclude<Tab, "overview" | "assisted" | "interviews" | "placements" | "instant" | "checks" | "reviews" | "appeals" | "fees" | "field" | "analytics" | "data">;
const STATUS: Record<ListTab, string[]> = { employers: ["PENDING", "APPROVED", "REJECTED", "SUSPENDED"], vacancies: ["PENDING_REVIEW", "ACTIVE", "DRAFT", "PAUSED", "CLOSED", "REJECTED"], professionals: ["ACTIVE", "SUSPENDED"], reports: ["OPEN", "ACTIONED", "DISMISSED"] };
interface Row { id: string; status: string; createdAt: string; displayName?: string; type?: string; city?: string; contactName?: string; contactPhone?: string; addressLine?: string; registrationNumber?: string | null; reviewNote?: string | null; title?: string; description?: string; salaryMinPaise?: number; employer?: { displayName: string; status: string }; flags?: TalentAdFlag[]; fullName?: string; category?: string; visibility?: string; statusReason?: string | null; targetType?: string; targetId?: string; reason?: string; details?: string | null; resolutionNote?: string | null }
interface Overview { flags: TalentFlags; professionals: number; employers: number; pendingEmployers: number; liveVacancies: number; vacanciesWaiting: number; applications: number; openReports: number }

const DECISIONS: Record<string, Record<string, [string, string][]>> = {
  employers: { PENDING: [["APPROVED", "Approve"], ["REJECTED", "Reject"]], APPROVED: [["SUSPENDED", "Suspend"]], SUSPENDED: [["APPROVED", "Restore"]], REJECTED: [["APPROVED", "Approve"]] },
  vacancies: { PENDING_REVIEW: [["ACTIVE", "Approve"], ["REJECTED", "Reject"]], ACTIVE: [["PAUSED", "Pause"], ["REJECTED", "Remove"]], PAUSED: [["REJECTED", "Remove"]] },
  professionals: { ACTIVE: [["SUSPENDED", "Restrict"]], SUSPENDED: [["ACTIVE", "Restore"]] },
  reports: { OPEN: [["ACTIONED", "Mark actioned"], ["DISMISSED", "Dismiss"]] },
};

/** Phase 1 moderation. Verification, placements, shifts, fees and analytics arrive with later phases. */
export function AdminTalent() {
  const { user } = useAuth();
  const canWrite = !!user?.roles.includes(Role.PLATFORM_ADMIN);
  // HR and sales admins reach this page only for assisted hiring; the other lists are closed to them.
  const canRead = !!user && [Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER].some((r) => user.roles.includes(r));
  const [tab, setTab] = useState<Tab>(canRead ? "overview" : "assisted");
  // HR and sales admins see the desks a Talent staff role can open; the server checks the role itself.
  const tabs = canRead ? TABS : TABS.filter((x) => ["assisted", "checks", "reviews", "appeals", "fees", "field"].includes(x.id));
  return (
    <div className={s.page} style={{ maxWidth: 1280 }}>
      <div><h1 className={s.h1}>FastQue Talent</h1><p className={s.sub}>Every decision needs a reason and is kept in an append-only audit trail.{canWrite ? "" : " You have read-only access."}</p></div>
      <Tabs label="FastQue Talent" tabs={tabs} value={tab} onChange={setTab} />
      {tab === "checks" ? <AdminChecks /> : tab === "reviews" ? <AdminReviews /> : tab === "appeals" ? <AdminAppeals /> : tab === "fees" ? <AdminFees isAdmin={canWrite} /> : tab === "field" ? <AdminField /> : tab === "analytics" ? <AnalyticsView path="admin/trust/analytics" admin /> : tab === "data" ? <AdminData canExport={canWrite || !!user?.roles.includes(Role.CO_FOUNDER)} /> : tab === "instant" ? <AdminInstant canWrite={canWrite} /> : tab === "assisted" ? <AdminAssisted /> : tab === "interviews" ? <AdminInterviews /> : tab === "placements" ? <AdminPlacements canWrite={canWrite} /> : tab === "overview" ? <Summary /> : <List key={tab} tab={tab} canWrite={canWrite} />}
    </div>
  );
}
function Summary() {
  const { data, error, reload } = useTalentLoad<Overview>("admin/overview");
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Skeletons />;
  const k: [string, number][] = [["Professionals", data.professionals], ["Approved employers", data.employers], ["Employers waiting", data.pendingEmployers], ["Live jobs", data.liveVacancies], ["Jobs waiting", data.vacanciesWaiting], ["Applications", data.applications], ["Open reports", data.openReports]];
  return <><div className={s.kpis}>{k.map(([l, v]) => <div key={l} className={`${s.card} ${s.kpi}`}><b>{v}</b><span className={s.meta}>{l}</span></div>)}</div><section className={s.card}><h2 className={s.h2}>Feature flags</h2><div className={s.chips}>{Object.entries(data.flags).map(([f, on]) => <span key={f} className={`${s.chip} ${on ? s.ok : ""}`}>{f}: {on ? "on" : "off"}</span>)}</div></section></>;
}
function List({ tab, canWrite }: { tab: ListTab; canWrite: boolean }) {
  const [status, setStatus] = useState(STATUS[tab][0]);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { data, error, reload } = useTalentLoad<{ total: number; pageSize: number; items: Row[] }>(`admin/${tab}?${new URLSearchParams({ status, q, page: String(page) })}`);
  const decide = (r: Row, to: string, label: string) => {
    const note = window.prompt(`${label}: reason (kept in the audit trail, at least 5 characters)`);
    if (!note) return;
    talentSend(`admin/${tab}/${r.id}/${tab === "reports" ? "resolve" : "review"}`, { status: to, note })
      .then(() => { setMsg({ ok: true, text: "Saved." }); reload(); })
      .catch((e) => setMsg({ ok: false, text: talentError(e) }));
  };
  return (
    <>
      <div className={s.form}>
        <Field label="Status"><select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>{STATUS[tab].map((x) => <option key={x} value={x}>{word(x)}</option>)}</select></Field>
        {tab !== "reports" && <Field label="Search"><input value={q} maxLength={80} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></Field>}
      </div>
      {msg && <p className={`${s.msg} ${msg.ok ? s.good : s.bad}`} role="status">{msg.text}</p>}
      {error ? <ErrorNote error={error} retry={reload} /> : !data ? <Skeletons /> : !data.items.length ? <Empty>Nothing here.</Empty> : (
        <div className={s.grid}>
          {data.items.map((r) => (
            <article key={r.id} className={s.card}>
              <h3>{r.displayName ?? r.title ?? r.fullName ?? `${r.targetType}: ${word(r.reason ?? "")}`}</h3>
              <p className={s.meta}>{[r.employer?.displayName, r.type && word(r.type), r.category, r.city, r.visibility && word(r.visibility), r.salaryMinPaise && rupees(r.salaryMinPaise), r.contactName, r.contactPhone, r.addressLine, r.registrationNumber, r.targetId].filter(Boolean).join(" · ")}</p>
              {r.description && <details><summary className={s.meta}>Advert</summary><p className={s.pre}>{r.description}</p></details>}
              {r.details && <p className={s.pre}>{r.details}</p>}
              {!!r.flags?.length && <ul className={s.meta}>{r.flags.map((f) => <li key={f.code}>{f.label}</li>)}</ul>}
              {(r.reviewNote || r.statusReason || r.resolutionNote) && <p className={s.msg}>{r.reviewNote ?? r.statusReason ?? r.resolutionNote}</p>}
              {canWrite && <div className={s.row}>{(DECISIONS[tab][r.status] ?? []).map(([to, label]) => <button key={to} type="button" className={s.btn} onClick={() => decide(r, to, label)}>{label}</button>)}</div>}
            </article>
          ))}
        </div>
      )}
      {data && <Pager page={page} total={data.total} pageSize={data.pageSize} onPage={setPage} />}
    </>
  );
}
