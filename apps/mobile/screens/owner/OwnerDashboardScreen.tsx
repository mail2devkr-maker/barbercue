import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useIsFocused, useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { ASSISTANT_PATHS, DASHBOARD_PATHS, type AssistantAccessDto, type PhotoDto, type SalonWorkplaceDto } from '@barbercue/shared';
import { apiFetch } from '../../lib/api';
import { useSalon } from '../../lib/salon-context';
import { useUnreadNotificationCount } from '../../lib/notifications';
import { useLanguage } from '../../lib/language-context';
import { pickCoverPhoto } from '../../lib/owner-dashboard-layout';
import { periodRange, shopStatus } from '../../lib/owner-dashboard';
import { font, fontSize, lineHeightFor, radius, space } from '../../lib/theme';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../lib/theme-mode';
import { EmptyState, InlineError, NotificationBell, PremiumScreen, SafeImage, Skeleton } from '../../components/ui';
import { useBrandBarActions } from '../../components/TopBrandBar';
import { salonPath, useInsightsData, useOverviewData } from '../../components/owner/dashboard/data';
import { InsightsTab, type PeriodChoice } from '../../components/owner/dashboard/InsightsTab';
import { OverviewTab } from '../../components/owner/dashboard/OverviewTab';
import { BrandIcon, goodFor, Segments, TextLink, useSay } from '../../components/owner/dashboard/parts';
import { dashboardTargets, type DashboardTargets } from '../../components/owner/dashboard/targets';
import type { OwnerTabParamList } from '../../navigation/OwnerNavigator';

type TabId = 'overview' | 'insights';

/**
 * The owner's dashboard: Overview (what needs doing now) and Insights (how the shop is doing). The shop is opened
 * and closed on the Manage Shop page; here its status is only shown.
 */
export default function OwnerDashboardScreen() {
  const styles = useThemedStyles(makeStyles);
  const navigation = useNavigation<BottomTabNavigationProp<OwnerTabParamList>>();
  const go = useMemo(() => dashboardTargets(navigation), [navigation]);
  const { workplaces, loading, error, selectedSalonId, selectedSalon, selectSalon, reload } = useSalon();
  const { t } = useLanguage();
  const { say } = useSay();
  const [tab, setTab] = useState<TabId>('overview');
  const [period, setPeriod] = useState<PeriodChoice>({ id: 'weekly', custom: null });
  const [refreshing, setRefreshing] = useState(false);

  const owner = selectedSalon?.isOwner !== false;
  const overview = useOverviewData(selectedSalonId, owner, say('Could not load the overview.', 'जानकारी लोड नहीं हुई।'));
  // Until the overview says otherwise, India's single zone: the same fallback the server uses.
  const timeZone = overview.overview?.timezone ?? (overview.overviewError ? 'Asia/Kolkata' : null);
  const today = timeZone ? periodRange('daily', timeZone, null).to : null;
  const range = useMemo(
    () => (timeZone && today ? periodRange(period.id, timeZone, period.custom) : null),
    [timeZone, today, period],
  );
  const insights = useInsightsData(selectedSalonId, range, owner && tab === 'insights');

  useHeaderActions(go, selectedSalonId);

  // The shop's own status can change while the app sits in the background.
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') reloadRef.current(); });
    return () => sub.remove();
  }, []);

  async function refresh() {
    setRefreshing(true);
    reload();
    await Promise.all([overview.reload(), tab === 'insights' ? insights.reload() : undefined]);
    setRefreshing(false);
  }

  if (loading && workplaces.length === 0) {
    return (
      <PremiumScreen>
        <Skeleton style={styles.skeleton} />
      </PremiumScreen>
    );
  }
  if (error && workplaces.length === 0) {
    return (
      <PremiumScreen scroll={false}>
        <InlineError message={error} />
        <TextLink title={t.tryAgain} onPress={reload} />
      </PremiumScreen>
    );
  }
  if (workplaces.length === 0) {
    return (
      <PremiumScreen scroll={false}>
        <EmptyState title={t.noShopsYetTitle} message={t.registerShopHint} />
      </PremiumScreen>
    );
  }

  return (
    <PremiumScreen refreshing={refreshing} onRefresh={() => void refresh()} contentStyle={styles.content}>
      {error ? <InlineError message={error} /> : null}
      {workplaces.length > 1 && (
        <View style={styles.pickerRow}>
          {workplaces.map((w) => (
            <Pressable key={w.id} accessibilityRole="button" accessibilityState={{ selected: w.id === selectedSalonId }} style={[styles.pickerChip, w.id === selectedSalonId && styles.pickerChipActive]} onPress={() => selectSalon(w.id)}>
              <Text style={[styles.pickerChipText, w.id === selectedSalonId && styles.pickerChipTextActive]}>{w.name}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {selectedSalon && selectedSalonId ? (
        <>
          <ShopHeader salon={selectedSalon} withinHours={overview.overview?.withinOpeningHours ?? null} go={go} />
          <Segments<TabId> items={[{ id: 'overview', label: say('Overview', 'ओवरव्यू') }, { id: 'insights', label: say('Insights', 'इनसाइट्स') }]} value={tab} onChange={setTab} />
          {tab === 'overview' ? (
            <OverviewTab key={selectedSalonId} salonId={selectedSalonId} owner={owner} state={overview} go={go} />
          ) : owner ? (
            <InsightsTab key={selectedSalonId} timeZone={timeZone} state={insights} overview={overview.overview} period={period} onPeriod={setPeriod} go={go} />
          ) : (
            <Text style={styles.note}>{say('Insights are shown only to the owner of this shop.', 'इनसाइट्स सिर्फ़ इस दुकान के मालिक को दिखती हैं।')}</Text>
          )}
        </>
      ) : (
        <EmptyState title={t.selectShopTitle} message={say('Choose one of your shops above.', 'ऊपर से अपनी दुकान चुनें।')} />
      )}
    </PremiumScreen>
  );
}

/** Name, own cover photo when there is one, and whether the shop is open. Tapping it opens Manage Shop. */
function ShopHeader({ salon, withinHours, go }: { salon: SalonWorkplaceDto; withinHours: boolean | null; go: DashboardTargets }) {
  const styles = useThemedStyles(makeStyles);
  const tokens = useThemeTokens();
  const { fastQue } = tokens;
  const { say } = useSay();
  const [photo, setPhoto] = useState<PhotoDto | null>(null);
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      apiFetch<PhotoDto[]>(salonPath(salon.id, DASHBOARD_PATHS.photos))
        .then((photos) => { if (!cancelled) setPhoto(pickCoverPhoto(photos)); })
        .catch(() => { if (!cancelled) setPhoto(null); });
      return () => { cancelled = true; };
    }, [salon.id]),
  );
  const status = shopStatus(salon, withinHours);
  const words = {
    open: say('Open', 'खुली है'),
    outsideHours: say('Closed now · outside opening hours', 'अभी बंद · खुलने के समय से बाहर'),
    closedToday: say('Closed for today', 'आज के लिए बंद'),
    closed: say('Closed', 'बंद है'),
  }[status];
  const tint = status === 'open' ? goodFor(tokens) : status === 'outsideHours' ? fastQue.warning : fastQue.error;
  return (
    <View style={styles.header}>
      {photo ? (
        <Pressable accessibilityRole="button" accessibilityLabel={say('Photos and videos', 'फ़ोटो और वीडियो')} onPress={go.photos}>
          <SafeImage url={photo.url} alt={photo.altText ?? `${salon.name} cover photo`} style={styles.photo} />
        </Pressable>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel={`${salon.name}. ${words}. ${say('Opens Manage Shop', 'दुकान प्रबंधन खोलता है')}`} onPress={go.shopStatus} style={({ pressed }) => [styles.headerText, pressed && styles.pressed]}>
        <Text accessibilityRole="header" style={styles.name} numberOfLines={2}>{salon.name}</Text>
        <View style={styles.status}>
          <View style={[styles.dot, { backgroundColor: tint }]} />
          <Text style={[styles.statusText, { color: tint }]}>{words}</Text>
        </View>
      </Pressable>
    </View>
  );
}

/** The assistant and notification buttons in the brand bar, while the dashboard is the page in front. */
function useHeaderActions(go: DashboardTargets, salonId: string | null) {
  const focused = useIsFocused();
  const unread = useUnreadNotificationCount();
  const { language } = useLanguage();
  const [assistant, setAssistant] = useState(false);
  // Fail closed like the floating launcher this replaces here: only when the server enables it for this user.
  useEffect(() => {
    let active = true;
    apiFetch<AssistantAccessDto>(`${ASSISTANT_PATHS.assistant}/${ASSISTANT_PATHS.access}`)
      .then((access) => { if (active) setAssistant(access?.enabled === true); })
      .catch(() => { if (active) setAssistant(false); });
    return () => { active = false; };
  }, []);
  const actions = useMemo(
    () => (focused ? (
      <>
        {assistant ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Open FastQue Assistant" onPress={() => go.assistant(salonId)} style={({ pressed }) => [barStyles.button, pressed && barStyles.pressed]} testID="assistant-header-button">
            <BrandIcon name="sparkle" size={30} />
          </Pressable>
        ) : null}
        <View style={barStyles.button}><NotificationBell tone="onBrandBar" unreadCount={unread} onPress={go.notifications} /></View>
      </>
    ) : null),
    // The bell reads its label in the current language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [focused, assistant, unread, go, salonId, language],
  );
  useBrandBarActions(actions);
}

const barStyles = StyleSheet.create({
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
});

const makeStyles = ({ fastQue, resolved }: ThemeTokens) => StyleSheet.create({
  // Clear of the floating theme button at the bottom left.
  content: { gap: space[3], paddingBottom: 84 },
  skeleton: { height: 140, borderRadius: radius.lg },
  note: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textMuted },
  pickerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  pickerChip: { minHeight: 40, justifyContent: 'center', alignItems: 'center', paddingVertical: space[2], paddingHorizontal: space[3], borderRadius: radius.pill, borderWidth: 1, borderColor: fastQue.border },
  pickerChipActive: { borderColor: fastQue.pink, backgroundColor: resolved === 'light' ? 'rgba(209,8,111,0.08)' : 'rgba(242,41,125,0.14)' },
  pickerChipText: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textMuted },
  pickerChipTextActive: { fontFamily: font.bodyBold, color: fastQue.text },
  header: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  headerText: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
  photo: { width: 56, height: 56, borderRadius: 14 },
  name: { fontFamily: font.displaySemiBold, fontSize: 26, lineHeight: 36, color: fastQue.text },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  statusText: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm) },
  pressed: { opacity: 0.75 },
});
