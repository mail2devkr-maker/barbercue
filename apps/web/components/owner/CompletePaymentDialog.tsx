"use client";

import { useState } from "react";
import { Btn, Dialog } from "./parts";
import ui from "./owner.module.css";

/** Asked before a service is completed: did the customer pay in full, or get a discount? */
export function CompletePaymentDialog({ who, onClose, onConfirm }: {
  who: string;
  onClose: () => void;
  onConfirm: (discountAmount: number) => void;
}) {
  const [discounted, setDiscounted] = useState(false);
  const [amount, setAmount] = useState("");
  const value = Number(amount);
  const valid = !discounted || (amount.trim() !== "" && Number.isFinite(value) && value > 0);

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
          <label className={ui.label} htmlFor="complete-discount">Discount amount (₹)</label>
          <input id="complete-discount" className={ui.input} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </>
      )}
      <div className={ui.dialogActions}>
        <Btn variant="quiet" onClick={onClose}>Not yet</Btn>
        <Btn variant="primary" icon="check" disabled={!valid} onClick={() => onConfirm(discounted ? Math.round(value * 100) / 100 : 0)}>
          Complete Service
        </Btn>
      </div>
    </Dialog>
  );
}
