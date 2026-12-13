"use client";

// Give credits (owner request, 10 Dec 2026): find a customer by mobile number and add FastQue
// promotional credits to their wallet. Platform admins have no limit; named co-founders may give
// up to the limit the server returns. Every grant is recorded with who gave it and why.
import { useState } from "react";
import { ADMIN_CREDITS_PATHS } from "@barbercue/shared";
import type { AdminCreditCustomerDto, PromotionalCreditGrantResultDto } from "@barbercue/shared";
import { ApiError, apiFetch } from "../../../../../lib/api";
import { Button } from "../../../../../components/ui/Button";
import styles from "../admin.module.css";

const BASE = `${ADMIN_CREDITS_PATHS.admin}/${ADMIN_CREDITS_PATHS.credits}`;
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong. Please try again.");

export default function GiveCreditsPage() {
  const [phone, setPhone] = useState("");
  const [customer, setCustomer] = useState<AdminCreditCustomerDto | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function find(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    setCustomer(null);
    try {
      setCustomer(await apiFetch<AdminCreditCustomerDto>(`${BASE}/${ADMIN_CREDITS_PATHS.customer}?phone=${encodeURIComponent(phone)}`));
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  const value = Number(amount);
  const overLimit = !!customer && customer.maxGrantInr !== null && value > customer.maxGrantInr;
  const canGive = !!customer && value > 0 && !overLimit && reason.trim().length >= 3 && !busy;

  async function give(e: React.FormEvent) {
    e.preventDefault();
    if (!customer || !canGive) return;
    if (!window.confirm(`Give ₹${value} credits to ${customer.phoneMasked}?`)) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch<PromotionalCreditGrantResultDto>(`${BASE}/${ADMIN_CREDITS_PATHS.grant}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ customerId: customer.customerId, amount: Math.round(value * 100) / 100, reason: reason.trim() }),
      });
      setDone(`₹${value} credits given to ${customer.phoneMasked}.`);
      setCustomer({ ...customer, balance: customer.balance + value });
      setAmount("");
      setReason("");
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      <header>
        <p className={styles.eyebrow}>Customers</p>
        <h1>Give credits</h1>
        <p>Add FastQue credits to a customer&apos;s wallet. Every grant is recorded with your name and the reason.</p>
      </header>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {done && <p className={styles.success} role="status">{done}</p>}

      <form onSubmit={(e) => void find(e)} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end", marginTop: 16 }}>
        <label style={{ display: "grid", gap: 4 }}>
          <span>Customer mobile number</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="98765 43210" required aria-label="Customer mobile number" style={{ padding: 8, minWidth: 220 }} />
        </label>
        <Button type="submit" disabled={busy || phone.replace(/\D/g, "").length < 10}>Find customer</Button>
      </form>

      {customer && (
        <form onSubmit={(e) => void give(e)} style={{ display: "grid", gap: 12, marginTop: 20, maxWidth: 420 }}>
          <p>
            Customer <strong>{customer.phoneMasked}</strong> · current balance <strong>₹{customer.balance}</strong>
          </p>
          <label style={{ display: "grid", gap: 4 }}>
            <span>Amount (₹){customer.maxGrantInr !== null ? ` — up to ₹${customer.maxGrantInr} at a time` : ""}</span>
            <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min={1} step="1" max={customer.maxGrantInr ?? undefined} required aria-label="Amount in rupees" style={{ padding: 8 }} />
          </label>
          {overLimit && <p className={styles.error} role="alert">You can give at most ₹{customer.maxGrantInr} at a time.</p>}
          <label style={{ display: "grid", gap: 4 }}>
            <span>Reason (recorded)</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required aria-label="Reason" placeholder="e.g. Sorry for the long wait on 9 Dec" style={{ padding: 8 }} />
          </label>
          <Button type="submit" disabled={!canGive}>Give credits</Button>
        </form>
      )}
    </main>
  );
}
