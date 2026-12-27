"use client";

import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  TIP_QUICK_MESSAGES,
  TIP_STATUS_LABEL,
  TipErrorCode,
  formatTip,
  rupeesToPaise,
  splitTip,
  type PayCheckoutDto,
  type TipCreateOrderInput,
  type TipOrderCreatedDto,
  type TipOrderDto,
  type TipPersonDto,
  type TipSplitMode,
  type TipVisitDto,
} from "@barbercue/shared";
import { ApiError } from "../../lib/api";
import { newIdempotencyKey, openRazorpayCheckout, payApi } from "../../lib/pay";
import { tipClient, useTipWords, type TipEntry } from "../../lib/tips";
import dash from "../customer-dashboard/dash.module.css";
import s from "./tips.module.css";

/** A tapped amount (0 = "No tip") or typed rupees. Null: nothing chosen, and nothing is preselected. */
type Choice = { paise: number } | { typed: string } | null;
const paiseOf = (c: Choice): number | null => (c === null ? 0 : "paise" in c ? c.paise : c.typed.trim() === "" ? 0 : rupeesToPaise(c.typed));

type Phase =
  | { k: "form" }
  | { k: "busy" }
  | { k: "simulator"; order: TipOrderDto; checkout: PayCheckoutDto }
  | { k: "upi"; order: TipOrderDto }
  | { k: "checking"; order: TipOrderDto }
  | { k: "unsure"; order: TipOrderDto }
  | { k: "done"; order: TipOrderDto }
  | { k: "failed"; order: TipOrderDto }
  | { k: "resume"; order: TipOrderDto }
  | { k: "none" };

const POLL_MS = 3000;
const POLL_TRIES = 15;
const PAID = ["CONFIRMED", "PARTIALLY_REFUNDED"];
const NOT_PAID = ["FAILED", "EXPIRED", "CANCELLED"];

export function StaffPhoto({ name, url }: { name: string; url: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element -- small stored photo; no layout shift, no optimiser needed
  return url ? <img className={s.photo} src={url} alt="" width={52} height={52} /> : <span className={s.photo} aria-hidden="true">{name.trim().charAt(0).toUpperCase() || "?"}</span>;
}

/** One tipping screen for the three ways in: paying the bill, an invoice QR, and a past booking. */
export function TipFlow({ entry }: { entry: TipEntry }) {
  const { t, pick } = useTipWords();
  // The entry is rebuilt by parents on every render; its content is what matters.
  const entryKey = JSON.stringify(entry);
  const api = useMemo(() => tipClient(JSON.parse(entryKey) as TipEntry), [entryKey]);
  /** Opened by the phone app for one order: pay it or leave, nothing else. */
  const single = entry.kind === "order";
  const singleKey = entry.kind === "order" ? entry.key : null;
  const singleId = entry.kind === "order" ? entry.orderId : null;
  const store = entry.kind === "link" ? `fq-tip:${entry.link}` : null;

  const [loaded, setVisit] = useState<TipVisitDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ k: "form" });
  const [mode, setMode] = useState<TipSplitMode>("INDIVIDUAL");
  const [amounts, setAmounts] = useState<Record<string, Choice>>({});
  const [total, setTotal] = useState<Choice>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [name, setName] = useState("");
  const [payBill, setPayBill] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState<"PROVIDER" | "DIRECT_UPI" | null>(null);
  const keyRef = useRef(newIdempotencyKey());
  const accessRef = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const settle = useCallback((order: TipOrderDto) => {
    if (PAID.includes(order.status) || order.status === "UNVERIFIED") setPhase({ k: "done", order });
    else if (NOT_PAID.includes(order.status)) setPhase({ k: "failed", order });
    else return false;
    return true;
  }, []);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const v = await api.view();
      if (alive.current) setVisit(v);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      if (!alive.current) return;
      setLoadError(code === TipErrorCode.LINK_INVALID ? "linkInvalid" : code === TipErrorCode.LINK_EXPIRED ? "linkExpired" : e instanceof ApiError && e.status < 500 ? e.message : "loadFailed");
    }
  }, [api]);
  useEffect(() => {
    // A UPI app can send the phone back to a reloaded page: pick up where the guest left off.
    const saved = store ? readSaved(store) : null;
    void Promise.resolve().then(async () => {
      if (singleId) {
        accessRef.current = singleKey;
        const order = await api.get(singleId, singleKey).catch(() => null);
        if (!alive.current) return;
        if (!order) setLoadError("linkExpired");
        else if (!settle(order)) setPhase({ k: "resume", order });
        return;
      }
      await load();
      if (!saved || !api.guest) return;
      accessRef.current = saved.key;
      const order = await api.get(saved.orderId, saved.key).catch(() => null);
      if (order && alive.current && !settle(order) && !order.upiUri) setPhase({ k: "unsure", order });
      else if (order?.upiUri && alive.current) setPhase({ k: "upi", order });
    });
  }, [api, load, settle, store, singleId, singleKey]);

  /** Asks the server until it knows. "Paid" is only ever shown from the server's answer. */
  const poll = useCallback(
    async (order: TipOrderDto, tries = 0) => {
      setPhase({ k: "checking", order });
      let last = order;
      for (let i = tries; i < POLL_TRIES; i++) {
        await new Promise((r) => (timer.current = setTimeout(r, i === tries ? 800 : POLL_MS)));
        const now = await api.get(order.id, accessRef.current).catch(() => null);
        if (!alive.current || (now && settle(now))) return;
        last = now ?? last;
      }
      setPhase({ k: "unsure", order: last });
    },
    [api, settle],
  );

  const verified = async (order: TipOrderDto, handler: Parameters<typeof api.verify>[2]) => {
    setPhase({ k: "checking", order });
    try {
      const now = await api.verify(order.id, accessRef.current, handler);
      if (!settle(now)) void poll(now);
    } catch {
      void poll(order);
    }
  };

  const pay = async (created: TipOrderCreatedDto) => {
    const { order, checkout } = created;
    if (created.accessKey) {
      accessRef.current = created.accessKey;
      if (store) writeSaved(store, { orderId: order.id, key: created.accessKey });
    }
    if (order.method === "DIRECT_UPI" && order.upiUri) return setPhase({ k: "upi", order });
    if (!checkout) return void (settle(order) || void poll(order));
    if (checkout.simulator) return setPhase({ k: "simulator", order, checkout });
    try {
      const handler = await openRazorpayCheckout(checkout, (f) => void (api.guest ? undefined : payApi.clientFailure(checkout.intentId, f).catch(() => undefined)));
      if (handler) await verified(order, handler);
      else void poll(order, POLL_TRIES - 3); // closed; a UPI payment may still be on its way
    } catch (e) {
      setError((e as Error).message);
      setPhase({ k: "failed", order });
    }
  };

  const simulate = async (order: TipOrderDto, checkout: PayCheckoutDto, outcome: "SUCCESS" | "FAILURE") => {
    setPhase({ k: "checking", order });
    try {
      const r = await api.simulate(order.id, accessRef.current, checkout.intentId, outcome);
      if (r.handler) await verified(order, r.handler);
      else void poll(order, POLL_TRIES - 1);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("loadFailed"));
      setPhase({ k: "failed", order });
    }
  };

  if (loadError)
    return (
      <div className={`${dash.card} ${s.stack}`} role="alert">
        <p className={s.name}>{loadError === "linkInvalid" || loadError === "linkExpired" || loadError === "loadFailed" ? t(loadError) : loadError}</p>
        {loadError === "loadFailed" && <button type="button" className={dash.btn} onClick={() => void load()}>{t("retry")}</button>}
      </div>
    );
  if (!loaded && (phase.k === "form" || phase.k === "busy"))
    return (
      <div className={s.flow} aria-busy="true" aria-label={t("loading")}>
        <div className={dash.skeleton} style={{ height: 60 }} />
        <div className={dash.skeleton} style={{ height: 200 }} />
      </div>
    );

  const visit = loaded ?? NO_VISIT;
  const ready = visit.people.filter((p) => p.canReceive);
  const range = { min: formatTip(visit.minPaise), max: formatTip(visit.maxPaise) };
  const okAmount = (p: number | null) => p !== null && (p === 0 || (p >= visit.minPaise && p <= visit.maxPaise));

  // What will be sent. A shared total is previewed with the same rule the server uses.
  const shared = mode !== "INDIVIDUAL" && ready.length > 1;
  const totalPaise = paiseOf(total);
  const picked = ready.filter((p) => chosen.includes(p.staffId));
  const parts: Array<{ person: TipPersonDto; paise: number }> = shared
    ? totalPaise && picked.length
      ? splitTip(totalPaise, picked, mode as "EQUAL" | "BY_SERVICE_VALUE").map((x) => ({ person: picked.find((p) => p.staffId === x.staffId)!, paise: x.amountPaise }))
      : []
    : ready.map((person) => ({ person, paise: paiseOf(amounts[person.staffId] ?? null) ?? 0 })).filter((x) => x.paise > 0);
  const valid = shared ? totalPaise !== null && parts.every((p) => okAmount(p.paise)) : ready.every((p) => okAmount(paiseOf(amounts[p.staffId] ?? null)));
  const tip = parts.reduce((a, p) => a + p.paise, 0);
  const tracked = parts.length > 0 && parts.every((p) => p.person.methods.includes("PROVIDER"));
  const direct = parts.length === 1 && parts[0].person.methods.includes("DIRECT_UPI");
  const withBill = payBill && tracked && !!visit.bill;
  const declined = !shared && ready.length > 0 && ready.every((p) => { const c = amounts[p.staffId]; return !!c && "paise" in c && c.paise === 0; });

  const send = async (method: "PROVIDER" | "DIRECT_UPI", additional = false) => {
    setError(null);
    setAgain(null);
    setPhase({ k: "busy" });
    const input: Partial<TipCreateOrderInput> = {
      method,
      ...(shared
        ? { splitMode: mode, totalPaise: tip, staffIds: parts.map((p) => p.person.staffId) }
        : { splitMode: "INDIVIDUAL", allocations: parts.map((p) => ({ staffId: p.person.staffId, amountPaise: p.paise })) }),
      ...(message.trim() ? { message: message.trim() } : {}),
      anonymous,
      ...(!anonymous && name.trim() ? { displayName: name.trim() } : {}),
      additional,
      includeBill: method === "PROVIDER" && withBill,
    };
    try {
      const created = await api.create(input, keyRef.current);
      keyRef.current = newIdempotencyKey();
      await pay(created);
    } catch (e) {
      // The key is kept after a lost connection, so pressing again cannot make a second tip.
      if (e instanceof ApiError) keyRef.current = newIdempotencyKey();
      setPhase({ k: "form" });
      if (e instanceof ApiError && e.code === TipErrorCode.DUPLICATE) setAgain(method);
      else setError(e instanceof ApiError ? e.message : t("loadFailed"));
    }
  };

  const retry = async (order: TipOrderDto) => {
    setError(null);
    setPhase({ k: "checking", order });
    try {
      await pay(await api.retry(order.id, accessRef.current));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("loadFailed"));
      setPhase({ k: "failed", order });
    }
  };
  const startOver = () => {
    if (single) return setPhase({ k: "none" });
    if (store) writeSaved(store, null);
    setAmounts({});
    setTotal(null);
    setChosen([]);
    setMessage("");
    setPayBill(false);
    setError(null);
    setAgain(null);
    setPhase({ k: "form" });
    void load();
  };
  const report = async (order: TipOrderDto, utr: string) => {
    setError(null);
    try {
      settle(await api.report(order.id, accessRef.current, utr.trim() || undefined));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("loadFailed"));
    }
  };

  const orderLines = (o: TipOrderDto) => (
    <dl className={s.sum} style={{ width: "100%" }}>
      {o.billPaise > 0 && <div><dt>{t("service")}</dt><dd>{formatTip(o.billPaise)}</dd></div>}
      {o.allocations.map((a) => <div key={a.id}><dt>{a.staffName}</dt><dd>{formatTip(a.amountPaise)}</dd></div>)}
      <div className={s.grand}><dt>{t(o.confirmedAt ? "paid" : "pay")}</dt><dd>{formatTip(o.totalPaise + o.billPaise)}</dd></div>
    </dl>
  );

  if (phase.k === "none")
    return (
      <div className={`${dash.card} ${s.done}`} role="status">
        <p className={s.name}>{t("noTipDone")}</p>
        {single ? <p className={s.muted}>{t("backToApp")}</p> : <button type="button" className={dash.btnGhost} onClick={startOver}>{t("tipStylist")}</button>}
      </div>
    );

  if (phase.k === "done") {
    const o = phase.order;
    const paid = PAID.includes(o.status);
    return (
      <div className={`${dash.card} ${s.done}`} role="status">
        <span className={s.tick} aria-hidden="true">{paid ? "✓" : "…"}</span>
        <h2 className={s.title}>{t("thanks")}</h2>
        <p className={s.muted}>{paid ? t("confirmed") : t("reported")}</p>
        {orderLines(o)}
        <p className={s.muted}>{o.reference} · {pick(TIP_STATUS_LABEL[o.status])}</p>
        {!paid && <p className={s.muted}>{t("directNote")}</p>}
        <div className={dash.actions} style={{ justifyContent: "center" }}>
          {!api.guest && <Link className={dash.btn} href="/account/tips">{t("myTips")}</Link>}
          {single ? <p className={s.muted}>{t("backToApp")}</p> : <button type="button" className={dash.btnGhost} onClick={startOver}>{t("another")}</button>}
        </div>
      </div>
    );
  }

  if (phase.k === "upi") return <DirectUpi order={phase.order} error={error} onPaid={(utr) => void report(phase.order, utr)} onCancel={() => { void api.cancel(phase.order.id, accessRef.current).catch(() => undefined); startOver(); }} />;

  if (phase.k !== "form" && phase.k !== "busy")
    return (
      <div className={`${dash.card} ${s.stack}`}>
        {phase.k === "simulator" && (
          <>
            <p className={s.warn}>{t("testMode")}</p>
            {orderLines(phase.order)}
            <button type="button" className={`${dash.btnPrimary} ${s.block}`} onClick={() => void simulate(phase.order, phase.checkout, "SUCCESS")}>Test: pay successfully</button>
            <button type="button" className={dash.btn} onClick={() => void simulate(phase.order, phase.checkout, "FAILURE")}>Test: payment fails</button>
            <button type="button" className={dash.btnGhost} onClick={() => { void api.cancel(phase.order.id, accessRef.current).catch(() => undefined); startOver(); }}>{t("cancel")}</button>
          </>
        )}
        {phase.k === "resume" && (
          <>
            {orderLines(phase.order)}
            <p className={s.muted}>{phase.order.billPaise > 0 ? "" : `${t("separateNote")} `}{t("feeNote")}</p>
            <button type="button" className={`${dash.btnPrimary} ${s.block}`} onClick={() => void retry(phase.order)}>{t("payNow")} {formatTip(phase.order.totalPaise + phase.order.billPaise)}</button>
            <button type="button" className={dash.btnGhost} onClick={() => { void api.cancel(phase.order.id, accessRef.current).catch(() => undefined); startOver(); }}>{t("cancel")}</button>
          </>
        )}
        {phase.k === "checking" && <p className={s.name} role="status">{t("checking")}</p>}
        {phase.k === "unsure" && (
          <>
            <p role="status">{t("stillChecking")}</p>
            <button type="button" className={dash.btnPrimary} onClick={() => void poll(phase.order, POLL_TRIES - 2)}>{t("checkAgain")}</button>
            <button type="button" className={dash.btn} onClick={() => void retry(phase.order)}>{t("retry")}</button>
          </>
        )}
        {phase.k === "failed" && (
          <>
            <p className={s.name} role="alert">{t("failed")}</p>
            {error && <p className={s.error}>{error}</p>}
            <button type="button" className={`${dash.btnPrimary} ${s.block}`} onClick={() => void retry(phase.order)}>{t("retry")}</button>
            <button type="button" className={dash.btnGhost} onClick={() => { void api.cancel(phase.order.id, accessRef.current).catch(() => undefined); startOver(); }}>{t("noTip")}</button>
          </>
        )}
      </div>
    );

  const busy = phase.k === "busy";
  const others = visit.people.filter((p) => !p.canReceive);
  return (
    <div className={s.flow}>
      <header className={s.head}>
        <h1 className={s.title}>{t("title")}</h1>
        <p className={s.muted}>{visit.salonName} · {new Date(visit.completedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}{visit.invoiceNumber ? ` · ${visit.invoiceNumber}` : ""}</p>
        <p className={s.muted}>{t("optional")}</p>
      </header>
      {visit.testMode && <p className={s.warn}>{t("testMode")}</p>}
      {visit.unavailableReason ? <p className={s.warn} role="status">{visit.unavailableReason}</p> : ready.length === 0 && <p className={s.warn} role="status">{t("nobody")}</p>}
      {visit.unassignedServices.length > 0 && <p className={s.muted}>{t("unassigned")} {visit.unassignedServices.join(", ")}</p>}

      {ready.length > 1 && (
        <div className={dash.chips} role="group" aria-label={t("servedBy")}>
          {([["INDIVIDUAL", "individually"], ["EQUAL", "equally"], ["BY_SERVICE_VALUE", "byService"]] as const).map(([m, k]) => (
            <button key={m} type="button" className={dash.chip} aria-pressed={mode === m} onClick={() => setMode(m)}>{t(k)}</button>
          ))}
        </div>
      )}

      {shared && (
        <section className={`${dash.card} ${s.person}`} aria-label={t("totalTip")}>
          <p className={s.name}>{t("totalTip")}</p>
          <Amounts label={t("totalTip")} value={total} onChange={setTotal} visit={visit} bad={totalPaise === null || parts.some((p) => !okAmount(p.paise))} range={range} />
        </section>
      )}

      {ready.map((p) => (
        <section key={p.staffId} className={`${dash.card} ${s.person}`} aria-label={p.name}>
          <div className={s.personHead}>
            <StaffPhoto name={p.name} url={p.photoUrl} />
            <div>
              <h2 className={s.name} translate="no">{p.name}</h2>
              <p className={s.muted}>{p.services.join(", ")}</p>
              {p.alreadyTippedPaise > 0 && <p className={s.muted}>{t("alreadyTipped")}: {formatTip(p.alreadyTippedPaise)}</p>}
            </div>
          </div>
          {shared ? (
            <label className={s.check}>
              <input type="checkbox" checked={chosen.includes(p.staffId)} onChange={(e) => setChosen((cur) => (e.target.checked ? [...cur, p.staffId] : cur.filter((x) => x !== p.staffId)))} />
              {t("tip")}{chosen.includes(p.staffId) && tip > 0 ? `: ${formatTip(parts.find((x) => x.person === p)?.paise ?? 0)}` : ""}
            </label>
          ) : (
            <Amounts label={p.name} value={amounts[p.staffId] ?? null} onChange={(c) => setAmounts((cur) => ({ ...cur, [p.staffId]: c }))} visit={visit} bad={!okAmount(paiseOf(amounts[p.staffId] ?? null))} range={range} />
          )}
        </section>
      ))}

      {others.length > 0 && !visit.unavailableReason && ready.length > 0 && (
        <p className={s.muted}>{others.map((p) => p.name).join(", ")}: {t("cannotReceive")}</p>
      )}

      {tip > 0 && (
        <>
          <section className={`${dash.card} ${s.stack}`} aria-label={t("message")}>
            <div className={dash.chips}>
              {TIP_QUICK_MESSAGES.map((m) => (
                <button key={m.en} type="button" className={dash.chip} aria-pressed={message === pick(m)} onClick={() => setMessage(message === pick(m) ? "" : pick(m))}>{pick(m)}</button>
              ))}
            </div>
            <label className={s.label}>
              {t("message")}
              <textarea className={s.input} rows={2} maxLength={200} value={message} onChange={(e) => setMessage(e.target.value)} />
            </label>
            {api.guest && !anonymous && (
              <label className={s.label}>
                {t("yourName")}
                <input className={s.input} maxLength={60} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
            )}
            <label className={s.check}>
              <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
              {t("anonymous")}
            </label>
            {visit.bill && tracked && (
              <label className={s.check}>
                <input type="checkbox" checked={payBill} onChange={(e) => setPayBill(e.target.checked)} />
                {t("payBill")} ({formatTip(visit.bill.duePaise)})
              </label>
            )}
          </section>

          <section className={`${dash.card} ${s.stack}`} aria-label={t("whoGets")}>
            <h2 className={s.name}>{t("whoGets")}</h2>
            <dl className={s.sum}>
              {withBill && <div><dt>{t("service")}: {visit.salonName}</dt><dd>{formatTip(visit.bill!.duePaise)}</dd></div>}
              {parts.map((p) => <div key={p.person.staffId}><dt>{t("tip")}: {p.person.name}</dt><dd>{formatTip(p.paise)}</dd></div>)}
              <div className={s.grand}><dt>{t("pay")}</dt><dd>{formatTip(tip + (withBill ? visit.bill!.duePaise : 0))}</dd></div>
            </dl>
            {tracked && <p className={s.muted}>{withBill ? "" : `${t("separateNote")} `}{t("feeNote")}</p>}
            {tracked && (
              <button type="button" className={`${dash.btnPrimary} ${s.block}`} disabled={!valid || busy} onClick={() => void send("PROVIDER")}>
                {withBill ? t("payNow") : t("sendTip")} {formatTip(tip + (withBill ? visit.bill!.duePaise : 0))}
              </button>
            )}
            {direct && (
              <>
                <button type="button" className={`${tracked ? dash.btn : dash.btnPrimary} ${s.block}`} disabled={!valid || busy} onClick={() => void send("DIRECT_UPI")}>{t("directUpi")}</button>
                <p className={s.muted}>{t("directNote")}</p>
              </>
            )}
            {!tracked && !direct && <p className={s.warn}>{t("oneAtATime")}</p>}
          </section>
        </>
      )}

      {again && (
        <div className={`${dash.card} ${s.stack}`} role="alertdialog" aria-label={t("duplicate")}>
          <p>{t("duplicate")}</p>
          <div className={dash.actions}>
            <button type="button" className={dash.btnPrimary} onClick={() => void send(again, true)}>{t("yesAnother")}</button>
            <button type="button" className={dash.btn} onClick={() => setAgain(null)}>{t("cancel")}</button>
          </div>
        </div>
      )}
      {error && <p className={s.error} role="alert">{error}</p>}
      {declined && <button type="button" className={`${dash.btn} ${s.block}`} onClick={() => setPhase({ k: "none" })}>{t("noTip")}</button>}

      {visit.history.length > 0 && (
        <section className={`${dash.card} ${s.stack}`} aria-label={t("myTips")}>
          <h2 className={s.name}>{t("myTips")}</h2>
          <dl className={s.sum}>
            {visit.history.map((o) => (
              <div key={o.id}><dt>{o.allocations.map((a) => a.staffName).join(", ")} · {pick(TIP_STATUS_LABEL[o.status])}</dt><dd>{formatTip(o.totalPaise)}</dd></div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}

/** Stands in where only one finished order is shown and no visit is loaded. */
const NO_VISIT: TipVisitDto = { salonId: "", salonName: "", completedAt: "", invoiceNumber: null, people: [], unassignedServices: [], suggestedPaise: [], minPaise: 0, maxPaise: 0, bill: null, history: [], unavailableReason: null, signedIn: false, testMode: false };

function Amounts({ label, value, onChange, visit, bad, range }: { label: string; value: Choice; onChange: (c: Choice) => void; visit: TipVisitDto; bad: boolean; range: { min: string; max: string } }) {
  const { t } = useTipWords();
  const typing = value !== null && "typed" in value;
  const on = (paise: number) => value !== null && "paise" in value && value.paise === paise;
  return (
    <div className={s.stack}>
      <div className={s.amounts} role="group" aria-label={label}>
        {/* A second tap on the same amount takes it away again. */}
        {visit.suggestedPaise.map((p) => <button key={p} type="button" className={s.amount} aria-pressed={on(p)} onClick={() => onChange(on(p) ? null : { paise: p })}>{formatTip(p)}</button>)}
        <button type="button" className={s.amount} aria-pressed={typing} onClick={() => onChange(typing ? null : { typed: "" })}>{t("custom")}</button>
        <button type="button" className={s.amount} aria-pressed={on(0)} onClick={() => onChange(on(0) ? null : { paise: 0 })}>{t("noTip")}</button>
      </div>
      {typing && (
        <input className={s.input} inputMode="decimal" autoFocus aria-label={`${t("customFor")} ${label}`} placeholder="₹" value={value.typed} maxLength={9} onChange={(e) => onChange({ typed: e.target.value })} aria-invalid={bad} />
      )}
      {bad && <p className={s.error} role="alert">{t("amountRange", range)}</p>}
    </div>
  );
}

function DirectUpi({ order, error, onPaid, onCancel }: { order: TipOrderDto; error: string | null; onPaid: (utr: string) => void; onCancel: () => void }) {
  const { t } = useTipWords();
  const [utr, setUtr] = useState("");
  return (
    <div className={`${dash.card} ${s.stack}`}>
      <h2 className={s.name}>{order.allocations[0]?.staffName} · {formatTip(order.totalPaise)}</h2>
      <p className={s.muted}>{t("scanOrOpen")}</p>
      <div className={s.qr}><QRCodeSVG value={order.upiUri!} size={208} level="M" marginSize={2} title={`UPI ${formatTip(order.totalPaise)}`} /></div>
      <a className={`${dash.btnPrimary} ${s.block}`} href={order.upiUri!}>{t("openUpi")}</a>
      <p className={s.warn}>{t("directNote")}</p>
      <label className={s.label}>
        {t("utr")}
        <input className={s.input} value={utr} maxLength={30} autoComplete="off" onChange={(e) => setUtr(e.target.value)} />
      </label>
      {error && <p className={s.error} role="alert">{error}</p>}
      <button type="button" className={`${dash.btn} ${s.block}`} onClick={() => onPaid(utr)}>{t("iPaid")}</button>
      <button type="button" className={dash.btnGhost} onClick={onCancel}>{t("cancel")}</button>
    </div>
  );
}

function readSaved(key: string): { orderId: string; key: string } | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(key) ?? "null");
    return v && typeof v.orderId === "string" && typeof v.key === "string" ? v : null;
  } catch {
    return null;
  }
}
function writeSaved(key: string, value: { orderId: string; key: string } | null) {
  try {
    if (value) window.sessionStorage.setItem(key, JSON.stringify(value));
    else window.sessionStorage.removeItem(key);
  } catch {
    /* private window: a reload simply starts again */
  }
}
