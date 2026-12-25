import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  DASHBOARD_PATHS,
  SHOP_CLOSED_TODAY_MESSAGE,
  SalonSetupErrorCode,
  SalonStatus,
  type SalonSetupReadinessDto,
  type SalonStatusResultDto,
  type SalonWorkplaceDto,
} from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { useLanguage } from '../../lib/language-context';
import { font, fontSize, lineHeightFor, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { Button, Card, InlineError } from '../ui';

/**
 * Opens or closes the shop. Moved here unchanged from the owner Dashboard, which now only shows the status: same
 * endpoint, same setup checklist when the shop is not ready, same button names. `onChanged` reloads the shop list
 * so the Dashboard shows the new status.
 */
export function ShopOpenControl({ salon, onChanged }: { salon: SalonWorkplaceDto; onChanged: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const { t } = useLanguage();
  const [status, setStatus] = useState<string>(salon.status);
  const [closedForToday, setClosedForToday] = useState(salon.isClosedForToday ?? false);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readiness, setReadiness] = useState<SalonSetupReadinessDto | null>(null);

  useEffect(() => {
    setStatus(salon.status);
    setClosedForToday(salon.isClosedForToday ?? false);
    setError(null);
    setReadiness(null);
  }, [salon]);

  async function change(next: 'ACTIVE' | 'SUSPENDED') {
    setUpdating(true);
    setError(null);
    setReadiness(null);
    try {
      const result = await apiFetch<SalonStatusResultDto>(
        `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salon.id}/${DASHBOARD_PATHS.status}`,
        { method: 'PATCH', body: JSON.stringify({ status: next }) },
      );
      setStatus(result.status);
      setClosedForToday(result.isClosedForToday ?? false);
      onChanged();
    } catch (err) {
      if (err instanceof ApiError && err.code === SalonSetupErrorCode.SALON_SETUP_INCOMPLETE) {
        setReadiness((err.details as SalonSetupReadinessDto | undefined) ?? null);
        setError(err.message);
      } else {
        setError(err instanceof ApiError ? err.message : 'Could not update shop status.');
      }
    } finally {
      setUpdating(false);
    }
  }

  const open = status === SalonStatus.ACTIVE && !closedForToday;
  return (
    <Card style={styles.card}>
      <Text style={styles.status}>{t.statusPrefix}{closedForToday ? SHOP_CLOSED_TODAY_MESSAGE : status}</Text>
      {error && <InlineError message={error} />}
      {readiness && (
        <View style={styles.list}>
          <Text style={styles.item}>{readiness.hasActiveService ? '✓' : '○'} {t.activeService}</Text>
          <Text style={styles.item}>{readiness.hasActiveChair ? '✓' : '○'} {t.activeChair}</Text>
          <Text style={styles.item}>{readiness.hasActiveStaff ? '✓' : '○'} {t.activeBarber}</Text>
        </View>
      )}
      {open
        ? <Button title={t.closeShop} variant="secondary" onPress={() => void change('SUSPENDED')} loading={updating} />
        : <Button title={t.openShop} onPress={() => void change('ACTIVE')} loading={updating} />}
    </Card>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  card: { marginBottom: space[4], gap: space[2] },
  status: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: color.ink },
  list: { marginBottom: space[1] },
  item: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: color.muted },
});
