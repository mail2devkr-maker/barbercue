"use client";

import { QRCodeCanvas } from "qrcode.react";
import { useEffect, useRef, useState } from "react";
import {
  TIP_CHANNEL_LABEL,
  TIP_PAYMENT_STATUSES,
  TIP_SETTLEMENT_LABEL,
  TIP_STATUS_LABEL,
  formatTip,
  rupeesToPaise,
  type TipCashDto,
  type TipDestinationDto,
  type TipDestinationInput,
  type TipMoneyRow,
  type TipStaffAccountDto,
  type TipStaffDashboardDto,
  type TipStaffRowDto,
} from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { useTipWords } from "../../lib/tips";
import { BarChart } from "../owner/charts";
import ui from "../owner/owner.module.css";
import { Badge, Banner, Btn, Card, EmptyState, Field, Kpi, PageHead, Skeleton, Tabs, type BadgeTone } from "../owner/parts";
import { DISPUTE_REASONS, DISPUTE_STATUS, DisputeForm, type MyDispute } from "./MyTipsGiven";
import s from "./tips.module.css";
import { download, send, useAction, useLoad, when } from "./use-load";

type Tab = "earnings" | "history" | "account" | "cash";
const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: "earnings", label: "Earnings" },
  { id: "history", label: "All tips" },
  { id: "account", label: "Payment account" },
  { id: "cash", label: "Cash notes" },
];
export const STATUS_TONE: Record<string, BadgeTone> = { CONFIRMED: "ok", PARTIALLY_REFUNDED: "info", UNVERIFIED: "warn", PENDING: "warn", FAILED: "bad", REVERSED: "bad", SETTLED: "ok", PROCESSING: "info" };
export const DESTINATION_LABEL: Record<TipDestinationDto["status"] | "NONE", { text: string; tone: BadgeTone }> = {
  NONE: { text: "No account yet", tone: "neutral" },
  PENDING: { text: "FastQue is checking", tone: "warn" },
  VERIFIED: { text: "Verified", tone: "ok" },
  REJECTED: { text: "Not accepted", tone: "bad" },
  DISABLED: { text: "Switched off", tone: "bad" },
  VERIFICATION_REQUIRED: { text: "Needs a new check", tone: "warn" },
};

/** My Tips: only the signed-in staff member's own tips; the server decides whose they are. */
export function StaffTips({ salonId }: { salonId: string }) {
  const [tab, setTab] = useState<Tab>("earnings");
  const base = `tips/staff/${salonId}`;
  return (
    <>
      <PageHead eyebrow="Digital tips" title="My Tips" sub="Tips customers gave you. Only you can see this page." />
      <Tabs label="My Tips sections" tabs={TABS} value={tab} onChange={setTab} />
      <div className={ui.mt16}>
        {tab === "earnings" && <Earnings base={base} onAccount={() => setTab("account")} />}
        {tab === "history" && <History base={base} />}
        {tab === "account" && <Account base={base} />}
        {tab === "cash" && <Cash base={base} />}
      </div>
    </>
  );
}

const money = (r: TipMoneyRow) => formatTip(r.paise);
const tips = (r: TipMoneyRow) => `${r.count} ${r.count === 1 ? "tip" : "tips"}`;
const PERIODS = [{ id: "daily", label: "Daily" }, { id: "weekly", label: "Weekly" }, { id: "monthly", label: "Monthly" }] as const;
export const dayLabel = (iso: string, monthly = false) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", monthly ? { month: "short", year: "2-digit", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" });

function Earnings({ base, onAccount }: { base: string; onAccount: () => void }) {
  const { data: d, error } = useLoad<TipStaffDashboardDto>(`${base}/dashboard`);
  const account = useLoad<TipStaffAccountDto>(`${base}/account`);
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly">("daily");
  if (error) return <Banner tone="error">{error}</Banner>;
  if (!d) return <Skeleton height={260} />;
  const a = account.data;
  const points = d[period];
  return (
    <div className={ui.grid}>
      {a && (!a.enabled || !a.active) && (
        <Banner tone="info">
          {a.active ? "Tips are switched off for you." : "Add your UPI account to receive digital tips."} <Btn small variant="primary" onClick={onAccount}>Open payment account</Btn>
        </Banner>
      )}
      <div className={`${ui.grid} ${ui.kpiGrid}`}>
        <Kpi label="Today" icon="rupee" tone="brand" value={money(d.today)} foot={tips(d.today)} />
        <Kpi label="Yesterday" icon="rupee" value={money(d.yesterday)} foot={tips(d.yesterday)} />
        <Kpi label="This week" icon="calendar" value={money(d.week)} foot={tips(d.week)} />
        <Kpi label="This month" icon="calendar" value={money(d.month)} foot={tips(d.month)} />
        <Kpi label="All time" icon="trend" tone="ok" value={money(d.lifetime)} foot={tips(d.lifetime)} />
        <Kpi label="Customers who tipped" icon="users" value={d.customers} />
        <Kpi label="Average tip" icon="chart" value={formatTip(d.averagePaise)} />
        <Kpi label="Highest tip" icon="star" value={formatTip(d.highestPaise)} />
      </div>
      <Card title="Where your confirmed tips are" sub="Confirmed means the customer's payment reached the payment provider. It is in your account only when it says so.">
        <div className={ui.statGrid}>
          <Stat label="Confirmed" row={d.lifetime} />
          <Stat label="In your account" row={d.settled} />
          <Stat label="On the way to you" row={d.pendingSettlement} />
          <Stat label="Could not be sent yet" row={d.settlementFailed} />
        </div>
      </Card>
      <Card title="Tip trend" action={<Tabs label="Period" tabs={PERIODS} value={period} onChange={setPeriod} />}>
        {points.some((p) => p.paise > 0) ? (
          <BarChart points={points.map((p) => ({ label: dayLabel(p.date, period === "monthly"), value: p.paise / 100 }))} formatValue={(v) => formatTip(Math.round(v * 100))} ariaLabel="Confirmed tips" />
        ) : (
          <EmptyState title="No confirmed tips in this period" />
        )}
      </Card>
      <Card title="Not counted as earnings">
        <div className={ui.statGrid}>
          <Stat label="Customer still paying" row={d.pendingPayments} />
          <Stat label="Payment failed" row={d.failed} />
          <Stat label="Returned or reversed" row={d.reversed} />
          <Stat label="Direct UPI, not verified" row={d.unverified} />
          <Stat label="Cash you noted" row={d.cash} />
        </div>
      </Card>
    </div>
  );
}
function Stat({ label, row }: { label: string; row: TipMoneyRow }) {
  return (
    <div className={ui.stat}>
      <div className={ui.statLabel}>{label}</div>
      <div className={ui.statValue}>{money(row)}</div>
      <div className={ui.cardSub}>{tips(row)}</div>
    </div>
  );
}

function History({ base }: { base: string }) {
  const { pick } = useTipWords();
  const [f, setF] = useState({ from: "", to: "", status: "", q: "" });
  const [items, setItems] = useState<TipStaffRowDto[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const disputes = useLoad<MyDispute[]>("tips/me/disputes");
  const { note, run, busy } = useAction();
  const search = new URLSearchParams(Object.entries(f).filter(([, v]) => v.trim())).toString();
  useEffect(() => {
    let alive = true;
    const t = setTimeout(
      () =>
        void run(async () => {
          const p = await apiFetch<{ items: TipStaffRowDto[]; nextCursor: string | null }>(`${base}/transactions?${search}`);
          if (!alive) return;
          setItems(p.items);
          setNext(p.nextCursor);
        }),
      250,
    );
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [base, search, version, run]);
  const more = () => run(async () => {
    const p = await apiFetch<{ items: TipStaffRowDto[]; nextCursor: string | null }>(`${base}/transactions?${search}&cursor=${next}`);
    setItems((cur) => [...(cur ?? []), ...p.items]);
    setNext(p.nextCursor);
  });
  return (
    <Card
      title="All tips"
      action={
        <div className={ui.rowWrap}>
          <Btn small icon="download" disabled={busy} onClick={() => void run(() => download(`${base}/statement.pdf?${search}`, "my-tips.pdf"))}>PDF statement</Btn>
          <Btn small icon="download" disabled={busy} onClick={() => void run(() => download(`${base}/statement.csv?${search}`, "my-tips.csv"))}>CSV</Btn>
        </div>
      }
    >
      <div className={ui.rowWrap} style={{ marginBottom: 12, alignItems: "end" }}>
        <Field label="From" htmlFor="tip-from"><input id="tip-from" type="date" className={ui.input} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To" htmlFor="tip-to"><input id="tip-to" type="date" className={ui.input} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <Field label="Status" htmlFor="tip-status">
          <select id="tip-status" className={ui.select} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="">All</option>
            {TIP_PAYMENT_STATUSES.map((x) => <option key={x} value={x}>{pick(TIP_STATUS_LABEL[x])}</option>)}
          </select>
        </Field>
        <Field label="Search" htmlFor="tip-q"><input id="tip-q" className={ui.input} placeholder="Reference" maxLength={60} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></Field>
      </div>
      {note && <Banner tone={note.tone}>{note.text}</Banner>}
      {!items && !note && <Skeleton height={160} />}
      {items?.length === 0 && <EmptyState title="No tips found" />}
      <ul className={ui.list}>
        {items?.map((r) => {
          const d = disputes.data?.find((x) => x.allocationId === r.id);
          return (
            <li key={r.id} className={ui.listRow} style={{ display: "block" }} data-testid="tip-row">
              <div className={ui.spaceBetween}>
                <strong>{formatTip(r.amountPaise)}{r.confirmedAt && r.netPaise !== r.amountPaise ? ` (${formatTip(r.netPaise)} counts)` : ""}</strong>
                <span className={ui.rowWrap}>
                  <Badge tone={STATUS_TONE[r.paymentStatus]}>{pick(TIP_STATUS_LABEL[r.paymentStatus])}</Badge>
                  {r.confirmedAt && <Badge tone={r.settlementStatus === "FAILED" ? "bad" : STATUS_TONE[r.settlementStatus]}>{pick(TIP_SETTLEMENT_LABEL[r.settlementStatus])}</Badge>}
                </span>
              </div>
              <div className={ui.listSub} style={{ overflowWrap: "anywhere" }}>{when(r.confirmedAt ?? r.createdAt)} · {r.services.join(", ")} · {r.salonName}</div>
              <div className={ui.listSub} style={{ overflowWrap: "anywhere" }}>
                {[r.reference, TIP_CHANNEL_LABEL[r.channel], r.invoiceNumber, r.bookingId && `Booking ${r.bookingId.slice(0, 8).toUpperCase()}`, r.paymentReference, r.utr && `UTR ${r.utr}`].filter(Boolean).join(" · ")}
              </div>
              {r.customerName && <div className={ui.listSub} translate="no">{r.customerName}</div>}
              {r.message && <p style={{ margin: "6px 0 0" }}>“{r.message}”</p>}
              {r.paymentStatus === "UNVERIFIED" && (
                <div className={ui.rowWrap} style={{ marginTop: 8 }}>
                  <span className={ui.hint}>Did this reach your UPI? Your answer is only a note for you.</span>
                  <Btn small aria-pressed={r.staffAcknowledged === true} variant={r.staffAcknowledged === true ? "primary" : "quiet"} onClick={() => void run(() => send("POST", `${base}/transactions/${r.id}/acknowledge`, { received: true })).then(() => setVersion((v) => v + 1))}>Yes</Btn>
                  <Btn small aria-pressed={r.staffAcknowledged === false} variant={r.staffAcknowledged === false ? "primary" : "quiet"} onClick={() => void run(() => send("POST", `${base}/transactions/${r.id}/acknowledge`, { received: false })).then(() => setVersion((v) => v + 1))}>No</Btn>
                </div>
              )}
              {d && <div className={ui.listSub}>{pick(DISPUTE_REASONS[d.reason])}: {pick(DISPUTE_STATUS[d.status])}{d.answer ? ` · ${d.answer}` : ""}</div>}
              {asking === r.id ? (
                <DisputeForm path={`${base}/transactions/${r.id}/disputes`} onCancel={() => setAsking(null)} onDone={() => { setAsking(null); disputes.reload(); }} />
              ) : (
                (!d || d.status === "RESOLVED" || d.status === "REJECTED") && (r.confirmedAt || r.paymentStatus === "UNVERIFIED") && <Btn small variant="quiet" onClick={() => setAsking(r.id)}>Report a problem</Btn>
              )}
            </li>
          );
        })}
      </ul>
      {next && <Btn disabled={busy} onClick={() => void more()}>Load more</Btn>}
    </Card>
  );
}

function Account({ base }: { base: string }) {
  const { data: a, error, reload } = useLoad<TipStaffAccountDto>(`${base}/account`);
  const { busy, note, run } = useAction();
  const [form, setForm] = useState<TipDestinationInput>({ holderName: "", vpa: "" });
  const [agree, setAgree] = useState(false);
  if (error) return <Banner tone="error">{error}</Banner>;
  if (!a) return <Skeleton height={240} />;
  const act = (fn: () => Promise<unknown>, done: string) => run(fn, done).then((ok) => { if (ok) reload(); return ok; });
  const readQr = (file: File | undefined) => {
    if (!file) return;
    const body = new FormData();
    body.append("image", file);
    void run(async () => setForm(await apiFetch<TipDestinationInput>(`${base}/account/read-qr`, { method: "POST", body })), "We read your QR. Please check the name and UPI ID.");
  };
  const w = a.waiting;
  return (
    <div className={ui.grid}>
      {note && <Banner tone={note.tone}>{note.text}</Banner>}
      <Card title="Receive digital tips">
        {!a.salonEnabled && <Banner tone="info">Your salon does not take digital tips yet. You can still set up your account.</Banner>}
        <label className={s.check}>
          <input type="checkbox" checked={a.enabled} disabled={busy} onChange={(e) => void act(() => send("PUT", `${base}/account`, { enabled: e.target.checked }), e.target.checked ? "You can receive digital tips once your account is verified." : "Digital tips are off for you.")} />
          Customers may tip me through FastQue
        </label>
        <label className={s.check}>
          <input type="checkbox" checked={a.showPhoto} disabled={busy} onChange={(e) => void act(() => send("PUT", `${base}/account`, { enabled: a.enabled, showPhoto: e.target.checked }), "Saved.")} />
          Show my photo on the tipping page
        </label>
        <p className={ui.hint}>FastQue takes no share of your tips. Your salon cannot take or redirect them. You may owe tax on tips; please keep your statements.</p>
      </Card>

      {w?.awaitingStaffConfirmation && (
        <Card title="Your salon entered these details for you">
          <DestinationRow d={w} />
          <p className={ui.hint}>Accept only if this is your own UPI account. Nothing is used until you accept and FastQue has checked it.</p>
          <div className={ui.rowWrap}>
            <Btn variant="primary" disabled={busy} onClick={() => void act(() => send("POST", `${base}/account/destinations/${w.id}/confirm`, { accept: true }), "Thank you. FastQue will check the account now.")}>Yes, this is mine</Btn>
            <Btn variant="danger" disabled={busy} onClick={() => void act(() => send("POST", `${base}/account/destinations/${w.id}/confirm`, { accept: false }), "Refused. These details will not be used.")}>No, refuse</Btn>
          </div>
        </Card>
      )}

      <Card title="Where your tips go">
        {a.active ? <DestinationRow d={a.active} /> : <EmptyState title="No verified account yet" />}
        {w && !w.awaitingStaffConfirmation && <><p className={ui.hint}>{a.active ? "New details. Your old account stays in use until these are checked." : "Waiting for FastQue."}</p><DestinationRow d={w} /></>}
        {a.active && <PersonalQr base={base} />}
      </Card>

      <Card title={a.active ? "Change my UPI account" : "Add my UPI account"} sub="Use an account in your own name. FastQue checks every new account before any tip goes there.">
        <form
          className={ui.stackSm}
          onSubmit={(e) => {
            e.preventDefault();
            void act(() => send("POST", `${base}/account/destinations`, { holderName: form.holderName.trim(), vpa: form.vpa.trim() }), "Sent to FastQue for checking.").then((ok) => {
              if (ok) { setForm({ holderName: "", vpa: "" }); setAgree(false); }
            });
          }}
        >
          <Field label="Picture of your UPI QR (optional)" htmlFor="tip-qr" hint="We only read the name and UPI ID from it. The picture is not kept.">
            <input id="tip-qr" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { readQr(e.target.files?.[0]); e.target.value = ""; }} />
          </Field>
          <Field label="Name on the account" htmlFor="tip-holder"><input id="tip-holder" className={ui.input} autoComplete="name" maxLength={80} required value={form.holderName} onChange={(e) => setForm({ ...form, holderName: e.target.value })} /></Field>
          <Field label="UPI ID" htmlFor="tip-vpa" hint="Never share your UPI PIN or an OTP. FastQue never asks for them."><input id="tip-vpa" className={ui.input} inputMode="email" autoCapitalize="none" autoComplete="off" placeholder="name@bank" maxLength={100} required value={form.vpa} onChange={(e) => setForm({ ...form, vpa: e.target.value })} /></Field>
          <label className={s.check}>
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            This is my own account. FastQue may keep and check these details to send me tips.
          </label>
          <div><Btn type="submit" variant="primary" disabled={busy || !agree || !form.vpa.trim() || !form.holderName.trim()}>Send for checking</Btn></div>
        </form>
      </Card>
      {a.history.length > 0 && <Card title="Earlier accounts">{a.history.map((d) => <DestinationRow key={d.id} d={d} />)}</Card>}
    </div>
  );
}

function DestinationRow({ d }: { d: TipDestinationDto }) {
  const l = DESTINATION_LABEL[d.status];
  return (
    <div className={ui.listRow}>
      <div className={ui.listMain}>
        <div className={ui.listTitle}>{d.holderName}</div>
        <div className={ui.listSub}>{d.vpaMasked} · {when(d.createdAt)}{d.submittedBy === "OWNER" ? " · entered by the salon" : ""}</div>
        {d.reviewNote && <div className={ui.listSub}>{d.reviewNote}</div>}
        {d.status === "VERIFIED" && !d.providerLinked && <div className={ui.listSub}>Direct UPI only. Tips paid through FastQue start when the payment provider has approved this account.</div>}
      </div>
      <Badge tone={l.tone}>{l.text}</Badge>
    </div>
  );
}

function PersonalQr({ base }: { base: string }) {
  const [qr, setQr] = useState<{ upiUri: string; holderName: string; vpaMasked: string } | null>(null);
  const { note, run } = useAction();
  const canvas = useRef<HTMLCanvasElement>(null);
  const picture = () => new Promise<File>((resolve, reject) => canvas.current?.toBlob((b) => (b ? resolve(new File([b], "my-tip-qr.png", { type: "image/png" })) : reject(new Error("no picture")))));
  if (!qr) return <><Btn icon="qr" onClick={() => void run(async () => setQr(await apiFetch(`${base}/account/qr`)))}>Show my personal UPI QR</Btn>{note && <Banner tone={note.tone}>{note.text}</Banner>}</>;
  return (
    <div className={s.stack} style={{ justifyItems: "center", textAlign: "center" }}>
      <div className={s.qr}><QRCodeCanvas ref={canvas} value={qr.upiUri} size={440} level="M" marginSize={2} style={{ width: 220, height: 220 }} title="My UPI QR" /></div>
      <strong>{qr.holderName}</strong>
      <p className={ui.hint}>Payments to this QR go straight to your UPI. FastQue cannot see or check them, so they are not in your totals.</p>
      <div className={ui.rowWrap}>
        <Btn small icon="download" onClick={() => void run(async () => { const f = await picture(); const u = URL.createObjectURL(f); const a = document.createElement("a"); a.href = u; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); })}>Download</Btn>
        {typeof navigator !== "undefined" && "share" in navigator && <Btn small onClick={() => void picture().then((f) => navigator.share({ files: [f], title: "My tip QR" })).catch(() => undefined)}>Share</Btn>}
      </div>
    </div>
  );
}

function Cash({ base }: { base: string }) {
  const { data, error, reload } = useLoad<TipCashDto[]>(`${base}/cash`);
  const { busy, note, run } = useAction();
  const [amount, setAmount] = useState("");
  const [on, setOn] = useState(() => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  const [text, setText] = useState("");
  const paise = rupeesToPaise(amount);
  if (error) return <Banner tone="error">{error}</Banner>;
  return (
    <Card title="Cash notes" sub="Your own notes about cash tips. FastQue does not check them and they are never added to your digital tips.">
      <form
        className={ui.rowWrap}
        style={{ alignItems: "end" }}
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => send("POST", `${base}/cash`, { amountPaise: paise, receivedOn: on, ...(text.trim() ? { note: text.trim() } : {}) }), "Noted.").then((ok) => { if (ok) { setAmount(""); setText(""); reload(); } });
        }}
      >
        <Field label="Amount (₹)" htmlFor="cash-amount"><input id="cash-amount" className={ui.input} inputMode="decimal" value={amount} maxLength={9} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Day" htmlFor="cash-day"><input id="cash-day" type="date" className={ui.input} value={on} onChange={(e) => setOn(e.target.value)} /></Field>
        <Field label="Note (optional)" htmlFor="cash-note"><input id="cash-note" className={ui.input} maxLength={200} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <Btn type="submit" variant="primary" disabled={busy || !paise || paise < 100 || !on}>Add note</Btn>
      </form>
      {note && <Banner tone={note.tone}>{note.text}</Banner>}
      {!data ? <Skeleton height={100} /> : data.length === 0 ? <EmptyState title="No cash notes yet" /> : (
        <ul className={ui.list}>
          {data.map((c) => (
            <li key={c.id} className={ui.listRow}>
              <div className={ui.listMain}><div className={ui.listTitle}>{formatTip(c.amountPaise)}</div><div className={ui.listSub}>{dayLabel(c.receivedOn)}{c.note ? ` · ${c.note}` : ""}</div></div>
              <Btn small variant="quiet" disabled={busy} onClick={() => void run(() => send("DELETE", `${base}/cash/${c.id}`), "Removed.").then((ok) => ok && reload())}>Remove</Btn>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
