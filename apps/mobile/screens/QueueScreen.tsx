import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { Language, QUEUE_ENTRIES_PATH, type QueueEntryDetailDto, type SalonListItemDto, readsHindi } from '@barbercue/shared';
import { apiFetch } from '../lib/api';
import { Skeleton, ErrorState, PremiumScreen } from '../components/ui';
import { QueueStatusPanel } from '../components/QueueStatusPanel';
import { QueueFeedbackCard } from '../components/queue/QueueFeedbackCard';
import { useLanguage } from '../lib/language-context';
import { font, space } from '../lib/theme';
import type { TabParamList } from '../navigation/types';
import { TabBackButton } from '../components/TabBackButton';
import { useThemeTokens } from '../lib/theme-mode';
import { FloatingArt } from '../components/dashboard/FloatingArt';
import { QUEUE_ART, RecommendedShops, useRecommendedShops, type ShopIntent } from '../components/queue/RecommendedShops';
import { hiText } from '../lib/hi-text';

const ACTIVE_QUEUE_STATUSES = new Set(['WAITING', 'CALLED', 'IN_SERVICE']);

export default function QueueScreen() {
  const navigation = useNavigation<BottomTabNavigationProp<TabParamList>>();
  const { t, language } = useLanguage();
  const hi = readsHindi(language);
  const [entry, setEntry] = useState<QueueEntryDetailDto | null>(null);
  // A just-finished Live Queue visit that still has no feedback: `mine/active` is empty after completion.
  const [pendingFeedbackId, setPendingFeedbackId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { shops, reload: reloadShops } = useRecommendedShops();
  // This screen sits on the dark-designed PremiumScreen, so its text uses that palette (never dark on dark).
  const { fastQue } = useThemeTokens();
  const ink = { color: fastQue.text };
  const muted = { color: fastQue.textSecondary };

  const load = useCallback(async (isRefresh: boolean) => {
    if (isRefresh) setRefreshing(true);
    setError(null);
    try {
      const active = await apiFetch<QueueEntryDetailDto | null>(`${QUEUE_ENTRIES_PATH}/mine/active`);
      setEntry(active && ACTIVE_QUEUE_STATUSES.has(active.status) ? active : null);
      if (active && ACTIVE_QUEUE_STATUSES.has(active.status)) {
        setPendingFeedbackId(null);
      } else {
        const pending = await apiFetch<{ id: string } | null>(`${QUEUE_ENTRIES_PATH}/mine/feedback-pending`).catch(() => null);
        setPendingFeedbackId(pending?.id ?? null);
      }
    } catch {
      setError(t.couldNotLoadQueueStatus);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load]),
  );

  function openShop(shop: SalonListItemDto, intent: ShopIntent) {
    navigation.navigate('SearchTab', {
      screen: 'SalonProfile',
      params: { countryCode: shop.countryCode, citySlug: shop.citySlug, salonSlug: shop.slug, intent },
    });
  }

  // Real numbers only: summed from the same discovery results the list shows.
  const ready = shops.state === 'ready' ? shops.data : null;
  const waiting = ready ? ready.reduce((sum, s) => sum + (s.waitingCount ?? 0), 0) : null;
  const openNow = ready ? ready.filter((s) => s.isOpenNow === true).length : null;

  return (
    <PremiumScreen
      refreshing={refreshing}
      onRefresh={() => {
        void load(true);
        void reloadShops();
      }}
    >
      <TabBackButton />
      <View style={styles.hero}>
        <View style={styles.heroText}>
          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <Text style={styles.livePillText}>{t.liveQueue}</Text>
          </View>
          <Text style={[styles.title, ink]} accessibilityRole="header">{t.queueStatusTitle}</Text>
          <Text style={[styles.subtitle, muted]}>{hi ? hiText('आपके पास के सैलून की लाइव जानकारी') : 'Real-time updates for your nearby shops'}</Text>
        </View>
        <FloatingArt source={QUEUE_ART.hero} size={132} style={styles.heroArt} />
      </View>

      {loading ? (
        <Skeleton style={{ height: 140, borderRadius: 20 }} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load(false)} />
      ) : entry ? (
        <QueueStatusPanel entry={entry} onEntryChange={setEntry} />
      ) : (
        <View style={styles.stats} testID="queue-stats">
          <View style={styles.statCell}>
            <View style={styles.ring}><Text style={styles.ringIcon}>👥</Text></View>
            <View style={styles.statTextWrap}>
              <Text style={styles.statNum}>{waiting ?? '—'}</Text>
              <Text style={styles.statLabel}>{hi ? hiText('पास में कतार में लोग') : 'People in queue nearby'}</Text>
            </View>
          </View>
          <View style={styles.divider} />
          <View style={styles.statCell}>
            <Text style={styles.clock}>🕒</Text>
            <View style={styles.statTextWrap}>
              <Text style={styles.statNum}>{openNow ?? '—'}</Text>
              <Text style={styles.statLabel}>{hi ? hiText('अभी खुले सैलून') : 'Shops open now'}</Text>
            </View>
          </View>
        </View>
      )}
      {!loading && !error && !entry && pendingFeedbackId && <QueueFeedbackCard entryId={pendingFeedbackId} />}
      {!loading && !error && !entry && (
        <Text style={[styles.noQueue, muted]}>{hi ? hiText('आप अभी किसी कतार में नहीं हैं। नीचे से कोई सैलून चुनें।') : "You're not in a queue right now. Pick a shop below."}</Text>
      )}

      <RecommendedShops
        shops={shops}
        onOpen={openShop}
        onSeeAll={() => navigation.navigate('SearchTab', { screen: 'SalonSearch' })}
      />
    </PremiumScreen>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'center', marginBottom: space[3] },
  heroText: { flex: 1, paddingRight: 6 },
  heroArt: { marginRight: -6 },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#e0217a',
  },
  liveDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#3ee07a' },
  livePillText: { fontFamily: font.bodySemiBold, fontSize: 13, color: '#ffffff' },
  title: { fontFamily: font.bodySemiBold, fontSize: 28, lineHeight: 34, color: '#ffffff', marginTop: 10 },
  subtitle: { fontFamily: font.bodyRegular, fontSize: 14, color: 'rgba(236,225,255,0.8)', marginTop: 4 },
  stats: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(139,61,255,0.6)',
    backgroundColor: '#1a0b31',
    shadowColor: '#8b3dff',
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  statCell: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  statTextWrap: { flex: 1 },
  ring: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 4,
    borderColor: '#ff2e93',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0b0613',
  },
  ringIcon: { fontSize: 22 },
  clock: { fontSize: 30 },
  statNum: { fontFamily: font.bodySemiBold, fontSize: 26, lineHeight: 30, color: '#ffffff' },
  statLabel: { fontFamily: font.bodyRegular, fontSize: 12, color: 'rgba(236,225,255,0.8)' },
  divider: { width: 1, alignSelf: 'stretch', backgroundColor: 'rgba(255,255,255,0.25)', marginHorizontal: 10 },
  noQueue: { fontFamily: font.bodyRegular, fontSize: 13, color: 'rgba(236,225,255,0.75)', marginTop: space[2] },
});
