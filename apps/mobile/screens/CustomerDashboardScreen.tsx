import { useCallback, useState } from 'react';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { CompositeNavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import {
  CREDITS_PATHS,
  Language,
  NOTIFICATION_PATHS,
  QUEUE_ENTRIES_PATH,
  RECENTLY_VIEWED_PATHS,
  REVIEW_PATHS,
  formatBookingArrivalTime,
  formatMoney,
  notificationTypeLabel,
  type BookingDetailDto,
  type CustomerCreditBalanceDto,
  type CustomerReviewDto,
  type NotificationDto,
  type PaginatedResult,
  type QueueEntryDetailDto,
  type RecentSalonDto,
  isCustomerActivityType,
} from '@barbercue/shared';
import { apiFetch } from '../lib/api';
import { directionsUrl } from '../lib/booking-actions';
import { isCreditsEnabled } from '../lib/feature-flags';
import { useLanguage } from '../lib/language-context';
import { greetingText, lastViewedLabel, nextBookingPath, pickNextBooking, reviewItems, salonProfileParams, starsText } from '../lib/customer-dashboard';
import { color, font, fontSize, radius, space } from '../lib/theme';
import { Button, Card, SafeImage, Screen, Skeleton } from '../components/ui';
import { PremiumHero } from '../components/dashboard/PremiumHero';
import { DASHBOARD_ART, FloatingArt } from '../components/dashboard/FloatingArt';
import { QueueStatusPanel } from '../components/QueueStatusPanel';
import { GradientView } from '../components/ui/GradientView';
import type { AccountStackParamList, TabParamList } from '../navigation/types';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../lib/theme-mode';

type Nav = CompositeNavigationProp<NativeStackNavigationProp<AccountStackParamList, 'CustomerDashboard'>, BottomTabNavigationProp<TabParamList>>;
type Load<T> = { state: 'loading' } | { state: 'error' } | { state: 'ready'; data: T };

/**
 * Customer dashboard on mobile: website parity with /account (built by Nitesh, live on the web since
 * 14 Nov). Every figure is the customer's own data; each card loads on its own, so one failing
 * request never blanks the rest. JS only: no new native module (the website's map view needs a
 * native map and stays web-only; salons here open their directions in the maps app instead).
 */
export default function CustomerDashboardScreen() {
  const { color } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const navigation = useNavigation<Nav>();
  const { language } = useLanguage();
  const hi = language === Language.HI;
  const [queue, setQueue] = useState<QueueEntryDetailDto | null>(null);
  const [next, setNext] = useState<Load<BookingDetailDto | null>>({ state: 'loading' });
  const [credits, setCredits] = useState<Load<number>>({ state: 'loading' });
  const [recent, setRecent] = useState<Load<RecentSalonDto[]>>({ state: 'loading' });
  const [reviews, setReviews] = useState<Load<CustomerReviewDto[]>>({ state: 'loading' });
  const [activity, setActivity] = useState<Load<NotificationDto[]>>({ state: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const creditsOn = isCreditsEnabled();

  const load = useCallback(() => {
    apiFetch<QueueEntryDetailDto | null>(`${QUEUE_ENTRIES_PATH}/mine/active`).then(setQueue).catch(() => undefined);
    apiFetch<PaginatedResult<BookingDetailDto>>(nextBookingPath())
      .then((page) => setNext({ state: 'ready', data: pickNextBooking(page.items) }))
      .catch(() => setNext({ state: 'error' }));
    if (creditsOn) {
      apiFetch<CustomerCreditBalanceDto>(`${CREDITS_PATHS.credits}/${CREDITS_PATHS.balance}`)
        .then((r) => setCredits({ state: 'ready', data: r.balance }))
        .catch(() => setCredits({ state: 'error' }));
    }
    apiFetch<RecentSalonDto[]>(RECENTLY_VIEWED_PATHS.recentlyViewed)
      .then((items) => setRecent({ state: 'ready', data: items.slice(0, 3) }))
      .catch(() => setRecent({ state: 'error' }));
    apiFetch<CustomerReviewDto[] | PaginatedResult<CustomerReviewDto>>(`${REVIEW_PATHS.reviews}/${REVIEW_PATHS.mine}`)
      .then((body) => setReviews({ state: 'ready', data: reviewItems(body).slice(0, 2) }))
      .catch(() => setReviews({ state: 'error' }));
    apiFetch<{ items: NotificationDto[] }>(`${NOTIFICATION_PATHS.notifications}/${NOTIFICATION_PATHS.mine}`)
      .then((r) => setActivity({ state: 'ready', data: r.items.filter((n) => isCustomerActivityType(n.type)).slice(0, 5) }))
      .catch(() => setActivity({ state: 'error' }))
      .finally(() => setRefreshing(false));
  }, [creditsOn]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Owner video (3 Dec): no hint line under the titles.
  const quick: Array<{ key: string; title: string; art: ImageSourcePropType; onPress: () => void }> = [
    {
      key: 'book',
      title: hi ? 'अपॉइंटमेंट बुक करें' : 'Book an Appointment',
      art: DASHBOARD_ART.calendar,
      onPress: () => navigation.navigate('SearchTab', { screen: 'SalonSearch', initial: false }),
    },
    {
      key: 'queue',
      title: hi ? 'लाइव क्यू जॉइन करें' : 'Join Live Queue',
      art: DASHBOARD_ART.live,
      onPress: () => navigation.navigate('QueueTab', { screen: 'QueueHome', initial: false }),
    },
    {
      key: 'appts',
      title: hi ? 'मेरे अपॉइंटमेंट' : 'View Appointments',
      art: DASHBOARD_ART.calendar,
      onPress: () => navigation.navigate('BookingsTab', { screen: 'MyBookings', initial: false }),
    },
    ...(creditsOn
      ? [{ key: 'rewards', title: hi ? 'मेरे रिवॉर्ड' : 'My Rewards', art: DASHBOARD_ART.gift, onPress: () => navigation.navigate('AccountTab', { screen: 'CreditsHistory', initial: false }) }]
      : []),
  ];

  const nextBooking = next.state === 'ready' ? next.data : null;
  const arrival = nextBooking ? formatBookingArrivalTime(nextBooking.slotStart, nextBooking.salonTimezone) : null;

  return (
    <Screen scroll={false}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={color.accent} colors={[color.accent]} />}
      >
        <PremiumHero
          eyebrow={hi ? 'डैशबोर्ड' : 'DASHBOARD'}
          greeting={greetingText(new Date().getHours(), language)}
          subtitle={hi ? 'अपने अगले शानदार लुक के लिए तैयार?' : 'Ready for your next great look?'}
        />

        <View style={styles.quickGrid}>
          {quick.map((q, i) => {
            const wide = i >= 2;
            return (
              <Pressable
                key={q.key}
                style={({ pressed }) => [premium.quickCard, i === 1 && premium.quickPink, wide && premium.quickWide, pressed && premium.pressed]}
                onPress={q.onPress}
                accessibilityRole="button"
                accessibilityLabel={q.title}
              >
                {/* Owner video (3 Dec): the title sits BELOW the icon (it was drawn over it), smaller icon. */}
                <FloatingArt source={q.art} size={wide ? 44 : 48} delay={i * 350} style={wide ? premium.artWide : premium.art} />
                <View style={wide ? premium.wideText : undefined}>
                  <Text style={premium.quickTitle}>{q.title}</Text>
                </View>
                <View style={premium.go}><Text style={premium.goText}>›</Text></View>
              </Pressable>
            );
          })}
        </View>

        {queue && (
          <Card style={styles.card}>
            <Text style={styles.cardTitle}>{hi ? 'आपकी लाइव क्यू' : 'Your Live Queue'}</Text>
            <QueueStatusPanel entry={queue} onEntryChange={setQueue} />
            <Button title={hi ? 'लाइव क्यू ट्रैक करें' : 'Track live queue'} variant="outline" onPress={() => navigation.navigate('QueueTab', { screen: 'QueueHome', initial: false })} style={styles.action} />
          </Card>
        )}

        <View style={premium.nextCard}>
          {/* Owner reference: title left, date/time pill right, in one slim ribbon. */}
          <View style={premium.ribbon}>
            <Text style={premium.ribbonText} numberOfLines={1}>{hi ? 'आपका अगला अपॉइंटमेंट' : 'Your Next Appointment'}</Text>
            {nextBooking && arrival ? (
              <View style={premium.whenPill}>
                <Text style={premium.whenText} numberOfLines={1}>{`${arrival.date} · ${arrival.time}${arrival.isDeviceLocalTimezone ? '' : hi ? ' (दुकान का समय)' : ' (shop time)'}`}</Text>
              </View>
            ) : null}
          </View>
          <View style={premium.nextBody}>
            {next.state === 'loading' && <Skeleton style={styles.skeleton} />}
            {next.state === 'error' && <Text style={premium.nextMeta}>{hi ? 'अपॉइंटमेंट अभी लोड नहीं हो सके।' : "Couldn't load your appointments."}</Text>}
            {nextBooking && arrival && (
              <>
                <Text style={premium.salon}>{nextBooking.salonName}</Text>
                <Text style={premium.nextMeta}>{nextBooking.services.map((s) => s.name).join(' + ') || nextBooking.serviceName}</Text>
                {nextBooking.preferredStaffName ? <Text style={premium.nextMeta}>{`${hi ? 'साथ में' : 'With'} ${nextBooking.preferredStaffName}`}</Text> : null}
                <View style={premium.pricePill}>
                  <Text style={premium.priceText}>{formatMoney(nextBooking.payableAmount, nextBooking.currency)}</Text>
                </View>
                <View style={styles.actionRow}>
                  <Pressable
                    style={({ pressed }) => [premium.btnDark, pressed && premium.pressed]}
                    accessibilityRole="button"
                    onPress={() => navigation.navigate('BookingsTab', { screen: 'MyBookings', initial: false })}
                  >
                    <Text style={premium.btnDarkText}>{hi ? 'विवरण' : 'View Details'}</Text>
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [premium.btnGold, pressed && premium.pressed]}
                    accessibilityRole="button"
                    onPress={() => void Linking.openURL(directionsUrl(nextBooking))}
                  >
                    <Text style={premium.btnGoldText}>{hi ? 'दिशा' : 'Directions'}</Text>
                  </Pressable>
                </View>
              </>
            )}
            {next.state === 'ready' && !nextBooking && (
              <>
                <Text style={premium.nextMeta}>{hi ? 'आपका अगला शानदार लुक इंतज़ार कर रहा है।' : 'Your next great look is waiting.'}</Text>
                <Pressable
                  style={({ pressed }) => [premium.btnGold, premium.btnSolo, pressed && premium.pressed]}
                  accessibilityRole="button"
                  onPress={() => navigation.navigate('SearchTab', { screen: 'SalonSearch', initial: false })}
                >
                  <Text style={premium.btnGoldText}>{hi ? 'सैलून ढूँढें' : 'Find a Salon'}</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>

        {creditsOn && (
          <Card style={styles.card}>
            <View style={premium.titleRow}>
              <FloatingArt source={DASHBOARD_ART.gift} size={40} delay={500} />
              <Text style={[styles.cardTitle, premium.titleFlex]}>{hi ? 'आपके रिवॉर्ड' : 'Your Rewards'}</Text>
            </View>
            {credits.state === 'loading' && <Skeleton style={styles.skeletonSm} />}
            {credits.state === 'error' && <Text style={styles.meta}>{hi ? 'क्रेडिट अभी लोड नहीं हो सके।' : "Couldn't load your credits right now."}</Text>}
            {credits.state === 'ready' && (
              <>
                <Text style={styles.big}>{formatMoney(credits.data, 'INR', 'IN')}</Text>
                <Text style={styles.meta}>{hi ? 'FastQue क्रेडिट उपलब्ध' : 'FastQue Credits available'}</Text>
              </>
            )}
            <Button title={hi ? 'रिवॉर्ड देखें' : 'View Rewards'} variant="outline" onPress={() => navigation.navigate('AccountTab', { screen: 'CreditsHistory', initial: false })} style={styles.action} />
          </Card>
        )}

        <Card style={styles.card}>
          {/* Owner reference image: purple/pink banner — gift, "Let's get you back!", robot. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hi ? 'जहाँ छोड़ा था वहीं से' : 'Pick up where you left off'}
            onPress={() => navigation.navigate('AccountTab', { screen: 'RecentlyViewed', initial: false })}
            style={({ pressed }) => [premium.backBanner, pressed && premium.pressed]}
          >
            <GradientView colors={['#3a0f6e', '#7a1fa8', '#d1086f']} stops={[0, 0.55, 1]} style={premium.backBannerFill}>
              <FloatingArt source={DASHBOARD_ART.gift} size={52} delay={300} />
              <View style={premium.backBannerText}>
                <Text style={premium.backBannerKicker}>{hi ? 'जहाँ छोड़ा था वहीं से…' : 'Pick up where you left off…'}</Text>
                <Text style={premium.backBannerTitle}>{hi ? 'चलिए वापस चलें!' : 'Let’s get you back!'}</Text>
              </View>
              <FloatingArt source={DASHBOARD_ART.robot} size={56} delay={900} />
            </GradientView>
          </Pressable>
          {recent.state === 'loading' && <Skeleton style={styles.skeleton} />}
          {recent.state === 'error' && <Text style={styles.meta}>{hi ? 'हाल में देखे सैलून लोड नहीं हो सके।' : "Couldn't load your recently viewed salons."}</Text>}
          {recent.state === 'ready' && recent.data.length === 0 && (
            <Text style={styles.meta}>{hi ? 'जो सैलून आप देखेंगे वे यहाँ दिखेंगे।' : 'Salons you look at will show up here.'}</Text>
          )}
          {recent.state === 'ready' && recent.data.map((s) => (
            <Pressable key={s.id} style={styles.recentRow} accessibilityRole="button" accessibilityLabel={s.name}
              onPress={() => navigation.navigate('SearchTab', { screen: 'SalonProfile', params: salonProfileParams(s), initial: false })}>
              <SafeImage url={s.coverPhotoUrl} alt={s.name} style={styles.thumb} />
              <View style={styles.recentBody}>
                <Text style={styles.recentName} numberOfLines={1}>{s.name}</Text>
                <Text style={styles.meta} numberOfLines={1}>{lastViewedLabel(s.viewedAt, language)}</Text>
              </View>
            </Pressable>
          ))}
          <Button title={hi ? 'सारे हाल में देखे गए' : 'All recently viewed'} variant="outline" onPress={() => navigation.navigate('AccountTab', { screen: 'RecentlyViewed', initial: false })} style={styles.action} />
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>{hi ? 'मेरी समीक्षाएँ' : 'My Reviews'}</Text>
          {reviews.state === 'loading' && <Skeleton style={styles.skeleton} />}
          {reviews.state === 'error' && <Text style={styles.meta}>{hi ? 'समीक्षाएँ लोड नहीं हो सकीं।' : "Couldn't load your reviews."}</Text>}
          {reviews.state === 'ready' && reviews.data.length === 0 && (
            <Text style={styles.meta}>{hi ? 'विज़िट पूरी होने के बाद आप सैलून की समीक्षा लिख सकते हैं।' : 'After a visit is completed you can review the salon.'}</Text>
          )}
          {reviews.state === 'ready' && reviews.data.map((r) => (
            <View key={r.id} style={styles.reviewRow}>
              <Text style={styles.recentName}>{r.salonName}</Text>
              <Text style={styles.stars}>{starsText(r.rating)}</Text>
              {r.comment ? <Text style={styles.meta} numberOfLines={2}>{r.comment}</Text> : null}
            </View>
          ))}
          <Button title={hi ? 'सारी समीक्षाएँ' : 'All reviews'} variant="outline" onPress={() => navigation.navigate('AccountTab', { screen: 'MyReviews', initial: false })} style={styles.action} />
        </Card>

        <Card style={styles.card}>
          <Text style={styles.cardTitle}>{hi ? 'हाल की गतिविधि' : 'Recent Activity'}</Text>
          {activity.state === 'loading' && <Skeleton style={styles.skeleton} />}
          {activity.state === 'error' && <Text style={styles.meta}>{hi ? 'गतिविधि लोड नहीं हो सकी।' : "Couldn't load recent activity."}</Text>}
          {activity.state === 'ready' && activity.data.length === 0 && (
            <Text style={styles.meta}>{hi ? 'बुकिंग अपडेट, क्यू अलर्ट और क्रेडिट यहाँ दिखेंगे।' : 'Booking updates, queue alerts and credits will show up here.'}</Text>
          )}
          {activity.state === 'ready' && activity.data.map((n) => (
            <View key={n.id} style={styles.activityRow}>
              <Text style={[styles.activityText, !n.readAt && styles.activityUnread]} numberOfLines={1}>{notificationTypeLabel(language, n.type)}</Text>
              <Text style={styles.meta}>{lastViewedLabel(n.createdAt, language)}</Text>
            </View>
          ))}
          <Button title={hi ? 'सारी सूचनाएँ' : 'All notifications'} variant="outline" onPress={() => navigation.navigate('AccountTab', { screen: 'Notifications', initial: false })} style={styles.action} />
        </Card>
        <View style={styles.bottom} />
      </ScrollView>
    </Screen>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3], marginBottom: space[4] },
  card: { marginBottom: space[3] },
  cardTitle: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, color: color.ink, marginBottom: space[2] },
  big: { fontFamily: font.displaySemiBold, fontSize: fontSize.lg, color: color.ink },
  meta: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: color.muted, marginTop: 2 },
  action: { marginTop: space[3] },
  actionRow: { flexDirection: 'row', gap: space[2], marginTop: space[3] },
  skeleton: { height: 96, borderRadius: radius.sm },
  skeletonSm: { height: 56, borderRadius: radius.sm },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[2] },
  thumb: { width: 48, height: 48, borderRadius: radius.sm },
  recentBody: { flex: 1 },
  recentName: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.ink },
  reviewRow: { paddingVertical: space[2], borderTopWidth: 1, borderTopColor: color.border },
  stars: { fontSize: fontSize.sm, color: color.accent },
  activityRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: space[2], borderTopWidth: 1, borderTopColor: color.border, gap: space[2] },
  activityText: { flex: 1, fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: color.ink },
  activityUnread: { fontFamily: font.bodySemiBold },
  bottom: { height: space[6] },
});

// Premium panels keep their own black / purple / gold / neon-pink palette in both themes.
const premium = StyleSheet.create({
  quickCard: {
    flexBasis: '47%',
    flexGrow: 1,
    minHeight: 118,
    justifyContent: 'space-between',
    padding: 14,
    paddingRight: 48,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(139,61,255,0.75)',
    backgroundColor: '#1f0c3b',
    shadowColor: '#8b3dff',
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
    overflow: 'hidden',
  },
  quickPink: { borderColor: 'rgba(255,46,147,0.8)', backgroundColor: '#330a26', shadowColor: '#ff2e93' },
  quickWide: { flexBasis: '100%', minHeight: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start' },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.92 },
  art: { marginBottom: 10 },
  artWide: { marginRight: 12 },
  wideText: { flex: 1 },
  quickTitle: { fontFamily: font.bodySemiBold, fontSize: 16, lineHeight: 20, color: '#ffffff' },
  go: {
    position: 'absolute',
    right: 10,
    bottom: 12,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f6c453',
    shadowColor: '#f6c453',
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 4,
  },
  goText: { fontSize: 22, lineHeight: 24, fontWeight: '900', color: '#1b0f00', marginTop: -2 },
  nextCard: {
    marginBottom: space[3],
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#d9a43a',
    backgroundColor: '#140d05',
    overflow: 'hidden',
    shadowColor: '#c98a12',
    shadowOpacity: 0.3,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  // Owner video (3 Dec): the block was too tall — tighter ribbon, padding, type and buttons.
  ribbon: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, backgroundColor: '#f0b840', paddingVertical: 6, paddingHorizontal: 12 },
  ribbonText: { flexShrink: 1, fontFamily: font.bodySemiBold, fontSize: 14, color: '#1b0f00' },
  nextBody: { paddingHorizontal: 14, paddingVertical: 10 },
  whenPill: { flexShrink: 0, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: 'rgba(27,15,0,0.85)' },
  whenText: { fontFamily: font.bodySemiBold, fontSize: 12, color: '#ffffff' },
  salon: { fontFamily: font.displaySemiBold, fontSize: 18, color: '#ffffff' },
  nextMeta: { fontFamily: font.bodyRegular, fontSize: 13, color: 'rgba(255,244,222,0.85)', marginTop: 2 },
  pricePill: { alignSelf: 'flex-start', marginTop: 6, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 2, backgroundColor: '#f6c453' },
  priceText: { fontFamily: font.bodySemiBold, fontSize: 15, color: '#1b0f00' },
  btnDark: { flex: 1, minHeight: 40, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(246,196,83,0.6)', backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
  btnDarkText: { fontFamily: font.bodySemiBold, fontSize: 15, color: '#ffffff' },
  btnGold: { flex: 1, minHeight: 40, borderRadius: 14, backgroundColor: '#f6c453', alignItems: 'center', justifyContent: 'center', shadowColor: '#f6c453', shadowOpacity: 0.45, shadowRadius: 10, elevation: 4 },
  btnGoldText: { fontFamily: font.bodySemiBold, fontSize: 15, color: '#1b0f00' },
  btnSolo: { flex: 0, alignSelf: 'flex-start', paddingHorizontal: 22, marginTop: space[3] },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginBottom: space[2] },
  backBanner: { borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,46,147,0.6)', marginBottom: space[2] },
  backBannerFill: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12 },
  backBannerText: { flex: 1 },
  backBannerKicker: { fontFamily: font.bodyRegular, fontSize: 13, color: 'rgba(255,255,255,0.9)' },
  backBannerTitle: { fontFamily: font.bodyBold, fontSize: 18, color: '#f6c453', marginTop: 2 },
  titleFlex: { flex: 1, marginBottom: 0 },
});
