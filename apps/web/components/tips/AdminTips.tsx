"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  Role,
  TIP_CHANNELS,
  TIP_CHANNEL_LABEL,
  TIP_PAYMENT_STATUSES,
  TIP_SETTLEMENT_LABEL,
  TIP_SETTLEMENT_STATUSES,
  TIP_STATUS_LABEL,
  formatTip,
  rupeesToPaise,
  type TipAdminOverviewDto,
  type TipChannel,
  type TipDestinationStatus,
  type TipDisputeReason,
  type TipMethod,
  type TipPaymentStatus,
  type TipPlatformConfigInput,
  type TipSettlementStatus,
} from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import ui from "../owner/owner.module.css";
import { Badge, Banner, Btn, Card, Dialog, EmptyState, Field, Kpi, PageHead, Skeleton, Tabs } from "../owner/parts";
import { DISPUTE_REASONS, DISPUTE_STATUS, type MyDispute } from "./MyTipsGiven";
import { Sums } from "./OwnerTips";
import { DESTINATION_LABEL, STATUS_TONE } from "./StaffTips";
import s from "./tips.module.css";
import { download, send, useAction, useLoad, when } from "./use-load";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "transactions", label: "Tips" },
  { id: "accounts", label: "Staff accounts" },
  { id: "problems", label: "Alerts & questions" },
  { id: "adjustments", label: "Corrections" },
  { id: "salons", label: "Salons" },
  { id: "settings", label: "Settings" },
  { id: "audit", label: "Audit" },
] as const;
type TabId = (typeof TABS)[number]["id"];

interface AdminRow {
  id: string; orderId: string; reference: string; createdAt: string; confirmedAt: string | null; salonName: string; staffName: string; services: string[]; channel: TipChannel; method: TipMethod;
  amountPaise: number; netPaise: number; billPaise: number; paymentStatus: TipPaymentStatus; settlementStatus: TipSettlementStatus; paymentReference: string | null; transferId: string | null; utr: string | null;
  settlementError: string | null; failureReason: string | null; account: string;
  adjustments: Array<{ id: string; kind: string; amountPaise: number; reason: string; status: string }>; refunds: Array<{ id: string; amountPaise: number; processed: boolean }>;
}
interface AccountRow { id: string; staffName: string; salonName: string; version: number; status: TipDestinationStatus; holderName: string; vpaMasked: string; providerAccountId: string | null; submittedBy: string; confirmedByStaff: boolean; sharedWithOthers: boolean; tipsOn: boolean; createdAt: string }

/** Admin → Digital Tips. The server checks every permission again; this page only hides what a role cannot do. */
export function AdminTips() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();
  const roles = user?.roles ?? [];
  const admin = roles.includes(Role.PLATFORM_ADMIN);
  const decide = admin || roles.includes(Role.CO_FOUNDER);
  const wanted = params.get("tab");
  const tab = TABS.find((t) => t.id === wanted)?.id ?? "overview";
  const go = (t: TabId) => router.replace(`${pathname}${t === "overview" ? "" : `?tab=${t}`}`);
  return (
    <main className={ui.grid} aria-label="Digital tips">
      <PageHead eyebrow="Finance" title="Digital Tips" sub="Tips from customers to salon staff. FastQue takes no share. Records are never edited: every correction is a new entry that two people agree on." />
      <Tabs label="Digital tips sections" tabs={TABS.filter((t) => decide || t.id !== "accounts")} value={tab} onChange={go} />
      {tab === "overview" && <Overview admin={admin} />}
      {tab === "transactions" && <Transactions admin={admin} decide={decide} />}
      {tab === "accounts" && decide && <Accounts admin={admin} />}
      {tab === "problems" && <Problems decide={decide} />}
      {tab === "adjustments" && <Adjustments decide={decide} me={user?.id ?? ""} />}
      {tab === "salons" && <Salons admin={admin} />}
      {tab === "settings" && <Settings admin={admin} />}
      {tab === "audit" && <Audit />}
    </main>
  );
}

function Loaded<T>({ load, children }: { load: { data: T | null; error: string | null }; children: (d: T) => ReactNode }) {
  if (load.error) return <Banner tone="error">{load.error}</Banner>;
  if (!load.data) return <Skeleton height={220} />;
  return <>{children(load.data)}</>;
}

function Overview({ admin }: { admin: boolean }) {
  const [range, setRange] = useState({ from: "", to: "" });
  const load = useLoad<TipAdminOverviewDto>(`admin/tips/overview?${new URLSearchParams(Object.entries(range).filter(([, v]) => v))}`);
  const { busy, note, run } = useAction();
  return (
    <>
      <div className={ui.rowWrap} style={{ alignItems: "end" }}>
        <Field label="From" htmlFor="at-from"><input id="at-from" type="date" className={ui.input} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
        <Field label="To" htmlFor="at-to"><input id="at-to" type="date" className={ui.input} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
        {admin && <Btn icon="refresh" disabled={busy} onClick={() => void run(async () => { const r = await apiFetch<{ checked: number; problems: number }>("admin/tips/reconcile", { method: "POST" }); load.reload(); if (r.problems) throw new Error(); }, "Everything adds up.").then((ok) => ok || load.reload())}>{busy ? "Checking…" : "Check payments now"}</Btn>}
      </div>
      {note && <Banner tone={note.tone === "ok" ? "ok" : "warn"}>{note.tone === "ok" ? note.text : "The check found something to look at, or could not run. See Alerts & questions."}</Banner>}
      <Loaded load={load}>
        {(d) => (
          <>
            {d.testMode && <Banner tone="warn">Test mode. No real money moves.</Banner>}
            <div className={`${ui.grid} ${ui.kpiGrid}`}>
              <Kpi label="Confirmed tips" icon="rupee" tone="ok" value={formatTip(d.confirmed.paise)} foot={`${d.confirmed.count} tips · average ${formatTip(d.averagePaise)}`} />
              <Kpi label="Salons taking tips" icon="store" value={d.salonsEnabled} foot={`${d.salonsAllowed} opened by FastQue`} />
              <Kpi label="Staff ready" icon="team" value={d.staffActive} foot={`${d.staffVerified} verified accounts`} />
              <Kpi label="Accounts to check" icon="alert" tone={d.destinationsWaiting ? "warn" : undefined} value={d.destinationsWaiting} />
              <Kpi label="Visits with a tip" icon="trend" value={d.adoptionPercent === null ? "—" : `${d.adoptionPercent}%`} foot={`${d.tippedVisits} of ${d.eligibleVisits} visits`} />
              <Kpi label="Payment success" icon="check" value={d.successPercent === null ? "—" : `${d.successPercent}%`} foot={`${d.transactions} payments · ${d.failed} failed`} />
              <Kpi label="On the way to staff" icon="clock" value={formatTip(d.pendingSettlement.paise)} foot={`${d.pendingSettlement.count} tips`} />
              <Kpi label="Could not be sent" icon="alert" tone={d.failedSettlement.count ? "warn" : undefined} value={formatTip(d.failedSettlement.paise)} foot={`${d.failedSettlement.count} tips`} />
              <Kpi label="Returned to customers" icon="refresh" value={formatTip(d.refunded.paise)} foot={`Reversed ${formatTip(d.reversed.paise)}`} />
              <Kpi label="Direct UPI, not verified" icon="info" value={formatTip(d.unverified.paise)} foot={`${d.unverified.count}, not in the totals`} />
              <Kpi label="Provider fees FastQue paid" icon="receipt" value={formatTip(d.providerFeesPaise)} />
              <Kpi label="Invoice QR opened" icon="qr" value={d.qrLinksOpened} foot={`of ${d.qrLinksIssued} made`} />
              <Kpi label="Open questions" icon="chat" value={d.openDisputes} foot={`${d.openAlerts} alerts`} tone={d.openDisputes + d.openAlerts ? "warn" : undefined} />
              <Kpi label="Last check" icon="clock" value={d.lastReconciliation ? `${d.lastReconciliation.problems} problems` : "—"} foot={d.lastReconciliation ? when(d.lastReconciliation.at) : "Not run yet"} />
            </div>
            <div className={`${ui.grid} ${ui.twoCol}`}>
              <Sums title="How customers tipped" rows={d.byChannel.map((r) => ({ name: TIP_CHANNEL_LABEL[r.channel], ...r }))} />
              <Sums title="By city" rows={d.byCity.map((r) => ({ name: r.city, ...r }))} />
              <Sums title="By salon" rows={d.bySalon.map((r) => ({ name: r.salonName, ...r }))} />
            </div>
          </>
        )}
      </Loaded>
    </>
  );
}

function Transactions({ admin, decide }: { admin: boolean; decide: boolean }) {
  const [f, setF] = useState({ q: "", status: "", settlement: "", channel: "", from: "", to: "" });
  const [cursors, setCursors] = useState<string[]>([]);
  const [open, setOpen] = useState<AdminRow | null>(null);
  const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v.trim()));
  if (cursors.length) q.set("cursor", cursors[cursors.length - 1]);
  const load = useLoad<{ items: AdminRow[]; nextCursor: string | null }>(`admin/tips/transactions?${q}`);
  const { busy, note, run } = useAction();
  const set = (patch: Partial<typeof f>) => { setF({ ...f, ...patch }); setCursors([]); };
  const select = (id: string, label: string, key: "status" | "settlement" | "channel", options: Array<[string, string]>) => (
    <Field label={label} htmlFor={id}><select id={id} className={ui.select} value={f[key]} onChange={(e) => set({ [key]: e.target.value })}><option value="">All</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
  );
  return (
    <Card title="Tips" action={decide && <Btn small icon="download" disabled={busy} onClick={() => void run(() => download(`admin/tips/transactions.csv?${q}`, "fastque-tips.csv"))}>CSV</Btn>}>
      <div className={ui.rowWrap} style={{ alignItems: "end", marginBottom: 12 }}>
        <Field label="Search" htmlFor="at-q"><input id="at-q" className={ui.input} placeholder="Reference, staff, salon, payment" maxLength={60} value={f.q} onChange={(e) => set({ q: e.target.value })} /></Field>
        {select("at-st", "Payment", "status", TIP_PAYMENT_STATUSES.map((x) => [x, TIP_STATUS_LABEL[x].en]))}
        {select("at-se", "Bank transfer", "settlement", TIP_SETTLEMENT_STATUSES.map((x) => [x, TIP_SETTLEMENT_LABEL[x].en]))}
        {select("at-ch", "Came from", "channel", TIP_CHANNELS.map((x) => [x, TIP_CHANNEL_LABEL[x]]))}
        <Field label="From" htmlFor="att-from"><input id="att-from" type="date" className={ui.input} value={f.from} onChange={(e) => set({ from: e.target.value })} /></Field>
        <Field label="To" htmlFor="att-to"><input id="att-to" type="date" className={ui.input} value={f.to} onChange={(e) => set({ to: e.target.value })} /></Field>
      </div>
      {note && <Banner tone={note.tone}>{note.text}</Banner>}
      <Loaded load={load}>
        {(d) => d.items.length === 0 ? <EmptyState title="No tips found" /> : (
          <>
            <div className={ui.tableWrap}>
              <table className={ui.table}>
                <thead><tr><th>Date</th><th>Reference</th><th>Salon</th><th>Staff</th><th className={ui.num}>Tip</th><th>Payment</th><th>Bank transfer</th><th /></tr></thead>
                <tbody>
                  {d.items.map((r) => (
                    <tr key={r.id}>
                      <td>{when(r.confirmedAt ?? r.createdAt)}</td><td>{r.reference}<div><small>{TIP_CHANNEL_LABEL[r.channel]}</small></div></td><td>{r.salonName}</td><td>{r.staffName}</td>
                      <td className={ui.num}>{formatTip(r.amountPaise)}</td>
                      <td><Badge tone={STATUS_TONE[r.paymentStatus]}>{TIP_STATUS_LABEL[r.paymentStatus].en}</Badge></td>
                      <td><Badge tone={r.settlementStatus === "FAILED" ? "bad" : STATUS_TONE[r.settlementStatus]}>{TIP_SETTLEMENT_LABEL[r.settlementStatus].en}</Badge></td>
                      <td><Btn small onClick={() => setOpen(r)} aria-label={`Open ${r.reference}`}>Open</Btn></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={`${ui.rowWrap} ${ui.mt12}`}>
              {cursors.length > 0 && <Btn small onClick={() => setCursors(cursors.slice(0, -1))}>Newer</Btn>}
              {d.nextCursor && <Btn small onClick={() => setCursors([...cursors, d.nextCursor!])}>Older</Btn>}
            </div>
          </>
        )}
      </Loaded>
      {open && <TipDialog r={open} admin={admin} decide={decide} onClose={() => setOpen(null)} onChanged={() => { load.reload(); setOpen(null); }} />}
    </Card>
  );
}

function TipDialog({ r, admin, decide, onClose, onChanged }: { r: AdminRow; admin: boolean; decide: boolean; onClose: () => void; onChanged: () => void }) {
  const [mode, setMode] = useState<"refund" | "bill" | "chargeback" | "correction" | "retry" | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const act = useAction();
  const paise = amount.trim() ? rupeesToPaise(amount.trim().replace(/^-/, "")) : null;
  const minus = mode === "chargeback" || amount.trim().startsWith("-");
  const submit = () =>
    void act.run(() => {
      const text = note.trim();
      if (mode === "refund" || mode === "bill") return send("POST", mode === "refund" ? `admin/tips/allocations/${r.id}/refund` : `admin/tips/orders/${r.orderId}/refund-bill`, { ...(paise ? { amountPaise: paise } : {}), ...(text ? { note: text } : {}) });
      if (mode === "retry") return send("POST", `admin/tips/allocations/${r.id}/retry-settlement`, { note: text });
      return send("POST", `admin/tips/allocations/${r.id}/adjustments`, { kind: mode === "chargeback" ? "CHARGEBACK" : "CORRECTION", amountPaise: (minus ? -1 : 1) * (paise ?? 0), reason: text });
    }).then((ok) => ok && onChanged());
  const facts: Array<[string, string | null]> = [
    ["Salon", r.salonName], ["Staff", `${r.staffName} · ${r.services.join(", ")}`], ["Counts as earned", formatTip(r.netPaise)], ["Bill in the same payment", r.billPaise ? formatTip(r.billPaise) : null],
    ["Account", r.account], ["Payment", r.paymentReference], ["Transfer", r.transferId], ["UTR", r.utr], ["Payment problem", r.failureReason], ["Transfer problem", r.settlementError],
  ];
  return (
    <Dialog title={`${r.reference} · ${formatTip(r.amountPaise)}`} onClose={onClose}>
      <dl className={ui.kv}>{facts.filter(([, v]) => v).map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd style={{ overflowWrap: "anywhere" }}>{v}</dd></div>)}</dl>
      {r.refunds.map((x) => <p key={x.id} className={ui.hint}>Refund {formatTip(x.amountPaise)}: {x.processed ? "done" : "waiting in FastQue Pay"}</p>)}
      {r.adjustments.map((x) => <p key={x.id} className={ui.hint}>{x.kind} {formatTip(Math.abs(x.amountPaise))}{x.amountPaise < 0 ? " less" : " more"}: {x.reason} ({x.status.toLowerCase()})</p>)}
      {decide && r.confirmedAt && (
        <div className={ui.rowWrap}>
          <Btn small onClick={() => setMode("refund")}>Return the tip</Btn>
          {r.billPaise > 0 && <Btn small onClick={() => setMode("bill")}>Return the bill</Btn>}
          <Btn small onClick={() => setMode("chargeback")}>Bank chargeback</Btn>
          <Btn small onClick={() => setMode("correction")}>Correction</Btn>
          {admin && r.settlementStatus === "FAILED" && <Btn small variant="primary" onClick={() => setMode("retry")}>Send again</Btn>}
        </div>
      )}
      {mode && (
        <div className={ui.stackSm}>
          {mode !== "retry" && <Field label={mode === "refund" || mode === "bill" ? "Amount (₹), empty for everything left" : mode === "correction" ? "Amount (₹), with a minus to take off" : "Amount to take off (₹)"} htmlFor="td-amount"><input id="td-amount" className={ui.input} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>}
          <Field label="Reason" htmlFor="td-note" hint={mode === "retry" ? "It can only go to this person's own verified account." : mode === "refund" || mode === "bill" ? "Another administrator approves it under Payments → Refund approvals." : "Another administrator must approve it."}><input id="td-note" className={ui.input} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <Btn variant="primary" disabled={act.busy || (mode === "retry" ? note.trim().length < 3 : mode === "chargeback" || mode === "correction" ? !paise || note.trim().length < 5 : !!amount.trim() && !paise)} onClick={submit}>Send</Btn>
        </div>
      )}
      {act.note && <Banner tone={act.note.tone}>{act.note.text}</Banner>}
    </Dialog>
  );
}

function Accounts({ admin }: { admin: boolean }) {
  const load = useLoad<AccountRow[]>("admin/tips/destinations");
  const [pick, setPick] = useState<{ row: AccountRow; action: "VERIFY" | "REJECT" | "REQUIRE_VERIFICATION" | "DISABLE" } | null>(null);
  const [note, setNote] = useState("");
  const [provider, setProvider] = useState("");
  const act = useAction();
  const start = (row: AccountRow, action: NonNullable<typeof pick>["action"]) => { setNote(""); setProvider(row.providerAccountId ?? ""); setPick({ row, action }); };
  return (
    <Card title="Staff accounts" sub="Check that the account belongs to the person before verifying it. UPI IDs are masked for everyone.">
      <Loaded load={load}>
        {(rows) => rows.length === 0 ? <EmptyState title="No accounts yet" /> : (
          <ul className={ui.list}>
            {rows.map((r) => (
              <li key={r.id} className={ui.listRow} style={{ flexWrap: "wrap" }}>
                <div className={ui.listMain}>
                  <div className={ui.listTitle}>{r.staffName} · {r.salonName}</div>
                  <div className={ui.listSub}>{r.holderName} · {r.vpaMasked} · version {r.version} · {when(r.createdAt)}</div>
                  <div className={ui.listSub}>{[r.submittedBy === "OWNER" ? "entered by the salon" : "entered by the staff member", !r.confirmedByStaff && "not confirmed by the staff member yet", !r.tipsOn && "tips off", r.providerAccountId ? `provider ${r.providerAccountId}` : "direct UPI only"].filter(Boolean).join(" · ")}</div>
                  {r.sharedWithOthers && <Badge tone="bad">Same UPI ID used by someone else</Badge>}
                </div>
                <Badge tone={DESTINATION_LABEL[r.status].tone}>{r.status === "PENDING" ? "To check" : DESTINATION_LABEL[r.status].text}</Badge>
                {admin && (
                  <div className={ui.rowWrap}>
                    {r.confirmedByStaff && <Btn small variant={r.status === "VERIFIED" ? "quiet" : "primary"} onClick={() => start(r, "VERIFY")}>{r.status === "VERIFIED" ? "Provider account" : "Verify"}</Btn>}
                    {r.status === "VERIFIED" ? <><Btn small variant="quiet" onClick={() => start(r, "REQUIRE_VERIFICATION")}>Check again</Btn><Btn small variant="danger" onClick={() => start(r, "DISABLE")}>Switch off</Btn></> : <Btn small variant="danger" onClick={() => start(r, "REJECT")}>Reject</Btn>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      {pick && (
        <Dialog title={`${pick.row.staffName}: ${pick.action === "VERIFY" ? "verify account" : pick.action === "REJECT" ? "reject account" : pick.action === "DISABLE" ? "switch account off" : "ask for a new check"}`} onClose={() => setPick(null)}>
          <p>{pick.row.holderName} · {pick.row.vpaMasked}</p>
          {pick.action === "VERIFY" && <Field label="Provider account ID (acc_…)" htmlFor="ac-prov" hint="From the payment provider, after it has approved this person. Leave empty for direct UPI only."><input id="ac-prov" className={ui.input} value={provider} onChange={(e) => setProvider(e.target.value)} /></Field>}
          <Field label={pick.action === "VERIFY" ? "Note (optional)" : "Reason, shown to the staff member"} htmlFor="ac-note"><input id="ac-note" className={ui.input} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          {act.note && <Banner tone={act.note.tone}>{act.note.text}</Banner>}
          <div className={ui.dialogActions}>
            <Btn variant="quiet" onClick={() => setPick(null)}>Cancel</Btn>
            <Btn variant="primary" disabled={act.busy || (pick.action !== "VERIFY" && !note.trim())} onClick={() => void act.run(() => send("POST", `admin/tips/destinations/${pick.row.id}/decision`, { action: pick.action, ...(note.trim() ? { note: note.trim() } : {}), ...(pick.action === "VERIFY" && provider.trim() ? { providerAccountId: provider.trim() } : {}) })).then((ok) => { if (ok) { setPick(null); load.reload(); } })}>Confirm</Btn>
          </div>
        </Dialog>
      )}
    </Card>
  );
}

interface AlertRow { id: string; kind: string; detail: string; createdAt: string }
interface DisputeRow { id: string; reference: string; salonName: string; staffName: string; amountPaise: number; raisedBy: string; reason: TipDisputeReason; details: string | null; status: MyDispute["status"]; answer: string | null; createdAt: string }

function Problems({ decide }: { decide: boolean }) {
  const alerts = useLoad<AlertRow[]>("admin/tips/alerts");
  const [all, setAll] = useState(false);
  const disputes = useLoad<DisputeRow[]>(`admin/tips/disputes${all ? "?all=true" : ""}`);
  const [answer, setAnswer] = useState<{ kind: "alert" | "dispute"; id: string; title: string } | null>(null);
  const [text, setText] = useState("");
  const act = useAction();
  const open = (a: NonNullable<typeof answer>) => { setText(""); setAnswer(a); };
  const save = (status?: "IN_REVIEW" | "RESOLVED" | "REJECTED") =>
    void act.run(() => (answer!.kind === "alert" ? send("POST", `admin/tips/alerts/${answer!.id}/resolve`, { note: text.trim() }) : send("POST", `admin/tips/disputes/${answer!.id}/decision`, { status, note: text.trim() }))).then((ok) => { if (ok) { setAnswer(null); alerts.reload(); disputes.reload(); } });
  return (
    <>
      <Card title="Alerts" sub="Unusual patterns, failed transfers and sums that do not match. An alert never stops or moves a tip by itself.">
        <Loaded load={alerts}>
          {(rows) => rows.length === 0 ? <EmptyState title="Nothing to look at" /> : (
            <ul className={ui.list}>{rows.map((a) => (
              <li key={a.id} className={ui.listRow}><div className={ui.listMain}><div className={ui.listTitle}>{a.kind.toLowerCase().replace(/_/g, " ")}</div><div className={ui.listSub} style={{ overflowWrap: "anywhere" }}>{a.detail} · {when(a.createdAt)}</div></div>{decide && <Btn small onClick={() => open({ kind: "alert", id: a.id, title: "Close this alert" })}>Close</Btn>}</li>
            ))}</ul>
          )}
        </Loaded>
      </Card>
      <Card title="Questions from customers and staff" action={<label className={s.check}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Show closed</label>}>
        <Loaded load={disputes}>
          {(rows) => rows.length === 0 ? <EmptyState title="No open questions" /> : (
            <ul className={ui.list}>{rows.map((d) => (
              <li key={d.id} className={ui.listRow}><div className={ui.listMain}><div className={ui.listTitle}>{DISPUTE_REASONS[d.reason].en} · {d.reference} · {formatTip(d.amountPaise)}</div><div className={ui.listSub}>{d.staffName}, {d.salonName} · from the {d.raisedBy.toLowerCase()} · {when(d.createdAt)}</div>{d.details && <div>{d.details}</div>}{d.answer && <div className={ui.listSub}>Answer: {d.answer}</div>}</div><Badge>{DISPUTE_STATUS[d.status].en}</Badge>{decide && (d.status === "OPEN" || d.status === "IN_REVIEW") && <Btn small onClick={() => open({ kind: "dispute", id: d.id, title: `Answer ${d.reference}` })}>Answer</Btn>}</li>
            ))}</ul>
          )}
        </Loaded>
      </Card>
      {answer && (
        <Dialog title={answer.title} onClose={() => setAnswer(null)}>
          <Field label={answer.kind === "alert" ? "What was done" : "Answer, shown to the person who asked"} htmlFor="pr-text"><textarea id="pr-text" className={ui.input} rows={3} maxLength={answer.kind === "alert" ? 300 : 500} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          {act.note && <Banner tone={act.note.tone}>{act.note.text}</Banner>}
          <div className={ui.dialogActions}>
            {answer.kind === "alert" ? <Btn variant="primary" disabled={act.busy || text.trim().length < 3} onClick={() => save()}>Close alert</Btn> : <>
              <Btn disabled={act.busy || !text.trim()} onClick={() => save("IN_REVIEW")}>Still checking</Btn>
              <Btn variant="danger" disabled={act.busy || !text.trim()} onClick={() => save("REJECTED")}>Close without change</Btn>
              <Btn variant="primary" disabled={act.busy || !text.trim()} onClick={() => save("RESOLVED")}>Solved</Btn>
            </>}
          </div>
        </Dialog>
      )}
    </>
  );
}

function Adjustments({ decide, me }: { decide: boolean; me: string }) {
  const load = useLoad<Array<{ id: string; reference: string; staffName: string; kind: string; amountPaise: number; reason: string; status: string; requestedById: string; createdAt: string }>>("admin/tips/adjustments");
  const act = useAction();
  const answer = (id: string, approve: boolean) => void act.run(() => send("POST", `admin/tips/adjustments/${id}/decision`, { approve }), approve ? "Approved. A new entry was written." : "Refused.").then((ok) => ok && load.reload());
  return (
    <Card title="Corrections" sub="Start one from a tip. Whoever asked for it cannot approve it.">
      {act.note && <Banner tone={act.note.tone}>{act.note.text}</Banner>}
      <Loaded load={load}>
        {(rows) => rows.length === 0 ? <EmptyState title="No corrections" /> : (
          <ul className={ui.list}>{rows.map((a) => (
            <li key={a.id} className={ui.listRow}><div className={ui.listMain}><div className={ui.listTitle}>{a.kind === "CHARGEBACK" ? "Bank chargeback" : "Correction"} {a.amountPaise < 0 ? "−" : "+"}{formatTip(Math.abs(a.amountPaise))} · {a.reference}</div><div className={ui.listSub}>{a.staffName} · {a.reason} · {when(a.createdAt)}</div></div>
              {a.status !== "REQUESTED" ? <Badge tone={a.status === "APPROVED" ? "ok" : "neutral"}>{a.status === "APPROVED" ? "Approved" : "Refused"}</Badge> : decide && a.requestedById !== me ? <div className={ui.rowWrap}><Btn small variant="primary" disabled={act.busy} onClick={() => answer(a.id, true)}>Approve</Btn><Btn small variant="danger" disabled={act.busy} onClick={() => answer(a.id, false)}>Refuse</Btn></div> : <Badge tone="warn">Waiting for someone else</Badge>}
            </li>
          ))}</ul>
        )}
      </Loaded>
    </Card>
  );
}

function Salons({ admin }: { admin: boolean }) {
  const [q, setQ] = useState("");
  const load = useLoad<Array<{ id: string; name: string; city: string; allowed: boolean; enabled: boolean }>>(`admin/tips/salons${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`);
  const act = useAction();
  return (
    <Card title="Salons" sub="Open tips salon by salon. The owner then switches them on.">
      <Field label="Find a salon" htmlFor="as-q"><input id="as-q" className={ui.input} maxLength={60} value={q} onChange={(e) => setQ(e.target.value)} /></Field>
      {act.note && <Banner tone={act.note.tone}>{act.note.text}</Banner>}
      <Loaded load={load}>
        {(rows) => rows.length === 0 ? <EmptyState title={q ? "No salon found" : "No salon is open for tips yet"}>{q ? null : "Type a name to find one."}</EmptyState> : (
          <ul className={ui.list}>{rows.map((r) => (
            <li key={r.id} className={ui.listRow}><div className={ui.listMain}><div className={ui.listTitle} translate="no">{r.name}</div><div className={ui.listSub}>{r.city} · {r.enabled ? "switched on by the owner" : "not switched on by the owner"}</div></div>
              {admin ? <Btn small variant={r.allowed ? "danger" : "primary"} disabled={act.busy} onClick={() => void act.run(() => send("PUT", `admin/tips/salons/${r.id}`, { allowed: !r.allowed }), r.allowed ? "Tips are closed for this salon." : "Tips are open for this salon.").then((ok) => ok && load.reload())}>{r.allowed ? "Close" : "Open"}</Btn> : <Badge tone={r.allowed ? "ok" : "neutral"}>{r.allowed ? "Open" : "Closed"}</Badge>}
            </li>
          ))}</ul>
        )}
      </Loaded>
    </Card>
  );
}

function Settings({ admin }: { admin: boolean }) {
  const load = useLoad<TipPlatformConfigInput>("admin/tips/config");
  return <Loaded load={load}>{(d) => <SettingsForm key={JSON.stringify(d)} d={d} admin={admin} onSaved={load.reload} />}</Loaded>;
}
const SWITCHES: Array<[keyof TipPlatformConfigInput, string]> = [
  ["enabled", "Digital tips are on"],
  ["providerEnabled", "Tips paid through FastQue Pay (checked and sent to the staff member)"],
  ["directUpiEnabled", "Direct UPI tips (FastQue cannot check them; shown as not verified)"],
  ["combinedCheckoutEnabled", "Bill and tip in one payment"],
];
function SettingsForm({ d, admin, onSaved }: { d: TipPlatformConfigInput; admin: boolean; onSaved: () => void }) {
  const [on, setOn] = useState(d);
  const [t, setT] = useState({ min: String(d.minPaise / 100), max: String(d.maxPaise / 100), suggested: d.suggestedPaise.map((p) => p / 100).join(", "), days: String(d.tipWindowDays) });
  const act = useAction();
  const save = () =>
    void act.run(() => send("PUT", "admin/tips/config", { enabled: on.enabled, providerEnabled: on.providerEnabled, directUpiEnabled: on.directUpiEnabled, combinedCheckoutEnabled: on.combinedCheckoutEnabled, minPaise: rupeesToPaise(t.min) ?? 0, maxPaise: rupeesToPaise(t.max) ?? 0, suggestedPaise: t.suggested.split(",").map((x) => rupeesToPaise(x) ?? 0), tipWindowDays: Number(t.days) }), "Saved.").then((ok) => ok && onSaved());
  const text = (id: keyof typeof t, label: string) => <Field label={label} htmlFor={`cf-${id}`}><input id={`cf-${id}`} className={ui.input} disabled={!admin} value={t[id]} onChange={(e) => setT({ ...t, [id]: e.target.value })} /></Field>;
  return (
    <Card title="Platform settings" sub="Every change is written to the audit trail.">
      {SWITCHES.map(([k, label]) => <label key={k} className={s.check}><input type="checkbox" disabled={!admin} checked={on[k] as boolean} onChange={(e) => setOn({ ...on, [k]: e.target.checked })} />{label}</label>)}
      <div className={ui.rowWrap} style={{ alignItems: "end" }}>{text("min", "Smallest tip per person (₹)")}{text("max", "Largest tip per person (₹)")}{text("suggested", "Suggested amounts (₹)")}{text("days", "Days after a visit")}</div>
      {act.note && <Banner tone={act.note.tone}>{act.note.text}</Banner>}
      {admin && <Btn variant="primary" disabled={act.busy} onClick={save}>Save</Btn>}
    </Card>
  );
}

function Audit() {
  const load = useLoad<Array<{ id: string; action: string; actorUserId: string | null; entityId: string | null; metadata: unknown; createdAt: string }>>("admin/tips/audit");
  return (
    <Card title="Audit" sub="The newest 200 changes. This list cannot be edited.">
      <Loaded load={load}>
        {(rows) => rows.length === 0 ? <EmptyState title="Nothing yet" /> : (
          <div className={ui.tableWrap}><table className={ui.table}><thead><tr><th>When</th><th>What</th><th>Who</th><th>Details</th></tr></thead><tbody>
            {rows.map((r) => <tr key={r.id}><td>{when(r.createdAt)}</td><td>{r.action.toLowerCase().replace(/_/g, " ")}</td><td>{r.actorUserId?.slice(0, 8) ?? "system"}</td><td style={{ overflowWrap: "anywhere" }}><small>{r.metadata ? JSON.stringify(r.metadata) : ""}</small></td></tr>)}
          </tbody></table></div>
        )}
      </Loaded>
    </Card>
  );
}
