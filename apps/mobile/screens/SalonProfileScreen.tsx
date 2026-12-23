import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { DISCOVERY_PATHS, Language, QUEUE_CLOSED_TODAY_MESSAGE, QUEUE_PAUSED_MESSAGE, SHOP_CLOSED_TODAY_MESSAGE, VERIFICATION_BADGE_CAPTION, formatMoney, salonOfferHeadline, searchSalonServices, summarizeServiceNames, readsHindi } from '@barbercue/shared';
import type { PublicSalonStatusDto, SalonProfileDto, ServiceDto } from '@barbercue/shared';
import { apiFetch, ApiError } from '../lib/api';
import { useRecordSalonView } from '../lib/record-salon-view';
import { color, fastQue, font, fontSize, radius, space } from '../lib/theme';
import { Skeleton, ErrorState, SafeImage, PhotoGalleryViewer, PremiumButton, PremiumScreen } from '../components/ui';
import { PublicSalonStatus } from '../components/PublicSalonStatus';
import { LiveQueueCard } from '../components/LiveQueueCard';
import { useLanguage } from '../lib/language-context';
import { AskOnWhatsApp } from '../components/whatsapp/AskOnWhatsApp';
import { shopChatWhatsAppText } from '../lib/whatsapp';
import type { SearchStackParamList } from '../navigation/types';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../lib/theme-mode';
import { hiText } from '../lib/hi-text';

type Props = NativeStackScreenProps<SearchStackParamList, 'SalonProfile'>;

// A wider, taller tile than a cramped grid thumbnail — big enough to actually read the photo at a
// glance in the horizontal strip, while still clearly implying "more to swipe to." 3:2 landscape,
// the same ratio real salon interior/work photos are usually shot in.
const PHOTO_TILE_WIDTH = 260;
const PHOTO_TILE_HEIGHT = 174;

// A per-person initial (not the generic "FQ" mark components/ui/SafeImage falls back to) reads
// better for a team member than a brand placeholder — kept as its own small component rather than
// SafeImage so a broken photoUrl degrades to the same initial-letter placeholder shown when there
// was never a photo at all, not a generic mark.
function TeamPhoto({ url, displayName }: { url: string | null; displayName: string }) {
  const styles = useThemedStyles(makeStyles);
  const [failed, setFailed] = useState(false);
  if (url && !failed) {
    return (
      <Image
        source={{ uri: url }}
        style={styles.teamPhoto}
        accessibilityLabel={displayName}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <View style={[styles.teamPhoto, styles.teamPhotoPlaceholder]}>
      <Text style={styles.teamPhotoInitial}>{displayName.charAt(0).toUpperCase()}</Text>
    </View>
  );
}

// Public discovery endpoint — same GET /salons/:countryCode/:citySlug/:salonSlug apps/web uses (B9).
export default function SalonProfileScreen({ route, navigation }: Props) {
  const { color } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useLanguage();
  const { countryCode, citySlug, salonSlug, selectedStyleName, offerId, offerTitle, intent } = route.params;
  const joinIntentHandled = useRef(false);
  const [salon, setSalon] = useState<SalonProfileDto | null>(null);
  const [publicStatus, setPublicStatus] = useState<PublicSalonStatusDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  // Multi-service booking core mission — the customer may select multiple services for ONE
  // appointment. Order is selection order (push on select, filter on deselect), the same array
  // shape carried forward as SelectedServiceParam[] through the rest of the booking wizard — the
  // backend independently re-derives combined duration/price from these ids, this is display-only.
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  // Finding a service in a long menu: name search plus category chips. Selections stay when hidden.
  const [serviceQuery, setServiceQuery] = useState('');
  const [serviceCategory, setServiceCategory] = useState<string | null>(null);

  function toggleService(id: string) {
    setSelectedServiceIds((current) =>
      current.includes(id) ? current.filter((existing) => existing !== id) : [...current, id],
    );
  }

  const load = useCallback(
    (isRefresh: boolean) => {
      isRefresh ? setRefreshing(true) : setLoading(true);
      setError(null);
      const profileRequest = apiFetch<SalonProfileDto>(`${DISCOVERY_PATHS.salons}/${countryCode}/${citySlug}/${salonSlug}`);
      const statusRequest = apiFetch<PublicSalonStatusDto>(
        `${DISCOVERY_PATHS.salons}/${countryCode}/${citySlug}/${salonSlug}/${DISCOVERY_PATHS.status}`,
      ).catch(() => null);
      return Promise.all([profileRequest, statusRequest])
        .then(([result, status]) => {
          setSalon(result);
          setPublicStatus(result.isClosedForToday ? null : status);
        })
        .catch((err: unknown) => setError(err instanceof ApiError ? err.message : t.couldNotLoadSalon))
        .finally(() => {
          setLoading(false);
          setRefreshing(false);
        });
    },
    [countryCode, citySlug, salonSlug],
  );

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load]),
  );
  // Live Queue page "Join Queue": once the shop is loaded and taking walk-ins, go straight to the
  // join screen (once). Closed-for-today shops simply stay on the profile, which explains why.
  useEffect(() => {
    if (intent !== 'join' || joinIntentHandled.current || !salon || salon.isClosedForToday || salon.queuePaused) return;
    joinIntentHandled.current = true;
    navigation.navigate('WalkInJoin', { salonId: salon.id, salonName: salon.name, services: salon.services, currency: salon.currency ?? undefined, countryCode: salon.countryCode ?? undefined, serviceOffers: salon.serviceOffers, visitOffers: salon.visitOffers, salonTimezone: salon.salonTimezone });
  }, [intent, salon, navigation]);

  // Signed-in customers: remember this salon under Recently viewed (website parity).
  useRecordSalonView(salon?.id);

  if (loading) {
    return (
      <PremiumScreen>
        <Skeleton style={styles.heroSkeleton} />
        <Skeleton style={styles.lineSkeleton} />
        <Skeleton style={[styles.lineSkeleton, { width: '60%' }]} />
      </PremiumScreen>
    );
  }
  if (error || !salon) {
    return (
      <PremiumScreen scroll={false}>
        <ErrorState message={error ?? t.salonNotFound} onRetry={() => void load(false)} />
      </PremiumScreen>
    );
  }

  return (
    <PremiumScreen scroll={false} contentStyle={styles.screenContent}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={color.accent} />}
        showsVerticalScrollIndicator={false}
      >
        {/* Issue 8 (mobile stabilization mission) — SalonProfileDto.coverPhotoUrl (inherited from
            SalonListItemDto, already used correctly by SalonSearchScreen's cards) was never read
            or rendered anywhere in this screen, unlike apps/web's own profile page hero. SafeImage
            degrades to the same neutral placeholder as everywhere else when there's no cover.
            Build 9 physical feedback: the plain flat photo plus a separate white text block below
            it read as a generic prototype. Name/verification/rating now sit directly on the
            owner's own real cover photo (never stock — SafeImage's placeholder is the honest
            fallback when there is none), reusing apps/web's own hero scrim pattern. */}
        <View style={styles.heroWrap}>
          <SafeImage url={salon.coverPhotoUrl} alt={`${salon.name} cover photo`} style={styles.coverPhoto} />
          {salon.coverPhotoUrl && <View style={styles.heroScrim} />}
          <View style={styles.heroOverlay}>
            <Text style={[styles.heroName, !salon.coverPhotoUrl && styles.heroNameOnLight]} numberOfLines={2}>
              {salon.name}
            </Text>
            <Text style={[styles.heroAddress, !salon.coverPhotoUrl && styles.heroAddressOnLight]} numberOfLines={1}>
              {salon.addressLine}
            </Text>
          </View>
        </View>

        {salon.photos.length > 0 && (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.photoStrip}
              snapToInterval={PHOTO_TILE_WIDTH + space[3]}
              decelerationRate="fast"
            >
              {salon.photos.map((photo, i) => (
                <Pressable
                  key={photo.id}
                  onPress={() => setGalleryIndex(i)}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={photo.altText ?? `${salon.name} photo ${i + 1} of ${salon.photos.length}`}
                  accessibilityHint={t.photoGalleryHint}
                >
                  <SafeImage url={photo.url} alt={photo.altText ?? salon.name} style={styles.photo} />
                </Pressable>
              ))}
            </ScrollView>
            <Text style={styles.photoCount}>
              {salon.photos.length} {t.photosTapToView}
            </Text>
            <PhotoGalleryViewer
              photos={salon.photos}
              initialIndex={galleryIndex ?? 0}
              salonName={salon.name}
              visible={galleryIndex !== null}
              onClose={() => setGalleryIndex(null)}
            />
          </>
        )}

        <AskOnWhatsApp phone={salon.phone} text={shopChatWhatsAppText(salon.name)} />

        {salon.verified && (
          <View style={styles.verifiedBadge}>
            <Text style={styles.verifiedBadgeText}>{t.verifiedBadge} — {VERIFICATION_BADGE_CAPTION}</Text>
          </View>
        )}
        {salon.ratingCount > 0 && (
          <Text style={styles.rating}>
            ★ {salon.ratingAverage?.toFixed(1)} · {salon.ratingCount} {t.reviewsSuffix}
          </Text>
        )}
        {salon.description && <Text style={styles.description}>{salon.description}</Text>}

        {(salon.isClosedForToday || salon.queuePaused) && (
          <View style={styles.closedTodayBanner}>
            <Text style={styles.closedTodayText}>
              {salon.isClosedForToday ? SHOP_CLOSED_TODAY_MESSAGE : salon.queueClosedToday ? QUEUE_CLOSED_TODAY_MESSAGE : QUEUE_PAUSED_MESSAGE}
            </Text>
          </View>
        )}

        {!salon.isClosedForToday && <LiveQueueCard salonId={salon.id} />}

        {publicStatus && <PublicSalonStatus status={publicStatus} />}

        {!salon.isClosedForToday && !salon.queuePaused && (
          <PremiumButton
            title={t.joinQueueNow}
            variant="secondary"
            onPress={() => navigation.navigate('WalkInJoin', { salonId: salon.id, salonName: salon.name, services: salon.services, currency: salon.currency ?? undefined, countryCode: salon.countryCode ?? undefined, serviceOffers: salon.serviceOffers, visitOffers: salon.visitOffers, salonTimezone: salon.salonTimezone })}
            style={styles.queueButton}
          />
        )}

        {salonOfferHeadline(salon, (amount) => formatMoney(amount, salon.currency, salon.countryCode)) ? (
          <Text style={styles.offerBanner}>
            {'🏷 ' + salonOfferHeadline(salon, (amount) => formatMoney(amount, salon.currency, salon.countryCode))}
            {salon.offers?.length === 1 ? ` · ${salon.offers[0].title}` : ''}
            {(salon.offers?.length ?? 0) > 1
              ? salon.offers?.map((o) => `\n• ${[
                  o.title,
                  o.schedule,
                  o.minimumBookingAmount !== null ? `${readsHindi(language) ? hiText('न्यूनतम बिल') : 'minimum bill'} ${formatMoney(o.minimumBookingAmount, salon.currency, salon.countryCode)}` : null,
                ].filter(Boolean).join(' · ')}`)
              : ''}
          </Text>
        ) : null}
        <Text style={styles.sectionTitle}>{t.servicesLabel}</Text>
        {salon.services.length > 5 && (
          <TextInput
            style={styles.serviceSearch}
            value={serviceQuery}
            onChangeText={setServiceQuery}
            placeholder={t.servicesLabel + ' 🔍'}
            placeholderTextColor={color.muted}
            accessibilityLabel="Search services"
            autoCorrect={false}
          />
        )}
        {(() => {
          const names = [...new Set(salon.services.map((s) => (s.category ?? '').trim()).filter(Boolean))].sort();
          if (names.length < 2) return null;
          return (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.categoryRow}>
              {[null, ...names].map((name) => {
                const on = serviceCategory === name;
                return (
                  <Pressable
                    key={name ?? 'all'}
                    style={[styles.categoryChip, on && styles.categoryChipOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => setServiceCategory(on ? null : name)}
                  >
                    <Text style={[styles.categoryChipText, on && styles.categoryChipTextOn]}>{name ?? '✓ All'}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          );
        })()}
        {searchSalonServices(salon.services, serviceQuery)
          .filter((s) => serviceCategory === null || (s.category ?? '').trim() === serviceCategory)
          .map((item) => {
          const isSelected = selectedServiceIds.includes(item.id);
          return (
            <Pressable
              key={item.id}
              style={[styles.card, isSelected && styles.cardSelected]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isSelected }}
              disabled={salon.isClosedForToday === true}
              onPress={() => toggleService(item.id)}
            >
              <View style={styles.cardRow}>
                <View style={styles.cardTitleRow}>
                  <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
                    {isSelected && <Text style={styles.checkboxMark}>✓</Text>}
                  </View>
                  <Text style={[styles.cardTitle, styles.cardName]}>{item.name}</Text>
                </View>
                {(() => {
                  const deal = salon.serviceOffers?.find((o) => o.serviceId === item.id);
                  return deal ? (
                    <View style={styles.priceColumn}>
                      <Text style={styles.strikePrice}>{formatMoney(item.price, salon.currency, salon.countryCode)}</Text>
                      <Text style={styles.cardTitle}>{formatMoney(deal.offerPrice, salon.currency, salon.countryCode)}</Text>
                    </View>
                  ) : (
                    <Text style={styles.cardTitle}>{formatMoney(item.price, salon.currency, salon.countryCode)}</Text>
                  );
                })()}
              </View>
              <Text style={styles.cardSubtitle}>{item.durationMinutes} {t.minutesAbbrev}</Text>
            </Pressable>
          );
        })}
        {(() => {
          const selectedServices = selectedServiceIds
            .map((id) => salon.services.find((s) => s.id === id))
            .filter((s): s is ServiceDto => Boolean(s));
          const combinedDurationMinutes = selectedServices.reduce((sum, s) => sum + s.durationMinutes, 0);
          const combinedPrice = selectedServices.reduce((sum, s) => sum + s.price, 0);
          return (
            <>
              {selectedServices.length > 0 && (
                <View style={styles.selectionSummary}>
                  <Text style={styles.selectionSummaryNames}>
                    {summarizeServiceNames(selectedServices.map((s) => s.name))}
                  </Text>
                  <Text style={styles.selectionSummaryTotals}>
                    {combinedDurationMinutes} {t.minutesAbbrev} · {formatMoney(combinedPrice, salon.currency, salon.countryCode)}
                  </Text>
                </View>
              )}
              <PremiumButton
                title={t.continueLabel}
                disabled={salon.isClosedForToday === true || selectedServices.length === 0}
                onPress={() =>
                  navigation.navigate('StaffSelect', {
                    salonId: salon.id,
                    salonName: salon.name,
                    services: selectedServices.map((s) => ({
                      id: s.id,
                      name: s.name,
                      price: s.price,
                      durationMinutes: s.durationMinutes,
                    })),
                    operatingHours: salon.operatingHours,
                    salonTimezone: salon.salonTimezone,
                    selectedStyleName,
                    offerId,
                    offerTitle,
                    visitOffers: salon.visitOffers,
                    currency: salon.currency,
                    countryCode: salon.countryCode,
                    onlineBookingDiscountPercent: salon.onlineBookingDiscountPercent,
                  })
                }
                style={styles.continueButton}
              />
            </>
          );
        })()}

        {salon.team.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>{t.meetTheTeam}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.teamStrip}>
              {salon.team.map((member) => (
                <View key={member.id} style={styles.teamCard}>
                  <TeamPhoto url={member.photoUrl} displayName={member.displayName} />
                  <Text style={styles.teamName} numberOfLines={1}>
                    {member.displayName}
                    {member.verified && <Text style={styles.verifiedMark}> ✓</Text>}
                  </Text>
                  {member.yearsExperience !== null && (
                    <Text style={styles.teamMeta}>
                      {member.yearsExperience} {t.yearsExpAbbrev}
                    </Text>
                  )}
                  {member.bio && (
                    <Text style={styles.teamBio} numberOfLines={3}>{member.bio}</Text>
                  )}
                </View>
              ))}
            </ScrollView>
          </>
        )}

        {salon.operatingHours.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>{t.hoursLabel}</Text>
            <View style={styles.hoursCard}>
              {salon.operatingHours
                .slice()
                .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
                .map((h) => (
                  <View key={h.dayOfWeek} style={styles.hoursRow}>
                    <Text style={styles.hoursDay}>{t.dayAbbreviations[h.dayOfWeek]}</Text>
                    <Text style={styles.hoursValue}>{h.isClosed ? t.slotsClosedLabel : `${h.openTime} – ${h.closeTime}`}</Text>
                  </View>
                ))}
            </View>
          </>
        )}

        {salon.reviews.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>{t.reviewsTitle}</Text>
            {salon.reviews.slice(0, 5).map((review) => (
              <View key={review.id} style={styles.reviewCard}>
                <Text style={styles.reviewRating}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</Text>
                {review.comment && <Text style={styles.reviewComment}>{review.comment}</Text>}
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </PremiumScreen>
  );
}

const makeStyles = ({ color, fastQue }: ThemeTokens) => StyleSheet.create({
  serviceSearch: { borderWidth: 1, borderColor: color.muted, borderRadius: radius.lg, paddingHorizontal: space[3], paddingVertical: space[2], marginBottom: space[2], color: fastQue.text },
  categoryRow: { marginBottom: space[2] },
  categoryChip: { borderWidth: 1, borderColor: color.muted, borderRadius: radius.lg, paddingHorizontal: space[3], paddingVertical: space[2], marginRight: space[2] },
  categoryChipOn: { backgroundColor: fastQue.text, borderColor: fastQue.text },
  categoryChipText: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: fastQue.text },
  categoryChipTextOn: { color: fastQue.background },
  screenContent: { paddingHorizontal: space[4] },
  scrollContent: { paddingBottom: space[8] },
  heroSkeleton: { height: 180, borderRadius: radius.lg, marginBottom: space[4] },
  heroWrap: { borderRadius: radius.lg, overflow: 'hidden', marginBottom: space[4] },
  coverPhoto: { width: '100%', height: 220 },
  heroScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '65%',
    backgroundColor: 'rgba(20, 16, 12, 0.5)',
    // A single flat rgba can't fade like web's gradient without expo-linear-gradient (a native
    // module, which would force a fresh binary build for what should stay a JS-only OTA update
    // here) — the bottom-heavy solid tone still does the legibility job, just without the fade.
  },
  heroOverlay: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: space[4] },
  heroName: { fontFamily: font.displaySemiBold, fontSize: fontSize.xl, color: '#ffffff' },
  // On SafeImage's placeholder (color.goldSoft), so it takes that palette's text colours.
  heroNameOnLight: { color: color.ink },
  heroAddress: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: 'rgba(255,255,255,0.85)', marginTop: space[1] },
  heroAddressOnLight: { color: color.muted },
  lineSkeleton: { height: 18, borderRadius: 6, marginBottom: space[2] },

  photoStrip: { marginBottom: space[2] },
  photo: { width: PHOTO_TILE_WIDTH, height: PHOTO_TILE_HEIGHT, borderRadius: radius.lg, marginRight: space[3] },
  photoCount: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: fastQue.textMuted, marginBottom: space[4] },

  rating: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: fastQue.orange, marginTop: -space[2], marginBottom: space[2] },
  verifiedBadge: {
    alignSelf: 'flex-start',
    backgroundColor: color.successSoft,
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: space[1],
    marginBottom: space[2],
  },
  verifiedBadgeText: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, color: color.success },
  description: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: 20, color: fastQue.textSecondary, marginBottom: space[3] },
  closedTodayBanner: {
    backgroundColor: '#fff0e7',
    borderWidth: 1,
    borderColor: 'rgba(242,84,45,0.32)',
    borderRadius: radius.sm,
    padding: space[3],
    marginBottom: space[4],
  },
  closedTodayText: { fontFamily: font.bodyBold, fontSize: fontSize.sm, color: '#7a2f12' },
  queueButton: { marginBottom: space[5] },

  sectionTitle: { fontFamily: font.displaySemiBold, fontSize: fontSize.lg, color: fastQue.text, marginTop: space[2], marginBottom: space[3] },

  card: {
    backgroundColor: fastQue.card,
    borderWidth: 1,
    borderColor: fastQue.border,
    borderRadius: radius.md,
    padding: space[4],
    marginBottom: space[3],
  },
  cardSelected: { borderColor: color.accent, backgroundColor: color.accentSoft },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  // Takes the room the price leaves, so a long service name wraps instead of pushing the price off the card.
  cardTitleRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2] },
  cardName: { flexShrink: 1 },
  priceColumn: { alignItems: 'flex-end' },
  cardTitle: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, color: fastQue.text },
  strikePrice: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, textDecorationLine: 'line-through', color: fastQue.textMuted },
  offerBanner: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.accent, marginBottom: space[1] },
  cardSubtitle: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: fastQue.textMuted, marginTop: space[1] },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: fastQue.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxSelected: { borderColor: color.accent, backgroundColor: color.accent },
  checkboxMark: { fontFamily: font.bodyBold, fontSize: fontSize.xs, color: '#ffffff' },
  selectionSummary: {
    backgroundColor: color.accentSoft,
    borderRadius: radius.md,
    padding: space[3],
    marginBottom: space[3],
  },
  selectionSummaryNames: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: fastQue.text },
  selectionSummaryTotals: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: fastQue.textSecondary, marginTop: space[1] },
  continueButton: { marginBottom: space[5] },

  teamStrip: { marginBottom: space[2] },
  teamCard: {
    width: 140,
    backgroundColor: fastQue.card,
    borderWidth: 1,
    borderColor: fastQue.border,
    borderRadius: radius.md,
    padding: space[3],
    marginRight: space[3],
  },
  teamPhoto: { width: 56, height: 56, borderRadius: radius.pill, marginBottom: space[2] },
  teamPhotoPlaceholder: { backgroundColor: color.goldSoft, alignItems: 'center', justifyContent: 'center' },
  teamPhotoInitial: { fontFamily: font.displaySemiBold, fontSize: fontSize.base, color: color.gold },
  teamName: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: fastQue.text },
  verifiedMark: { color: color.success, fontFamily: font.bodyBold },
  teamMeta: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: fastQue.textMuted, marginTop: 2 },
  teamBio: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: fastQue.textMuted, marginTop: space[1], lineHeight: 16 },

  hoursCard: {
    backgroundColor: fastQue.card,
    borderWidth: 1,
    borderColor: fastQue.border,
    borderRadius: radius.md,
    padding: space[4],
    marginBottom: space[4],
  },
  hoursRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: space[1] },
  hoursDay: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, color: fastQue.text },
  hoursValue: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: fastQue.textMuted },

  reviewCard: {
    backgroundColor: fastQue.card,
    borderWidth: 1,
    borderColor: fastQue.border,
    borderRadius: radius.md,
    padding: space[4],
    marginBottom: space[3],
  },
  reviewRating: { color: color.gold, fontSize: fontSize.sm, marginBottom: space[1] },
  reviewComment: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: fastQue.textSecondary, lineHeight: 20 },
});
