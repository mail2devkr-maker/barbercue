"use client";

import Link from "next/link";
import { useState } from "react";
import { TIP_CHANNEL_LABEL, formatTip, rupeesToPaise, type TipDestinationInput, type TipMoneyRow, type TipOwnerDashboardDto } from "@barbercue/shared";
import { AreaChart } from "../owner/charts";
import ui from "../owner/owner.module.css";
import { Badge, Banner, Btn, Card, Dialog, EmptyState, Field, Kpi, PageHead, Skeleton } from "../owner/parts";
import { DESTINATION_LABEL, dayLabel } from "./StaffTips";
import s from "./tips.module.css";
import { download, send, useAction, useLoad, when } from "./use-load";

/** Digital Tips for the salon: sums, switches and who is ready. Never who earned how much. */
export function OwnerTips({ salonId }: { salonId: string }) {
  const base = `tips/salons/${salonId}`;
  const [range, setRange] = useState({ from: "", to: "" });
  const q = new URLSearchParams(Object.entries(range).filter(([, v]) => v)).toString();
  const { data: d, error, reload } = useLoad<TipOwnerDashboardDto>(`${base}/dashboard?${q}`);
  const problems = useLoad<Array<{ reference: string; staffName: string; confirmedAt: string | null; note: string }>>(`${base}/exceptions`);
  const { busy, note, run } = useAction();
  const [adding, setAdding] = useState<{ staffId: string; name: string } | null>(null);
  const act = (fn: () => Promise<unknown>, done: string) => void run(fn, done).then((ok) => ok && reload());
  return (
    <>
      <PageHead
        eyebrow="Team"
        title="Digital Tips"
        sub="Tips belong to your staff. They are not salon sales, and FastQue takes no share of them."
        actions={<Btn icon="download" disabled={busy} onClick={() => void run(() => download(`${base}/report.csv?${q}`, "salon-tips.csv"))}>Report (CSV)</Btn>}
      />
      {note && <Banner tone={note.tone}>{note.text}</Banner>}
      {error && <Banner tone="error">{error}</Banner>}
      {!d && !error && <Skeleton height={300} />}
      {d && (
        <div className={ui.grid}>
          <Settings key={JSON.stringify(d.settings)} d={d} busy={busy} onSave={(body, done) => act(() => send("PATCH", `${base}/settings`, body), done)} />
          <div className={ui.rowWrap} style={{ alignItems: "end" }}>
            <Field label="From" htmlFor="ot-from"><input id="ot-from" type="date" className={ui.input} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
            <Field label="To" htmlFor="ot-to"><input id="ot-to" type="date" className={ui.input} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
            <span className={ui.hint}>{q ? "" : "Last 30 days"}</span>
          </div>
          <div className={`${ui.grid} ${ui.kpiGrid}`}>
            <Kpi label="Confirmed tips" icon="rupee" tone="ok" value={formatTip(d.confirmed.paise)} foot={`${d.confirmed.count} tips`} />
            <Kpi label="Average tip" icon="chart" value={formatTip(d.averagePaise)} />
            <Kpi label="Customers who tipped" icon="users" value={d.customers} />
            <Kpi label="Visits with a tip" icon="trend" value={d.adoptionPercent === null ? "—" : `${d.adoptionPercent}%`} foot={`${d.tippedVisits} of ${d.eligibleVisits} visits`} />
            <Kpi label="Reached staff accounts" icon="check" value={formatTip(d.settledPaise)} />
            <Kpi label="On the way to staff" icon="clock" value={formatTip(d.pendingSettlementPaise)} foot={d.settlementProblems ? `${d.settlementProblems} need attention` : undefined} tone={d.settlementProblems ? "warn" : undefined} />
          </div>
          <Card title="Confirmed tips per day">
            {d.trend.some((p) => p.paise > 0) ? <AreaChart points={d.trend.map((p) => ({ label: dayLabel(p.date), value: p.paise / 100 }))} formatValue={(v) => formatTip(Math.round(v * 100))} ariaLabel="Confirmed tips per day" /> : <EmptyState title="No confirmed tips in this period" />}
          </Card>
          <div className={`${ui.grid} ${ui.twoCol}`}>
            <Sums title="By service" rows={d.byService.map((r) => ({ name: r.service, ...r }))} />
            <Sums title="How customers tipped" rows={d.byChannel.map((r) => ({ name: TIP_CHANNEL_LABEL[r.channel], ...r }))} />
            {d.byBranch.length > 1 && <Sums title="By salon" rows={d.byBranch.map((r) => ({ name: r.salonName, ...r }))} />}
          </div>
          <Card title="Staff" sub="Each person switches tips on and enters their own account. You can type the details for someone; they must confirm them.">
            <ul className={ui.list}>
              {d.staff.map((p) => {
                const l = DESTINATION_LABEL[p.destinationStatus];
                return (
                  <li key={p.staffId} className={ui.listRow}>
                    <div className={ui.listMain}>
                      <div className={ui.listTitle} translate="no">{p.name}</div>
                      <div className={ui.listSub}>{p.enabled ? "Tips on" : "Tips off"}{p.awaitingStaffConfirmation ? " · waiting for this person to confirm" : ""}</div>
                    </div>
                    <Badge tone={l.tone}>{l.text}</Badge>
                    {(p.destinationStatus === "NONE" || p.destinationStatus === "REJECTED") && <Btn small variant="quiet" onClick={() => setAdding(p)}>Enter details</Btn>}
                  </li>
                );
              })}
            </ul>
            <p className={ui.hint}>Do you also serve customers? <Link href={`/dashboard/salons/${salonId}/my-tips`}>Open your own tips</Link></p>
          </Card>
          {!!problems.data?.length && (
            <Card title="Tips that could not be sent yet">
              <ul className={ui.list}>{problems.data.map((x) => <li key={x.reference} className={ui.listRow}><div className={ui.listMain}><div className={ui.listTitle}>{x.reference} · {x.staffName}</div><div className={ui.listSub}>{when(x.confirmedAt)} · {x.note}</div></div></li>)}</ul>
            </Card>
          )}
        </div>
      )}
      {adding && <ProposeDialog name={adding.name} onClose={() => setAdding(null)} onSend={(body) => run(() => send("POST", `${base}/staff/${adding.staffId}/destination`, body), `Sent. ${adding.name} must confirm these details in My Tips.`).then((ok) => { setAdding(null); if (ok) reload(); })} />}
    </>
  );
}

function Settings({ d, busy, onSave }: { d: TipOwnerDashboardDto; busy: boolean; onSave: (body: object, done: string) => void }) {
  const c = d.settings;
  const [text, setText] = useState(c.suggestedPaise.map((p) => p / 100).join(", "));
  const parsed = text.split(",").map((x) => rupeesToPaise(x));
  const good = parsed.length > 0 && parsed.length <= 6 && new Set(parsed).size === parsed.length && parsed.every((p) => p !== null && p >= c.minPaise && p <= c.maxPaise);
  return (
    <Card title="Settings">
      {!c.platformEnabled ? <Banner tone="info">Digital tips are not open on FastQue yet.</Banner> : !c.allowed && <Banner tone="info">FastQue has not opened digital tips for your salon yet. Please ask FastQue support.</Banner>}
      <label className={s.check}><input type="checkbox" checked={c.enabled} disabled={busy || (!c.allowed && !c.enabled)} onChange={(e) => onSave({ enabled: e.target.checked }, e.target.checked ? "Customers can now tip staff who are ready." : "Digital tips are off for this salon.")} />Customers can tip my staff</label>
      <label className={s.check}><input type="checkbox" checked={c.invoiceQrEnabled} disabled={busy} onChange={(e) => onSave({ invoiceQrEnabled: e.target.checked }, "Saved.")} />Print the tipping QR on invoices and receipts</label>
      <label className={s.check}><input type="checkbox" checked={c.remindersEnabled} disabled={busy} onChange={(e) => onSave({ remindersEnabled: e.target.checked }, "Saved.")} />Send one friendly notice after a visit (at most one in two weeks per customer)</label>
      <div className={ui.rowWrap} style={{ alignItems: "end", marginTop: 14 }}>
        <Field label="Suggested amounts in rupees" htmlFor="ot-amounts" hint={`Up to 6, separated by commas, ${formatTip(c.minPaise)} to ${formatTip(c.maxPaise)}. No amount is chosen for the customer.`}>
          <input id="ot-amounts" className={ui.input} value={text} maxLength={60} aria-invalid={!good} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Btn disabled={busy || !good} onClick={() => onSave({ suggestedPaise: parsed }, "Amounts saved.")}>Save amounts</Btn>
      </div>
    </Card>
  );
}

export function Sums({ title, rows }: { title: string; rows: Array<{ name: string } & TipMoneyRow> }) {
  return (
    <Card title={title}>
      {rows.length === 0 ? <EmptyState title="Nothing in this period" /> : (
        <div className={ui.tableWrap}>
          <table className={ui.table}>
            <thead><tr><th>Name</th><th className={ui.num}>Tips</th><th className={ui.num}>Amount</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.name}><td>{r.name}</td><td className={ui.num}>{r.count}</td><td className={ui.num}>{formatTip(r.paise)}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function ProposeDialog({ name, onClose, onSend }: { name: string; onClose: () => void; onSend: (body: TipDestinationInput) => void }) {
  const [form, setForm] = useState<TipDestinationInput>({ holderName: "", vpa: "" });
  return (
    <Dialog title={`UPI details for ${name}`} onClose={onClose}>
      <form className={ui.stackSm} onSubmit={(e) => { e.preventDefault(); onSend({ holderName: form.holderName.trim(), vpa: form.vpa.trim() }); }}>
        <p className={ui.hint}>Enter this person&apos;s own account. {name} must confirm it and FastQue checks it before any tip goes there.</p>
        <Field label="Name on the account" htmlFor="op-name"><input id="op-name" className={ui.input} required maxLength={80} value={form.holderName} onChange={(e) => setForm({ ...form, holderName: e.target.value })} /></Field>
        <Field label="UPI ID" htmlFor="op-vpa"><input id="op-vpa" className={ui.input} required maxLength={100} autoComplete="off" autoCapitalize="none" value={form.vpa} onChange={(e) => setForm({ ...form, vpa: e.target.value })} /></Field>
        <div className={ui.dialogActions}><Btn variant="quiet" onClick={onClose}>Cancel</Btn><Btn type="submit" variant="primary">Send to {name}</Btn></div>
      </form>
    </Dialog>
  );
}
