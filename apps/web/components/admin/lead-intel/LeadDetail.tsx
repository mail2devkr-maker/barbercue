"use client";

import { useState, type FormEvent } from "react";
import {
  LEAD_BUSINESS_CATEGORIES, LEAD_INTENT_LEVELS, LEAD_OUTCOMES, LEAD_OWNER_STATUSES, LEAD_ROLES, LEAD_SCORE_DIMENSIONS, LEAD_STATUSES,
  type LeadBand, type LeadBusinessCategory, type LeadConfidence, type LeadIntentLevel, type LeadMeDto, type LeadNeed, type LeadOutcome, type LeadOwnerStatus, type LeadRole, type LeadScorePart, type LeadStatus,
} from "@barbercue/shared";
import ui from "../../owner/owner.module.css";
import c from "../commerce/admin-commerce.module.css";
import s from "./lead-intel.module.css";
import { Band, Card, Loading, Problem, btn, btnBad, btnMain, call, day, sourceLabel, useAction, useLead, when } from "./lead-ui";
import { useEmployees } from "./LeadsTab";

export interface SignalDto {
  id: string;
  source: string;
  url: string | null;
  text: string;
  role: LeadRole;
  level: LeadIntentLevel;
  needs: LeadNeed[];
  reasons: string[];
  classifier: string;
  needsReview: boolean;
  status: string;
  postedAt: string | null;
  collectedAt: string;
  businessName: string | null;
  city: string | null;
  prospect?: { id: string; name: string } | null;
}
interface Detail {
  id: string; name: string; category: LeadBusinessCategory; status: LeadStatus; rejectReason: string | null; ownerName: string | null; ownerDesignation: string | null; ownerStatus: LeadOwnerStatus; ownerProof: string | null;
  phone: string | null; otherPhones: string[]; email: string | null; website: string | null; socials: string[]; addressLine: string | null; locality: string | null; city: string | null; state: string | null; postalCode: string | null; lat: number | null; lng: number | null; distanceKm: number | null;
  branches: number | null; operatingStatus: string; onlineBooking: boolean | null; existingSoftware: string | null; notes: string | null; confidence: LeadConfidence; dataConfidence: number; score: number; possibleMax: number; band: LeadBand; fit: number; scoreParts: LeadScorePart[]; scoreVersion: number; intentLevel: LeadIntentLevel; firstSeenAt: string; lastSeenAt: string; mergedIntoId: string | null;
  area: { name: string } | null; analysis: string[]; pitch: string; features: Array<{ need: string; problem: string; feature: string; available: boolean }>;
  evidence: Array<{ id: string; source: string; url: string | null; license: string | null; collectedAt: string; confidence: number | null }>;
  signals: SignalDto[]; feedback: Array<{ id: string; outcome: LeadOutcome; note: string | null; origin: string; createdAt: string }>; inbound: Array<{ id: string; source: string; createdAt: string; consentText: string }>;
  duplicates: Array<{ id: string; reason: string; other: { id: string; name: string } }>; mergedFrom: Array<{ id: string; name: string }>; events: Array<{ id: string; type: string; summary: string; createdAt: string }>;
  crmLead: { id: string; status: string; employeeProfile: { fullName: string } } | null; salon: { id: string; name: string } | null;
}
interface PlaceMatch {
  placeId: string;
  name: string | null;
  businessStatus: string | null;
  phone: string | null;
  address: string | null;
  rating: number | null;
  reviews: number | null;
  mapsUrl: string | null;
}
const CONFIDENCE: Array<[keyof LeadConfidence, string]> = [["existence", "The business exists"], ["location", "Its place"], ["contact", "Its contact details"], ["owner", "Who owns it"], ["decisionMaker", "We can reach who decides"], ["need", "It has a need"], ["interest", "It is interested in FastQue"]];
const link = (u: string) => <a href={u} target="_blank" rel="noopener noreferrer nofollow">{u.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)}</a>;

export function Post({ x, children }: { x: SignalDto; children?: React.ReactNode }) {
  return (
    <li className={s.item}>
      <p className={s.quote}>{x.text}</p>
      <span className={s.sub}>
        {sourceLabel(x.source)} · {day(x.postedAt ?? x.collectedAt)} · {LEAD_ROLES[x.role]} · {LEAD_INTENT_LEVELS[x.level]}
        {x.status === "DISMISSED" ? " · dismissed" : ""}{x.needsReview ? " · please check" : ""}
      </span>
      <span className={s.sub}>Why: {x.reasons.join("; ") || "no clear reason"} ({x.classifier.startsWith("ai:") ? "IRISH AI" : x.classifier === "form" ? "form" : "language rules"})</span>
      <div className={ui.rowWrap}>{x.url && <a className={btn} href={x.url} target="_blank" rel="noopener noreferrer nofollow">Open the post</a>}{children}</div>
    </li>
  );
}

export function LeadDetail({ id, me, onBack, onOpen }: { id: string; me: LeadMeDto; onBack: () => void; onOpen: (id: string) => void }) {
  const { data: p, error, load } = useLead<Detail>(`leads/${id}`);
  const act = useAction();
  const people = useEmployees(me.can.manage);
  const [person, setPerson] = useState("");
  const [reason, setReason] = useState("");
  const [eraseReason, setEraseReason] = useState("");
  const [places, setPlaces] = useState<PlaceMatch[] | null>(null);
  if (error) return <><button type="button" className={btn} onClick={onBack}>← All leads</button><Problem text={error} /></>;
  if (!p) return <Loading />;
  const edit = me.can.manage && p.status !== "MERGED";
  const go = (f: () => Promise<unknown>, text: string) =>
    act.run(async () => {
      await f();
      await load();
      return text;
    });
  const bulk = (body: Record<string, unknown>, text: string) =>
    act.run(async () => {
      const r = await call<{ done: number; problems: string[] }>("leads/bulk", { ...body, ids: [id] });
      await load();
      return r.done ? [text, ...r.problems].join(" ") : r.problems.join(" ") || "Nothing changed.";
    });
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {};
    const now: Record<string, string | null> = { ownerName: p.ownerName, ownerDesignation: p.ownerDesignation, ownerStatus: p.ownerStatus, ownerProof: p.ownerProof, phone: p.phone, email: p.email, existingSoftware: p.existingSoftware, branches: p.branches == null ? null : String(p.branches), notes: p.notes };
    // Only what was changed is sent: a changed field is protected from automatic updates.
    for (const [k, before] of Object.entries(now)) {
      const v = String(d.get(k) ?? "").trim();
      if (v !== (before ?? "")) body[k] = v === "" ? null : k === "branches" ? Number(v) : v;
    }
    if (body.ownerStatus === "VERIFIED_OWNER") body.ownerProof = String(d.get("ownerProof") ?? "").trim();
    if (!Object.keys(body).length) return act.setMessage({ ok: true, text: "Nothing was changed." });
    void go(() => call(`leads/${id}`, body, "PUT"), "Saved.");
  };

  return (
    <div className={ui.grid}>
      <div className={ui.rowWrap}><button type="button" className={btn} onClick={onBack}>← All leads</button></div>
      <Card title={p.name} action={<span className={ui.rowWrap}><span className={s.score}>{p.score}/100</span><Band band={p.band} /></span>}>
        <p className={ui.hint}>{LEAD_BUSINESS_CATEGORIES[p.category]} · {LEAD_STATUSES[p.status]}{p.rejectReason ? `: ${p.rejectReason}` : ""} · found {day(p.firstSeenAt)}, last seen {day(p.lastSeenAt)}</p>
        {p.mergedIntoId && <p className={s.warn}>This lead was merged into another one. <button type="button" className={btn} onClick={() => onOpen(p.mergedIntoId!)}>Open that lead</button> {me.can.manage && <button type="button" className={btn} disabled={act.busy} onClick={() => void go(() => call(`leads/${id}/undo-merge`), "The two leads are separate again.")}>Undo the merge</button>}</p>}
        {p.salon && <p className={s.warn}>Already on FastQue as {p.salon.name}. Do not approach as a new salon.</p>}
        {p.crmLead && <p className={s.note}>With {p.crmLead.employeeProfile.fullName} in the CRM ({p.crmLead.status.toLowerCase().replace(/_/g, " ")}).</p>}
        {act.view}
        {edit && (
          <div className={s.bulk}>
            {["NEW", "REVIEWED", "IN_CRM"].includes(p.status) && <>
              <select aria-label="Salesperson" value={person} onChange={(e) => setPerson(e.target.value)}><option value="">Choose a salesperson</option>{people.map((x) => <option key={x.id} value={x.id}>{x.fullName}</option>)}</select>
              <button type="button" className={btnMain} disabled={act.busy || !person} onClick={() => void bulk({ action: "assign", employeeId: person }, "Given to sales.")}>{p.crmLead ? "Change salesperson" : "Give to sales"}</button>
            </>}
            {p.status === "NEW" && <button type="button" className={btn} disabled={act.busy} onClick={() => void bulk({ action: "review" }, "Marked as reviewed.")}>Mark reviewed</button>}
            {["NEW", "REVIEWED"].includes(p.status) && <>
              <input aria-label="Reason for rejecting" placeholder="Reason for rejecting" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
              <button type="button" className={btnBad} disabled={act.busy || !reason.trim()} onClick={() => void bulk({ action: "reject", reason: reason.trim() }, "Rejected.")}>Reject</button>
            </>}
            {p.status === "REJECTED" && <button type="button" className={btn} disabled={act.busy} onClick={() => void bulk({ action: "reopen" }, "Opened again.")}>Open again</button>}
          </div>
        )}
      </Card>

      <div className={s.two}>
        <Card title="What we know">
          <dl className={s.facts}>
            <div><dt>Owner</dt><dd>{p.ownerName ?? "Not known"}{p.ownerDesignation ? `, ${p.ownerDesignation}` : ""}<span className={s.sub}>{LEAD_OWNER_STATUSES[p.ownerStatus]}{p.ownerProof ? `: ${p.ownerProof}` : ""}</span></dd></div>
            <div><dt>Phone</dt><dd>{p.phone ? <a href={`tel:${p.phone}`}>{p.phone}</a> : "Not known"}{p.otherPhones.map((x) => <span key={x} className={s.sub}>{x}</span>)}</dd></div>
            <div><dt>Email</dt><dd>{p.email ?? "Not known"}</dd></div>
            <div><dt>Website</dt><dd>{p.website ? link(p.website) : "None listed"}</dd></div>
            <div><dt>Social pages</dt><dd>{p.socials.length ? p.socials.map((u) => <span key={u} className={s.sub}>{link(u)}</span>) : "None listed"}</dd></div>
            <div><dt>Address</dt><dd>{[p.addressLine, p.locality, p.city, p.state, p.postalCode].filter(Boolean).join(", ") || "Not known"}{p.lat != null && <span className={s.sub}><a href={`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`} target="_blank" rel="noopener noreferrer">Open in Maps</a>{p.distanceKm != null ? ` · ${p.distanceKm.toFixed(1)} km from ${p.area?.name ?? "the centre"}` : ""}</span>}</dd></div>
            <div><dt>Branches</dt><dd>{p.branches ?? "Not known"}</dd></div>
            <div><dt>Open for business</dt><dd>{{ OPEN: "Yes", CLOSED: "Closed", TEMP_CLOSED: "Closed for now" }[p.operatingStatus] ?? "Not known"}</dd></div>
            <div><dt>Online booking</dt><dd>{p.onlineBooking == null ? "Not checked" : p.onlineBooking ? "Yes" : "Not found on its website"}</dd></div>
            <div><dt>Software in use</dt><dd>{p.existingSoftware ?? "Not known"}</dd></div>
          </dl>
          {p.notes && <p className={s.quote}>{p.notes}</p>}
        </Card>
        <Card title="Summary and how to open the talk">
          <ul>{p.analysis.map((x) => <li key={x}>{x}</li>)}</ul>
          <p className={s.note}><strong>Suggested opening: </strong>{p.pitch}</p>
          {p.features.map((x) => <p key={x.need} className={ui.hint}>{x.problem}: {x.available ? <strong>{x.feature}</strong> : <>FastQue does not offer this today. Do not promise it.</>}</p>)}
        </Card>
        <Card title="Why this score">
          {p.scoreParts.map((x) => (
            <div key={x.dimension} className={s.part}>
              <span>{LEAD_SCORE_DIMENSIONS[x.dimension]}</span><strong>{x.known ? `${x.points}/${x.max}` : `not known (0/${x.max})`}</strong>
              <div className={s.bar}><span style={{ width: `${x.max ? (x.points / x.max) * 100 : 0}%` }} /></div>
              <small>{x.why}</small>
            </div>
          ))}
          <p className={ui.hint}>Could reach {p.possibleMax} once the unknown facts are known. Scoring version {p.scoreVersion}. Contact fit {p.fit}/100 is separate: it says how easy the salon is to approach, not whether it is interested.</p>
        </Card>
        <Card title="How sure we are">
          {CONFIDENCE.map(([k, label]) => (
            <div key={k} className={s.part}><span>{label}</span><strong>{p.confidence[k] ?? 0}%</strong><div className={s.bar}><span style={{ width: `${p.confidence[k] ?? 0}%` }} /></div></div>
          ))}
        </Card>
      </div>

      <Card title="Posts and requests">
        {p.inbound.map((x) => <p key={x.id} className={s.note}>{sourceLabel(x.source)}, {when(x.createdAt)}. Agreed to: “{x.consentText}”</p>)}
        {p.signals.length ? <ul className={s.list}>{p.signals.map((x) => <Post key={x.id} x={x}>{edit && x.status === "OPEN" && x.level !== "CONFIRMED" && <button type="button" className={btn} disabled={act.busy} onClick={() => void go(() => call(`signals/${x.id}/dismiss`), "Dismissed.")}>Not useful</button>}</Post>)}</ul> : <p className={ui.hint}>No public post or request is linked to this salon yet.</p>}
      </Card>
      <Card title="Where the facts come from" action={me.can.manage ? <button type="button" className={btn} disabled={act.busy} onClick={() => void act.run(async () => { setPlaces((await call<{ matches: PlaceMatch[] }>(`leads/${id}/google-check`)).matches); })}>Check on Google (paid)</button> : undefined}>
        <ul className={s.list}>{p.evidence.map((x) => <li key={x.id} className={s.item}>{sourceLabel(x.source)}{x.url && <> · <a href={x.url} target="_blank" rel="noopener noreferrer nofollow">source</a></>}<span className={s.sub}>Collected {when(x.collectedAt)}{x.confidence != null ? ` · source is ${Math.round(x.confidence * 100)}% sure` : ""}{x.license ? ` · ${x.license}` : ""}</span></li>)}</ul>
        {places && <div className={s.note}><p>Live from Google, not saved:</p>{places.length ? places.map((x) => <p key={x.placeId}>{x.name}, {x.address}. {x.phone ?? "No phone"}. {x.businessStatus?.toLowerCase().replace(/_/g, " ")}{x.rating ? `, rated ${x.rating} by ${x.reviews}` : ""} {x.mapsUrl && <a href={x.mapsUrl} target="_blank" rel="noopener noreferrer">Google Maps</a>}</p>) : <p>No match.</p>}</div>}
        {p.duplicates.map((d) => <p key={d.id} className={s.warn}>May be the same as <button type="button" className={s.nameBtn} onClick={() => onOpen(d.other.id)}>{d.other.name}</button> ({d.reason}). Decide under Duplicates.</p>)}
        {p.mergedFrom.map((m) => <p key={m.id} className={ui.hint}>Includes the merged lead “{m.name}”. {me.can.manage && <button type="button" className={btn} disabled={act.busy} onClick={() => void go(() => call(`leads/${m.id}/undo-merge`), "The two leads are separate again.")}>Undo</button>}</p>)}
      </Card>

      {edit && (
        <Card title="Correct or verify">
          <form key={`${p.id}:${p.score}:${p.ownerStatus}:${p.phone}`} className={c.form} onSubmit={save}>
            <label className={c.field}>Owner name<input name="ownerName" maxLength={120} defaultValue={p.ownerName ?? ""} /></label>
            <label className={c.field}>Role<input name="ownerDesignation" maxLength={80} defaultValue={p.ownerDesignation ?? ""} /></label>
            <label className={c.field}>Owner status<select name="ownerStatus" defaultValue={p.ownerStatus}>{Object.entries(LEAD_OWNER_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className={c.field}>How it was verified<input name="ownerProof" maxLength={300} defaultValue={p.ownerProof ?? ""} placeholder="Needed for “Verified owner”" /></label>
            <label className={c.field}>Phone<input name="phone" maxLength={20} defaultValue={p.phone ?? ""} /></label>
            <label className={c.field}>Email<input name="email" type="email" maxLength={254} defaultValue={p.email ?? ""} /></label>
            <label className={c.field}>Software in use<input name="existingSoftware" maxLength={120} defaultValue={p.existingSoftware ?? ""} /></label>
            <label className={c.field}>Branches<input name="branches" type="number" min={1} max={5000} defaultValue={p.branches ?? ""} /></label>
            <label className={c.field}>Notes<textarea name="notes" maxLength={2000} rows={3} defaultValue={p.notes ?? ""} /></label>
            <button type="submit" className={btnMain} disabled={act.busy}>Save</button>
          </form>
          <form className={c.form} onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); const el = e.currentTarget; void go(() => call(`leads/${id}/feedback`, { outcome: d.get("outcome"), note: String(d.get("note") ?? "") }).then(() => el.reset()), "Thank you. The result was saved."); }}>
            <label className={c.field}>What happened?<select name="outcome" required defaultValue=""><option value="" disabled>Choose a result</option>{Object.entries(LEAD_OUTCOMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className={c.field}>Note<input name="note" maxLength={500} /></label>
            <button type="submit" className={btn} disabled={act.busy}>Save result</button>
          </form>
        </Card>
      )}
      <Card title="History">
        {p.feedback.map((x) => <p key={x.id} className={ui.hint}>{when(x.createdAt)}: {LEAD_OUTCOMES[x.outcome]}{x.note ? `, ${x.note}` : ""} {x.origin === "CRM" ? "(from the CRM)" : ""}</p>)}
        {p.events.map((x) => <p key={x.id} className={ui.hint}>{when(x.createdAt)}: {x.summary}</p>)}
        {!p.events.length && !p.feedback.length && <p className={ui.hint}>Nothing yet.</p>}
      </Card>
      {me.can.configure && p.status !== "MERGED" && (
        <Card title="Delete on request">
          <p className={ui.hint}>For an owner who asks FastQue to forget them. This deletes the lead for good, and the agent will not find it again. A CRM lead has to be closed in the CRM.</p>
          <form className={ui.rowWrap} onSubmit={(e) => { e.preventDefault(); if (window.confirm(`Delete “${p.name}” and everything about it? This cannot be undone.`)) void act.run(async () => { await call(`leads/${id}/erase`, { reason: eraseReason.trim() }); onBack(); }); }}>
            <input className={c.input} aria-label="Who asked, and how" placeholder="Who asked, and how" maxLength={300} required value={eraseReason} onChange={(e) => setEraseReason(e.target.value)} />
            <button type="submit" className={btnBad} disabled={act.busy || !eraseReason.trim()}>Delete for good</button>
          </form>
        </Card>
      )}
    </div>
  );
}
