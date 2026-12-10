"use client";

import { useEffect, useState } from "react";
import { PREMIUM_PATHS } from "@barbercue/shared";
import type { AiCreditBalanceDto, CustomerPremiumPlanDto, PremiumEntitlementDto, PremiumPaymentClaimDto, PremiumUpiDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../../../lib/api";
import { Card } from "../../../../components/ui/Card";
import { Button, LinkButton } from "../../../../components/ui/Button";
import { UpiBuyPanel } from "../../../../components/premium/UpiBuyPanel";
import styles from "./premium.module.css";

// Premium subscription plans + current entitlement/credit status. Buying (9 Dec): pay FastQue's
// UPI ID, then enter the UTR; the payment is logged and Premium starts after FastQue confirms it.
// Nothing on this page grants Premium by itself. Plan data comes entirely from GET premium/plans (single authoritative source
// — CustomerPremiumPlan table), never hard-coded here.
export default function PremiumPlansPage() {
  const [plans, setPlans] = useState<CustomerPremiumPlanDto[]>([]);
  const [entitlement, setEntitlement] = useState<PremiumEntitlementDto | null>(null);
  const [credits, setCredits] = useState<AiCreditBalanceDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [upi, setUpi] = useState<PremiumUpiDto | null>(null);
  const [claims, setClaims] = useState<PremiumPaymentClaimDto[]>([]);
  const [buying, setBuying] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch<CustomerPremiumPlanDto[]>(`${PREMIUM_PATHS.premium}/${PREMIUM_PATHS.plans}`),
      apiFetch<PremiumEntitlementDto>(`${PREMIUM_PATHS.premium}/${PREMIUM_PATHS.me}`),
      apiFetch<AiCreditBalanceDto>(`${PREMIUM_PATHS.premium}/${PREMIUM_PATHS.credits}`),
    ])
      .then(([plansResult, entitlementResult, creditsResult]) => {
        if (cancelled) return;
        setPlans(plansResult);
        setEntitlement(entitlementResult);
        setCredits(creditsResult);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load Premium plans.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    // Buying by UPI is optional: a failure here only hides the Buy buttons.
    Promise.all([
      apiFetch<PremiumUpiDto>(`${PREMIUM_PATHS.premium}/${PREMIUM_PATHS.upi}`),
      apiFetch<PremiumPaymentClaimDto[]>(`${PREMIUM_PATHS.premium}/${PREMIUM_PATHS.payments}`),
    ])
      .then(([u, c]) => {
        if (cancelled) return;
        setUpi(u);
        setClaims(c);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const pending = claims.find((c) => c.status === "PENDING") ?? null;

  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <div>
          <p className={styles.eyebrow}>FASTQUE PREMIUM</p>
          <h1 className={styles.pageTitle}>Plan the look before the chair.</h1>
          <p className={styles.pageSubtitle}>
            Premium plans include AI Style Advisor credits. Preview generation remains subject to the current image-service availability.
          </p>
        </div>
        <LinkButton href="/style-advisor" variant="outline" className={styles.styleLink}>
          Open Style Advisor
        </LinkButton>
      </header>

      {entitlement?.isPremium && (
        <Card raised className={styles.statusCard}>
          <div>
            <p className={styles.statusEyebrow}>CURRENT PLAN</p>
            <p className={styles.statusPlan}>{entitlement.planName}</p>
            {entitlement.periodEnd && (
              <p className={styles.statusMeta}>Renews {new Date(entitlement.periodEnd).toLocaleDateString()}</p>
            )}
          </div>
          {credits && (
            <div className={styles.creditBalance}>
              <strong>{credits.available}</strong>
              <span>of {credits.allocated} AI credits remaining</span>
            </div>
          )}
        </Card>
      )}

      {pending && (
        <Card className={styles.statusCard}>
          <div>
            <p className={styles.statusEyebrow} role="status">PAYMENT RECEIVED, CHECKING</p>
            <p className={styles.statusPlan}>{pending.planName} · ₹{pending.amountInr}</p>
            <p className={styles.statusMeta}>UTR {pending.utr}. Premium starts as soon as we confirm it, usually within a few hours.</p>
          </div>
        </Card>
      )}
      {claims.some((c) => c.status === "REJECTED") && !pending && (
        <p className={styles.errorText} role="alert">We could not match an earlier payment. If money left your account, contact FastQue support with the UTR.</p>
      )}

      <div className={styles.sectionHeader}>
        <h2>Choose what fits</h2>
        <p>Plan availability and prices below come directly from FastQue.</p>
      </div>

      {loading && (
        <div className={styles.loadingGrid} role="status" aria-label="Loading Premium plans">
          <div className={styles.loadingCard}><span /><span /><span /></div>
          <div className={styles.loadingCard}><span /><span /><span /></div>
        </div>
      )}
      {error && <p className={styles.errorText} role="alert">{error} Refresh the page to try again.</p>}

      {!loading && !error && (
        <div className={styles.planGrid}>
          {plans.map((plan) => (
            <Card key={plan.id} raised={plan.isPopular} className={styles.planCard}>
              {plan.isPopular && <span className={styles.popularBadge}>MOST POPULAR</span>}
              <h3 className={styles.planName}>{plan.name}</h3>
              <p className={styles.planPrice}>
                ₹{plan.priceInr}
                <span className={styles.planPeriod}>/year</span>
              </p>
              <ul className={styles.planFeatures}>
                <li>{plan.aiCreditsPerYear} AI Style Credits/year</li>
                <li>AI Style Advisor</li>
                <li>Standard FastQue features</li>
              </ul>
              <div className={styles.planAction}>
                {entitlement?.planId === plan.id ? (
                  <span className={styles.currentPlanNote}>Your current plan</span>
                ) : pending ? (
                  <span className={styles.comingSoonNote}>We are checking your payment</span>
                ) : upi?.upiId ? (
                  buying === plan.id ? (
                    <UpiBuyPanel
                      plan={plan}
                      upi={upi}
                      onClose={() => setBuying(null)}
                      onClaimed={(c) => {
                        setClaims([c, ...claims]);
                        setBuying(null);
                      }}
                    />
                  ) : (
                    <Button type="button" variant={plan.isPopular ? "primary" : "secondary"} fullWidth onClick={() => setBuying(plan.id)}>
                      Buy {plan.name} · ₹{plan.priceInr}
                    </Button>
                  )
                ) : (
                  <span className={styles.comingSoonNote}>Online payment is coming soon</span>
                )}
              </div>
            </Card>
          ))}
          {plans.length === 0 && (
            <Card className={styles.emptyCard}>
              <h3>No Premium plans are available right now.</h3>
              <p>Please check again later. Your current FastQue account remains unchanged.</p>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
