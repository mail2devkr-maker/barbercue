import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { DASHBOARD_PATHS, SUBSCRIPTION_TRIAL_DAYS, type SalonSubscriptionDto } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { font, fontSize, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { Card, InlineError } from '../ui';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const inr = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;
const STATE = { NOT_STARTED: 'Not started', TRIAL: 'Free trial', ACTIVE: 'Active', EXPIRED: 'Expired' } as const;
const PERIOD = { UPCOMING: 'Upcoming', ACTIVE: 'Running now', ENDED: 'Ended' } as const;

/**
 * The shop's FastQue plan and past packs (website: SubscriptionPanel.tsx). Status only: the app
 * stores do not allow selling a plan, or pointing to where it is sold, outside their own billing.
 */
export function SubscriptionStatusPanel({ salonId }: { salonId: string }) {
  const styles = useThemedStyles(makeStyles);
  const [data, setData] = useState<SalonSubscriptionDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    apiFetch<SalonSubscriptionDto>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.subscription}`)
      .then((d) => { if (!cancelled) setData(d); })
      .catch((err) => { if (!cancelled) setError(err instanceof ApiError ? err.message : 'Could not load your subscription.'); });
    return () => { cancelled = true; };
  }, [salonId]);
  if (error) return <InlineError message={error} />;
  if (!data) return <Text style={styles.muted}>Loading…</Text>;
  return (
    <>
      <Card style={styles.card}>
        <Text style={styles.title}>{`Your plan: ${STATE[data.state]}`}</Text>
        <Text style={styles.text}>{data.validUntil ? `${data.daysLeft} day(s) left, until ${day(data.validUntil)}` : 'No validity remaining'}</Text>
        {data.trialStartedAt && data.trialEndsAt && <Text style={styles.text}>{`Free trial: ${day(data.trialStartedAt)} to ${day(data.trialEndsAt)}`}</Text>}
        {data.state === 'NOT_STARTED' && <Text style={styles.muted}>{`Your ${SUBSCRIPTION_TRIAL_DAYS} free days start when your shop completes its first service on FastQue.`}</Text>}
      </Card>
      <Card style={styles.card}>
        <Text style={styles.title}>Packs and payments</Text>
        {data.periods.length === 0 && <Text style={styles.muted}>No payments yet.</Text>}
        {data.periods.map((p) => (
          <Text key={p.id} style={styles.text}>{`${PERIOD[p.state]}: ${p.planName}, ${day(p.start)} to ${day(p.end)}. ${inr(p.amountPaise)} paid on ${day(p.paidAt)}.`}</Text>
        ))}
      </Card>
    </>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  card: { marginBottom: space[3], gap: space[2] },
  title: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, color: color.ink },
  text: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, color: color.ink },
  muted: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: color.muted },
});
