"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { RECRUIT_PROFESSIONS, RECRUIT_PROFESSION_LABEL } from "@barbercue/shared";
import { connectErrorText, whenLabel } from "../../../lib/connect";
import { recruitApi, recruitmentEnabled, rupeesFromPaise, type RecruitAgreementDto, type RecruitJobDto, type RecruitProfileDto } from "../../../lib/connect-recruitment";
import s from "../connect.module.css";

const TABS = [["schedule", "My shifts & offers"], ["requests", "Requests"], ["profile", "Profile & visibility"], ["saved", "Saved jobs"], ["salons", "Hiring salons"], ["insights", "Insights"]] as const;

interface Schedule {
  agreements: RecruitAgreementDto[];
  pendingOffers: { id: string; conversationId: string; kind: string; status: string; salonName: string; line: string; expiresAt: string | null; yourMove: boolean }[];
  interviews: { id: string; conversationId: string; status: string; modeLabel?: string; mode: string; startsAt: string; durationMinutes: number; location: string | null; salonName: string }[];
}

/** /account/recruitment: the professional's side of Connect Recruitment. Same account as bookings. */
export function ProHub() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = params.get("tab") ?? "schedule";
  if (!recruitmentEnabled()) return <div className={`${s.root} ${s.page}`}><p className={s.muted}>Work and jobs are not available yet.</p></div>;
  return (
    <div className={`${s.root} ${s.page}`} style={{ maxWidth: 1000 }}>
      <div className={s.between}>
        <h1 className={s.h1}>Work & jobs</h1>
        <Link className={`${s.btn} ${s.small}`} href="/jobs">Find jobs</Link>
      </div>
      <nav className={s.tabs} aria-label="Sections">
        {TABS.map(([id, label]) => <button key={id} type="button" className={s.tab} aria-pressed={tab === id} onClick={() => router.replace(`/account/recruitment?tab=${id}`)}>{label}</button>)}
      </nav>
      {tab === "profile" ? <ProfileTab /> : tab === "requests" ? <RequestsTab /> : tab === "saved" ? <SavedTab /> : tab === "salons" ? <SalonsTab /> : tab === "insights" ? <InsightsTab /> : <ScheduleTab />}
    </div>
  );
}

function ScheduleTab() {
  const [d, setD] = useState<Schedule | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    recruitApi<Schedule>("me/schedule").then(setD).catch((e) => setErr(connectErrorText(e)));
  }, []);
  if (err) return <p className={s.bannerError}>{err}</p>;
  if (!d) return <div className={s.skeleton} />;
  const upcoming = d.agreements.filter((a) => a.status === "CONFIRMED");
  const past = d.agreements.filter((a) => a.status !== "CONFIRMED");
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <section className={s.card}>
        <b>Offers waiting</b>
        {d.pendingOffers.length ? d.pendingOffers.map((o) => (
          <Link key={o.id} href={`/account/messages?c=${o.conversationId}`} className={s.item}>
            <span className={s.between}><span className={s.itemTitle}>{o.salonName}</span>{o.yourMove && <span className={`${s.badge} ${s.high}`}>your move</span>}</span>
            <span className={s.muted}>{o.line}{o.expiresAt ? ` · expires ${whenLabel(o.expiresAt)}` : ""}</span>
          </Link>
        )) : <span className={s.muted}>No pending offers.</span>}
      </section>
      <section className={s.card}>
        <b>Upcoming (calendar)</b>
        {[...upcoming.map((a) => ({ at: a.startsAt, key: a.id, node: <><b>{a.salonName}</b> · {a.line}</>, conv: a.conversationId })), ...d.interviews.map((i) => ({ at: i.startsAt, key: i.id, node: <><b>Interview · {i.salonName}</b> · {i.mode.replace("_", " ").toLowerCase()} · {i.status.toLowerCase()}</>, conv: i.conversationId }))]
          .sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""))
          .map((x) => <Link key={x.key} className={s.item} href={`/account/messages?c=${x.conv}`}><span className={s.muted}>{x.at ? whenLabel(x.at) : "Date to be agreed"}</span><span>{x.node}</span></Link>)}
        {!upcoming.length && !d.interviews.length && <span className={s.muted}>Nothing booked yet.</span>}
      </section>
      {!!past.length && (
        <section className={s.card}>
          <b>History</b>
          {past.map((a) => <Link key={a.id} className={s.item} href={`/account/messages?c=${a.conversationId}`}><span>{a.salonName} · {a.line}</span><span className={s.muted}>{a.status.toLowerCase()}{a.paymentConfirmedAt ? " · paid" : a.status === "COMPLETED" ? " · payment pending" : ""}</span></Link>)}
        </section>
      )}
    </div>
  );
}

function RequestsTab() {
  const [rows, setRows] = useState<{ id: string; purpose: string; message: string | null; status: string; createdAt: string; salon: { name: string; city: string | null; verified: boolean } }[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();
  const load = useCallback(() => void recruitApi<typeof rows>("me/requests").then(setRows).catch((e) => setMsg(connectErrorText(e))), []);
  useEffect(load, [load]);
  const decide = async (id: string, decision: string) => {
    try {
      const r = await recruitApi<{ conversationId: string | null }>(`me/requests/${id}/decision`, "POST", { decision });
      if (r.conversationId) router.push(`/account/messages?c=${r.conversationId}`);
      else load();
    } catch (e) {
      setMsg(connectErrorText(e));
    }
  };
  return (
    <section className={s.card}>
      <b>Connection requests from salons</b>
      <span className={s.muted}>Salons cannot message you until you accept. Ignoring is silent; blocking stops all future requests and messages from that salon.</span>
      {msg && <p className={s.bannerError}>{msg}</p>}
      {rows?.length === 0 && <span className={s.muted}>No requests.</span>}
      {rows?.map((r) => (
        <div key={r.id} className={s.card}>
          <div className={s.between}><b>{r.salon.name}{r.salon.verified ? " ✓" : ""}</b><span className={s.muted}>{whenLabel(r.createdAt)}</span></div>
          <span className={s.muted}>{r.purpose === "OFFER_SHIFT" ? "Wants to offer you a shift" : r.purpose === "INVITE_TO_APPLY" ? "Invites you to apply" : "Wants to connect"}{r.salon.city ? ` · ${r.salon.city}` : ""}</span>
          {r.message && <p className={s.body}>“{r.message}”</p>}
          <div className={s.row}>
            <button className={`${s.btn} ${s.small}`} onClick={() => void decide(r.id, "ACCEPT")}>Accept</button>
            <button className={`${s.ghost} ${s.small}`} onClick={() => void decide(r.id, "DECLINE")}>Decline</button>
            {r.status !== "IGNORED" && <button className={`${s.ghost} ${s.small}`} onClick={() => void decide(r.id, "IGNORE")}>Ignore</button>}
            <button className={`${s.ghost} ${s.small}`} onClick={() => window.confirm(`Block ${r.salon.name}?`) && void decide(r.id, "BLOCK")}>Block</button>
          </div>
        </div>
      ))}
    </section>
  );
}

function ProfileTab() {
  const [p, setP] = useState<RecruitProfileDto | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState({ displayName: "", profession: "HAIR_STYLIST", headline: "", skills: "", experienceYears: 0, city: "", locality: "", expectedPay: "", expectedPayUnit: "DAY", openToFullTime: false, openToPartTime: true, discoverable: false, sharePhoneWithConnections: false, portfolioUrl: "" });
  useEffect(() => {
    void recruitApi<{ profile: RecruitProfileDto | null }>("me/profile").then((r) => {
      setLoaded(true);
      if (!r.profile) return;
      const x = r.profile;
      setP(x);
      setForm({ displayName: x.displayName, profession: x.profession, headline: x.headline ?? "", skills: x.skills.join(", "), experienceYears: x.experienceYears, city: x.city, locality: x.locality ?? "", expectedPay: x.expectedPayPaise ? String(x.expectedPayPaise / 100) : "", expectedPayUnit: x.expectedPayUnit ?? "DAY", openToFullTime: x.openToFullTime, openToPartTime: x.openToPartTime, discoverable: !!x.discoverable, sharePhoneWithConnections: !!x.sharePhoneWithConnections, portfolioUrl: x.portfolioUrl ?? "" });
    }).catch((e) => setMsg(connectErrorText(e)));
  }, []);
  const set = (k: keyof typeof form, v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    setMsg(null);
    try {
      const r = await recruitApi<{ profile: RecruitProfileDto }>("me/profile", "PUT", {
        displayName: form.displayName, profession: form.profession, headline: form.headline || undefined, skills: form.skills.split(",").map((x) => x.trim()).filter(Boolean),
        experienceYears: Number(form.experienceYears) || 0, city: form.city, locality: form.locality || undefined,
        expectedPayPaise: form.expectedPay ? Math.round(Number(form.expectedPay) * 100) : undefined, expectedPayUnit: form.expectedPay ? form.expectedPayUnit : undefined,
        openToFullTime: form.openToFullTime, openToPartTime: form.openToPartTime, discoverable: form.discoverable, sharePhoneWithConnections: form.sharePhoneWithConnections, portfolioUrl: form.portfolioUrl || undefined,
      });
      setP(r.profile);
      setMsg("Saved.");
    } catch (e) {
      setMsg(connectErrorText(e));
    }
  };
  const availability = async (a: string) => {
    try {
      const r = await recruitApi<{ profile: RecruitProfileDto }>("me/availability", "PUT", { availability: a });
      setP(r.profile);
    } catch (e) {
      setMsg(connectErrorText(e));
    }
  };
  if (!loaded) return <div className={s.skeleton} />;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {msg && <p className={s.banner} role="status">{msg}</p>}
      {p && (
        <section className={s.card} aria-label="Availability">
          <b>Availability</b>
          <div className={s.row}>{p.badges.map((b) => <span key={b.kind} className={`${s.badge} ${b.kind === "UNAVAILABLE" ? "" : s.ok}`}>{b.kind === "NEXT_SHIFT" && b.at ? `Next shift ${whenLabel(b.at)}` : b.label}</span>)}</div>
          <div className={s.row}>
            {[["AVAILABLE_NOW", "Available now"], ["TODAY", "Today"], ["TOMORROW", "Tomorrow"], ["THIS_WEEKEND", "This weekend"], ["UNAVAILABLE", "Unavailable"]].map(([k, l]) => (
              <button key={k} className={s.chip} aria-pressed={p.availability === k} onClick={() => void availability(k)}>{l}</button>
            ))}
          </div>
          <span className={s.muted}>“Available now” lasts four hours; “Today” and “Tomorrow” end with the day.</span>
        </section>
      )}
      <form className={s.card} onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <b>Work profile</b>
        <div className={s.row}>
          <label className={s.field} style={{ flex: "1 1 180px" }}>Name<input className={s.input} required maxLength={80} value={form.displayName} onChange={(e) => set("displayName", e.target.value)} /></label>
          <label className={s.field} style={{ flex: "1 1 160px" }}>Profession<select className={s.input} value={form.profession} onChange={(e) => set("profession", e.target.value)}>{RECRUIT_PROFESSIONS.map((x) => <option key={x} value={x}>{RECRUIT_PROFESSION_LABEL[x]}</option>)}</select></label>
          <label className={s.field} style={{ flex: "0 1 110px" }}>Experience (yrs)<input className={s.input} type="number" min={0} max={50} value={form.experienceYears} onChange={(e) => set("experienceYears", e.target.value)} /></label>
        </div>
        <label className={s.field}>Headline<input className={s.input} maxLength={140} value={form.headline} onChange={(e) => set("headline", e.target.value)} placeholder="e.g. Colour specialist, bridal makeup" /></label>
        <label className={s.field}>Skills (comma separated)<input className={s.input} value={form.skills} onChange={(e) => set("skills", e.target.value)} /></label>
        <div className={s.row}>
          <label className={s.field} style={{ flex: "1 1 140px" }}>City<input className={s.input} required maxLength={80} value={form.city} onChange={(e) => set("city", e.target.value)} /></label>
          <label className={s.field} style={{ flex: "1 1 140px" }}>Locality<input className={s.input} maxLength={80} value={form.locality} onChange={(e) => set("locality", e.target.value)} /></label>
          <label className={s.field} style={{ flex: "1 1 110px" }}>Expected pay ₹<input className={s.input} type="number" min={0} value={form.expectedPay} onChange={(e) => set("expectedPay", e.target.value)} /></label>
          <label className={s.field} style={{ flex: "0 1 110px" }}>Per<select className={s.input} value={form.expectedPayUnit} onChange={(e) => set("expectedPayUnit", e.target.value)}><option value="HOUR">hour</option><option value="DAY">day</option><option value="SHIFT">shift</option><option value="MONTH">month</option></select></label>
        </div>
        <label className={s.field}>Portfolio link<input className={s.input} type="url" maxLength={300} value={form.portfolioUrl} onChange={(e) => set("portfolioUrl", e.target.value)} placeholder="https://" /></label>
        <label className={s.row}><input type="checkbox" checked={form.openToPartTime} onChange={(e) => set("openToPartTime", e.target.checked)} /> Open to part-time and shifts</label>
        <label className={s.row}><input type="checkbox" checked={form.openToFullTime} onChange={(e) => set("openToFullTime", e.target.checked)} /> Open to full-time</label>
        <b>Privacy</b>
        <label className={s.row}><input type="checkbox" checked={form.discoverable} onChange={(e) => set("discoverable", e.target.checked)} /> Let salons find me and send connection requests</label>
        <label className={s.row}><input type="checkbox" checked={form.sharePhoneWithConnections} onChange={(e) => set("sharePhoneWithConnections", e.target.checked)} /> Show my phone number to salons I am in conversation with</label>
        <span className={s.muted}>Both are off unless you turn them on. Salons you have messaged can always see your name, profession and the profile fields above.</span>
        <button className={s.btn} type="submit">Save profile</button>
      </form>
    </div>
  );
}

function SavedTab() {
  const [jobs, setJobs] = useState<RecruitJobDto[] | null>(null);
  useEffect(() => void recruitApi<RecruitJobDto[]>("me/saved").then(setJobs).catch(() => setJobs([])), []);
  return (
    <section className={s.card}>
      <b>Saved jobs</b>
      {jobs?.length === 0 && <span className={s.muted}>No saved jobs.</span>}
      {jobs?.map((j) => <Link key={j.id} className={s.item} href={`/jobs/${j.id}`}><span className={s.itemTitle}>{j.title}</span><span className={s.muted}>{j.salon?.name} · {rupeesFromPaise(j.payMinPaise)}–{rupeesFromPaise(j.payMaxPaise)} · {j.status.toLowerCase()}</span></Link>)}
    </section>
  );
}

function SalonsTab() {
  const [rows, setRows] = useState<{ id: string; name: string; city: string | null; locality: string | null; openJobs: number; following: boolean }[] | null>(null);
  const [city, setCity] = useState("");
  const load = useCallback(() => void recruitApi<typeof rows>(`me/hiring-salons${city ? `?city=${encodeURIComponent(city)}` : ""}`).then(setRows).catch(() => setRows([])), [city]);
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);
  return (
    <section className={s.card}>
      <div className={s.between}><b>Salons hiring now</b><input className={s.input} style={{ maxWidth: 200 }} placeholder="City" value={city} onChange={(e) => setCity(e.target.value)} aria-label="City" /></div>
      {rows?.length === 0 && <span className={s.muted}>No salons with open jobs here yet.</span>}
      {rows?.map((r) => (
        <div key={r.id} className={s.between}>
          <span><b>{r.name}</b> <span className={s.muted}>{[r.locality, r.city].filter(Boolean).join(", ")} · {r.openJobs} open job{r.openJobs > 1 ? "s" : ""}</span></span>
          <button className={`${s.ghost} ${s.small}`} aria-pressed={r.following} onClick={() => void recruitApi(`me/follows/${r.id}`, r.following ? "DELETE" : "POST").then(load)}>{r.following ? "Following" : "Follow"}</button>
        </div>
      ))}
    </section>
  );
}

function InsightsTab() {
  const [a, setA] = useState<Record<string, number> | null>(null);
  useEffect(() => void recruitApi<Record<string, number>>("me/analytics").then(setA).catch(() => undefined), []);
  if (!a) return <div className={s.skeleton} />;
  const L: [string, string][] = [["profileViews", "Profile views by salons"], ["invitations", "Connection requests received"], ["connections", "Salon conversations"], ["pendingOffers", "Pending offers"], ["confirmed", "Confirmed upcoming"], ["completed", "Completed"], ["upcomingInterviews", "Upcoming interviews"]];
  return (
    <div className={s.stats}>
      {L.map(([k, l]) => <div key={k} className={s.stat}><span className={s.muted}>{l}</span><span className={s.statValue}>{a[k] ?? 0}</span></div>)}
    </div>
  );
}
