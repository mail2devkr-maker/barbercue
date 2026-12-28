"use client";

import { useCallback, useEffect, useState } from "react";
import { DASHBOARD_PATHS, SUBSCRIPTION_TRIAL_DAYS, type SalonSubscriptionDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { inr } from "../../lib/pay";
import { PayButton } from "../pay/PayButton";
import { Badge, Banner, Card, PageHead } from "./parts";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const STATE = { NOT_STARTED: "Not started", TRIAL: "Free trial", ACTIVE: "Active", EXPIRED: "Expired" } as const;
const PERIOD = { UPCOMING: "Upcoming", ACTIVE: "Running now", ENDED: "Ended" } as const;

export const subscriptionUrl = (salonId: string) =>
  `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.subscription}`;

/** Current plan, validity, queued and past packs, and the packs on sale. The server is the truth. */
export function SubscriptionPanel({ salonId }: { salonId: string }) {
  const [data, setData] = useState<SalonSubscriptionDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<SalonSubscriptionDto>(subscriptionUrl(salonId))
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load your subscription."));
  }, [salonId]);
  useEffect(load, [load]);

  return (
    <>
      <PageHead title="Subscription" sub={`${SUBSCRIPTION_TRIAL_DAYS} days free from the day your shop completes its first service on FastQue, then monthly packs.`} />
      {error && <Banner tone="error">{error}</Banner>}
      {!data && !error && <p>Loading…</p>}
      {data && (
        <>
          {data.locked && <Banner tone="error">Your subscription has ended. Pay for a pack to open your dashboard again. Your shop data is safe.</Banner>}
          <Card title="Your plan" sub={data.validUntil ? `${data.daysLeft} day(s) left, until ${day(data.validUntil)}` : "No validity remaining"}>
            <p>
              <Badge tone={data.state === "EXPIRED" ? "bad" : "neutral"}>{STATE[data.state]}</Badge>
            </p>
            {data.trialStartedAt && data.trialEndsAt && (
              <p>Free trial: {day(data.trialStartedAt)} to {day(data.trialEndsAt)}</p>
            )}
            {data.state === "NOT_STARTED" && <p>The free trial has not started. It starts when your shop completes its first service on FastQue.</p>}
          </Card>
          <Card title="Buy a pack" sub="A new pack starts after your current trial or pack ends.">
            {!data.paymentsEnabled && <Banner tone="info">Online payment is not open yet.</Banner>}
            {data.plans.map((p) => (
              <div key={p.id}>
                <p><strong>{p.name}</strong>: {inr(p.pricePaise)} for {p.days} days</p>
                {data.paymentsEnabled && (
                  <PayButton input={{ purpose: "SALON_SUBSCRIPTION", kind: "FULL", referenceId: salonId, planId: p.id }} label={`Pay ${inr(p.pricePaise)}`} onPaid={load} />
                )}
              </div>
            ))}
          </Card>
          <Card title="Packs and payments">
            {data.periods.length === 0 ? (
              <p>No payments yet.</p>
            ) : (
              <ul>
                {data.periods.map((p) => (
                  <li key={p.id}>
                    <strong>{PERIOD[p.state]}</strong>: {p.planName}, {day(p.start)} to {day(p.end)}. {inr(p.amountPaise)} paid on {day(p.paidAt)}.
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </>
  );
}
