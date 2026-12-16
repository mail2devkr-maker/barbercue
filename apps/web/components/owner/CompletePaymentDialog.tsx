"use client";

import { useState } from "react";
import type { CompleteServiceInput } from "@barbercue/shared";
import { Btn, Dialog } from "./parts";
import ui from "./owner.module.css";

/** Asked before a service is completed: did the customer pay in full, or get a discount? */
export function CompletePaymentDialog({ who, onClose, onConfirm }: {
  who: string;
  onClose: () => void;
  onConfirm: (discount: CompleteServiceInput) => void;
}) {
  const [discounted, setDiscounted] = useState(false);
  const [unit, setUnit] = useState<"amount" | "percent">("amount");
  const [amount, setAmount] = useState("");
  const value = Math.round(Number(amount) * 100) / 100;
  const valid = !discounted || (Number.isFinite(value) && value > 0 && (unit === "amount" || value <= 100));

  return (
    <Dialog title="Complete this service?" onClose={onClose}>
      <p>
        <strong>{who}</strong>: did the customer pay the full amount?
      </p>
      <div className={ui.dialogActions}>
        <Btn variant={discounted ? "quiet" : "primary"} aria-pressed={!discounted} onClick={() => setDiscounted(false)}>
          Full amount paid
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
