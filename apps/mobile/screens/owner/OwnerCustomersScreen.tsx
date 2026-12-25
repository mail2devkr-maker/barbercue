import { useCallback, useRef, useState } from 'react';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { DASHBOARD_PATHS, formatMoney, Language, type CustomerRelation, type OwnerCustomerDirectoryPageDto, type OwnerCustomerSummaryDto, type PaginatedResult, readsHindi } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { useSalon } from '../../lib/salon-context';
import { color, font, fontSize, space } from '../../lib/theme';
import { Screen, SectionHeader, Button, EmptyState, Skeleton, InlineError } from '../../components/ui';
import { GuestCustomersPanel } from '../../components/owner/GuestCustomersPanel';
import { KnownCustomersPanel } from '../../components/owner/KnownCustomersPanel';
import { WinBackPanel } from '../../components/owner/WinBackPanel';
import { useLanguage } from '../../lib/language-context';
import { useShopLink } from '../../lib/shop-link';
import type { UiStrings } from '@barbercue/shared';
import type { OwnerShopStackParamList } from '../../navigation/OwnerShopStack';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { hiText } from '../../lib/hi-text';

function segmentLabel(t: UiStrings, segment: string): string {
  const labels: Record<string, string> = { new: t.segmentNew, repeat: t.segmentRepeat, frequent: t.segmentFrequent };
  return labels[segment] ?? segment;
}

// Issue DropBox #11: who the shop already had, and who is new from FastQue.
const RELATIONS: ReadonlyArray<{ value: '' | CustomerRelation; en: string; hi: string }> = [
  { value: '', en: 'Everyone', hi: 'सभी' },
  { value: 'existing', en: 'Existing customers', hi: 'पुराने ग्राहक' },
  { value: 'new', en: 'New from FastQue', hi: 'FastQue से नए' },
];

type CustomerRow = Pick<OwnerCustomerSummaryDto, 'customerId' | 'phone' | 'email' | 'completedCount' | 'cancelledCount' | 'noShowCount' | 'segment' | 'currency'> & { outstandingTotalAmount?: number };

function customersPath(salonId: string): string {
  return `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.customers}`;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/**
 * Issue 1 (Manage Shop parity) — the owner customer CRM/ledger surface already fully built for
 * web (dashboard/salons/:salonId/customers) reused via the same backend contract, not
 * reimplemented. List here, waive/restore lives on the detail screen (OwnerCustomerDetailScreen).
 */
export default function OwnerCustomersScreen() {
  const styles = useThemedStyles(makeStyles);
  const navigation = useNavigation<NativeStackNavigationProp<OwnerShopStackParamList>>();
  const { selectedSalonId } = useSalon();
  const { t, language } = useLanguage();
  const shop = useShopLink(selectedSalonId);
  const [relation, setRelation] = useState<'' | CustomerRelation>('');
  const [items, setItems] = useState<CustomerRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const loadPage = useCallback(
    (offset: string | undefined, append: boolean) => {
      if (!selectedSalonId) return Promise.resolve();
      if (append) setLoadingMore(true);
      const params = new URLSearchParams({ limit: '20' });
      // The existing/new split is answered by the server-side directory; everyone keeps the list that also shows dues.
      if (relation) params.set('relation', relation);
      if (offset) params.set(relation ? 'cursor' : 'offset', offset);
      const path = relation ? `${customersPath(selectedSalonId)}/${DASHBOARD_PATHS.customerDirectory}` : customersPath(selectedSalonId);
      const run = ++latest.current;
      return apiFetch<PaginatedResult<OwnerCustomerSummaryDto> | OwnerCustomerDirectoryPageDto>(`${path}?${params}`)
        .then((result) => {
          if (run !== latest.current) return; // another filter was chosen meanwhile
          setError(null);
          setItems((prev) => (append ? [...prev, ...result.items] : result.items));
          setNextCursor(result.nextCursor);
        })
        .catch((err: unknown) => {
          if (run === latest.current) setError(err instanceof ApiError ? err.message : t.couldNotLoadCustomers);
        })
        .finally(() => {
          if (run !== latest.current) return;
          setLoading(false);
          setLoadingMore(false);
          setRefreshing(false);
        });
    },
    [selectedSalonId, relation],
  );

  useFocusEffect(
    useCallback(() => {
      void loadPage(undefined, false);
    }, [loadPage]),
  );

  if (!selectedSalonId) {
    return (
      <Screen scroll={false}>
        <EmptyState title={t.selectShopTitle} message={t.chooseShopHint} />
      </Screen>
    );
  }

  return (
    <Screen refreshing={refreshing} onRefresh={() => { setRefreshing(true); void loadPage(undefined, false); }}>
      <SectionHeader eyebrow={t.ownerEyebrow} title={t.customersTitle} subtitle={t.customersSubtitle} />
      <WinBackPanel key={`back-${selectedSalonId}`} salonId={selectedSalonId} shop={shop} />
      <KnownCustomersPanel key={selectedSalonId} salonId={selectedSalonId} shop={shop} onChanged={() => void loadPage(undefined, false)} />
      <View style={styles.chips}>
        {RELATIONS.map((r) => (
          <Pressable
            key={r.value || 'everyone'}
            accessibilityRole="button"
            accessibilityState={{ selected: relation === r.value }}
            onPress={() => { if (relation !== r.value) { setItems([]); setNextCursor(null); setLoading(true); setRelation(r.value); } }}
            style={[styles.chip, relation === r.value && styles.chipOn]}
          >
            <Text style={styles.chipText}>{readsHindi(language) ? hiText(r.hi) : r.en}</Text>
          </Pressable>
        ))}
      </View>
      {error && <InlineError message={error} />}
      {loading ? (
        <Skeleton style={styles.skeleton} />
      ) : items.length === 0 ? (
        <EmptyState title={t.noCustomersYetTitle} message={t.noCustomersYetHint} />
      ) : (
        items.map((c) => (
          <Pressable
            key={c.customerId}
            style={styles.row}
            onPress={() => navigation.navigate('OwnerCustomerDetail', { customerId: c.customerId })}
          >
            <View style={styles.rowBody}>
              <Text style={styles.rowTitle}>{c.phone ?? c.email ?? t.noContactOnFile}</Text>
              <Text style={styles.rowMeta}>
                {c.completedCount} {t.statusCompleted} · {c.cancelledCount} {t.statusCancelled} · {c.noShowCount} {t.statusNoShow}
              </Text>
              {(c.outstandingTotalAmount ?? 0) > 0 && (
                <Text style={styles.dueText}>{formatMoney(c.outstandingTotalAmount ?? 0, c.currency)}{t.outstandingSuffix}</Text>
              )}
            </View>
            {c.segment && <Text style={styles.segmentBadge}>{segmentLabel(t, c.segment)}</Text>}
          </Pressable>
        ))
      )}
      {nextCursor && (
        <Button
          title={loadingMore ? t.loading : t.loadMore}
          variant="outline"
          onPress={() => void loadPage(nextCursor, true)}
          loading={loadingMore}
          style={styles.loadMoreButton}
        />
      )}
      <GuestCustomersPanel key={`guests-${selectedSalonId}`} salonId={selectedSalonId} refreshing={refreshing} />
    </Screen>
  );
}

const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  skeleton: { height: 90, borderRadius: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginVertical: space[3] },
  chip: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: color.border, borderRadius: 22, paddingHorizontal: space[3], backgroundColor: surface.card },
  chipOn: { borderColor: color.accent, backgroundColor: color.accentSoft },
  chipText: { fontFamily: font.bodyMedium, color: color.ink, fontSize: fontSize.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: 12,
    padding: space[4],
    marginBottom: space[3],
  },
  rowBody: { flex: 1, paddingRight: space[2] },
  rowTitle: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.ink },
  rowMeta: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginTop: 2 },
  dueText: { fontFamily: font.bodyBold, fontSize: fontSize.xs, color: color.gold, marginTop: 4 },
  segmentBadge: {
    fontFamily: font.bodyBold,
    fontSize: 10,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: color.muted,
  },
  loadMoreButton: { marginTop: space[2], marginBottom: space[6] },
});
