"use client";

import { useEffect, useState } from "react";
import { DASHBOARD_PATHS, formatMoney, type CompleteServiceInput, type ServiceSessionBillDto } from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { Btn, Dialog } from "./parts";
import ui from "./owner.module.css";

/** Asked before a service is completed: did the customer pay in full, or get a discount? */
export function CompletePaymentDialog({ who, sessionId, onClose, onConfirm }: {
  who: string;
  sessionId: string;
  onClose: () => void;
  onConfirm: (discount: CompleteServiceInput) => void;
}) {
  const [discounted, setDiscounted] = useState(false);
  const [unit, setUnit] = useState<"amount" | "percent">("amount");
  const [amount, setAmount] = useState("");
  // The bill is only shown to help; completing works without it (and the server decides the amounts).
  const [bill, setBill] = useState<ServiceSessionBillDto | null>(null);
  useEffect(() => {
    let cancelled = false;
    apiFetch<ServiceSessionBillDto>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.serviceSessions}/${sessionId}/${DASHBOARD_PATHS.bill}`)
      .then((row) => { if (!cancelled) setBill(row); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [sessionId]);
  const money = (amount: number) => formatMoney(amount, bill?.currency ?? null);
  const value = Math.round(Number(amount) * 100) / 100;
  const valid = !discounted || (Number.isFinite(value) && value > 0 && (unit === "amount" || value <= 100));

  return (
    <Dialog title="Complete this service?" onClose={onClose}>
      <p>
        <strong>{who}</strong>: did the customer pay the bill?
      </p>
      {bill && (
        <p data-testid="visit-bill">
          {bill.offer ? (
            <>Bill {money(bill.subtotal)} − {money(bill.offer.saving)} shop offer “{bill.offer.title}” = <strong>{money(bill.total)}</strong></>
          ) : (
            <>Bill: <strong>{money(bill.total)}</strong></>
          )}
          {bill.offer && discounted && <><br />A discount you enter here is given instead of the shop offer.</>}
        </p>
      )}
      <div className={ui.dialogActions}>
        <Btn variant={discounted ? "quiet" : "primary"} aria-pressed={!discounted} onClick={() => setDiscounted(false)}>
          {bill?.offer ? `Paid ${money(bill.total)}` : "Full amount paid"}
        </Btn>
        <Btn variant={discounted ? "primary" : "quiet"} aria-pressed={discounted} onClick={() => setDiscounted(true)}>
          Gave a discount
        </Btn>
      </div>
      {discounted && (
        <>
          <div className={ui.dialogActions}>
            <Btn small variant={unit === "amount" ? "primary" : "quiet"} aria-pressed={unit === "amount"} onClick={() => setUnit("amount")}>In rupees (₹)</Btn>
            <Btn small variant={unit === "percent" ? "primary" : "quiet"} aria-pressed={unit === "percent"} onClick={() => setUnit("percent")}>In percent (%)</Btn>
          </div>
          <label className={ui.label} htmlFor="complete-discount">{unit === "amount" ? "Discount amount (₹)" : "Discount (%)"}</label>
          <input id="complete-discount" className={ui.input} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </>
      )}
      <div className={ui.dialogActions}>
        <Btn variant="quiet" onClick={onClose}>Not yet</Btn>
        <Btn variant="primary" icon="check" disabled={!valid} onClick={() => onConfirm(!discounted ? {} : unit === "amount" ? { discountAmount: value } : { discountPercent: value })}>
          Complete Service
        </Btn>
      </div>
    </Dialog>
  );
}
