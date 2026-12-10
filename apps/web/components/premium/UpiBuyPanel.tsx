"use client";

import { useState } from "react";
import { PREMIUM_PATHS } from "@barbercue/shared";
import type { CustomerPremiumPlanDto, PremiumPaymentClaimDto, PremiumUpiDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { Button } from "../ui/Button";
import styles from "../../app/(customer)/account/premium/premium.module.css";

/** upi://pay link that opens the customer's UPI app with the amount filled in. */
export function upiPayLink(upi: PremiumUpiDto, plan: Pick<CustomerPremiumPlanDto, "name" | "priceInr">): string {
  const q = new URLSearchParams({
    pa: upi.upiId ?? "",
    pn: upi.payeeName,
    am: plan.priceInr.toFixed(2),
    cu: "INR",
    tn: `FastQue Premium ${plan.name}`,
  });
  return `upi://pay?${q.toString()}`;
}

/**
 * Premium by UPI (9 Dec): pay FastQue's UPI ID in any UPI app, then enter the UTR. The payment is
 * logged as "checking"; Premium starts after FastQue confirms the money arrived.
 */
export function UpiBuyPanel({ plan, upi, onClaimed, onClose }: { plan: CustomerPremiumPlanDto; upi: PremiumUpiDto; onClaimed: (c: PremiumPaymentClaimDto) => void; onClose: () => void }) {
  const [utr, setUtr] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const claim = await apiFetch<PremiumPaymentClaimDto>(`${PREMIUM_PATHS.premium}/${PREMIUM_PATHS.payments}`, {
        method: "POST",
        body: JSON.stringify({ planId: plan.id, utr }),
      });
      onClaimed(claim);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save your payment. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.buyPanel} role="region" aria-label={`Buy ${plan.name}`}>
      <p className={styles.buyStep}><strong>1.</strong> Pay <strong>₹{plan.priceInr}</strong> to this UPI ID from any UPI app (PhonePe, Google Pay, Paytm, BHIM):</p>
      <div className={styles.upiRow}>
        <code className={styles.upiId}>{upi.upiId}</code>
        <Button type="button" variant="outline" onClick={() => { void navigator.clipboard?.writeText(upi.upiId ?? "").then(() => setCopied(true)); }}>
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <a className={styles.upiAppLink} href={upiPayLink(upi, plan)}>Open my UPI app to pay ₹{plan.priceInr}</a>
      <p className={styles.buyHint}>On a computer? Copy the UPI ID and pay from your phone.</p>
      <form onSubmit={(e) => void submit(e)} className={styles.utrForm}>
        <label htmlFor={`utr-${plan.id}`} className={styles.buyStep}>
          <strong>2.</strong> After paying, enter the <strong>UPI transaction ID (UTR)</strong> shown in your UPI app:
        </label>
        <input
          id={`utr-${plan.id}`}
          className={styles.utrInput}
          autoComplete="off"
          placeholder="e.g. 412345678901"
          value={utr}
          maxLength={40}
          onChange={(e) => setUtr(e.target.value)}
        />
        {error && <p className={styles.errorText} role="alert">{error}</p>}
        <div className={styles.buyActions}>
          <Button type="submit" variant="secondary" disabled={busy || utr.replace(/\s+/g, "").length < 10}>{busy ? "Saving…" : "I have paid"}</Button>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        </div>
      </form>
      <p className={styles.buyHint}>We check every payment. Premium starts as soon as it is confirmed, usually within a few hours.</p>
    </div>
  );
}
