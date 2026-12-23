import { useState } from 'react';
import {
  ImageBackground,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardAwareScroll } from '../lib/keyboard-aware';
import { useLanguage } from '../lib/language-context';
import { locationChoiceLabel, useLocationChoice } from '../lib/location-choice';
import { LocationPickerModal } from '../components/location/LocationPickerModal';
import { createSignedOutHeroCommand, type HeroAction } from '../lib/hero-action-commands';
import { beginShopRegistrationAuthentication } from '../lib/shop-registration-intent';
import { color, fastQue, font, lineHeightFor, radius, space } from '../lib/theme';
import { BrandLockup, GradientView, LanguageSwitcher, SafeImage } from '../components/ui';
import { TabIcon } from '../components/ui/TabIcon';
import { EDITORIAL_ASSET_URL } from '../lib/editorial';
import { AllServicesModal } from '../components/AllServicesModal';
import type { AuthStackParamList } from '../navigation/AuthStack';
import { ON_ACCENT, useThemedStyles, useThemeTokens, type ThemeTokens } from '../lib/theme-mode';
import { hiText } from '../lib/hi-text';
import { readsHindi } from '@barbercue/shared';

type Props = NativeStackScreenProps<AuthStackParamList, 'RoleSelect'>;

// Exact website 3-stop brand gradient (pink 0% -> coral 55% -> orange 100%, matching
// apps/web/components/landing/landing.module.css's `--fq-gradient` on master).
const GRADIENT_COLORS = [color.brandGradientStart, color.brandGradientMid, color.brandGradientEnd] as const;
const GRADIENT_STOPS = [0, 0.55, 1] as const;
const HERO_HEIGHT = 336;

const POPULAR_SERVICE_CATEGORIES = [
  { key: 'categoryHaircut', value: 'Haircut', imageUrl: EDITORIAL_ASSET_URL.categoryHaircut },
  { key: 'categoryBeardTrim', value: 'Beard Trim', imageUrl: EDITORIAL_ASSET_URL.categoryBeardTrim },
  { key: 'categoryFade', value: 'Fade', imageUrl: EDITORIAL_ASSET_URL.categoryFade },
  { key: 'categoryShave', value: 'Shave', imageUrl: EDITORIAL_ASSET_URL.categoryShave },
  { key: 'categoryNails', value: 'Nails', imageUrl: EDITORIAL_ASSET_URL.categoryNails },
  { key: 'categorySpa', value: 'Spa', imageUrl: EDITORIAL_ASSET_URL.categorySpa },
] as const;

/**
 * Signed-out FastQue landing page.
 *
 * The customer must see the same premium marketplace experience before authentication that they
 * see after authentication: discovery first, login only when an authenticated action is needed.
 * Owner/staff entry stays available from the hamburger menu rather than taking over the first
 * screen with a role chooser.
 */
export default function RoleSelectScreen({ navigation }: Props) {
  const { color, fastQue } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const keyboardAware = useKeyboardAwareScroll();
  const { width: windowWidth } = useWindowDimensions();
  const { t, language } = useLanguage();
  const [allServicesOpen, setAllServicesOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchMode, setSearchMode] = useState<'barber' | 'salon'>('barber');
  const [query, setQuery] = useState('');
  // Website parity: pick a city or use the current location (shared with Home and Search after sign-in).
  const locationChoice = useLocationChoice();
  const locationLabel = locationChoiceLabel(locationChoice);
  const locationCoords = locationChoice?.kind === 'gps' ? locationChoice.coords : null;
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const locating = false;

  const savedLabel = readsHindi(language) ? hiText('सहेजे गए') : 'Saved';
  const profileLabel = readsHindi(language) ? hiText('प्रोफ़ाइल') : 'Profile';
  // Keep labels readable rather than clipping a long phrase inside half a segmented control on
  // very narrow Android handsets. The full approved labels resume as soon as they fit.
  const compactCopy = windowWidth < 420;
  const compactHeader = windowWidth < 365;
  const barberModeLabel = compactCopy ? (readsHindi(language) ? hiText('बार्बर') : 'Find barber') : t.searchModeBarber;
  const salonModeLabel = compactCopy ? (readsHindi(language) ? hiText('सैलून') : 'Salon & more') : t.searchModeSalon;
  const searchPlaceholder = compactCopy
    ? readsHindi(language)
      ? hiText('हेयरकट, फेड, बियर्ड…')
      : 'Haircut, fade, beard…'
    : t.shopOrServiceExample;

  // Opens the city / current-location picker instead of only re-detecting GPS.
  function handleChooseLocation() {
    setLocationPickerOpen(true);
  }

  function goSearch(initialQuery?: string) {
    navigation.navigate('GuestBrowse', {
      screen: 'SalonSearch',
      params: {
        ...(initialQuery ? { initialQuery } : {}),
        ...(locationCoords ? { initialLat: locationCoords.lat, initialLng: locationCoords.lng } : {}),
      },
    });
  }

  function handleFindPress() {
    goSearch(query.trim() || undefined);
  }

  function handleHeroAction(action: HeroAction) {
    const command = createSignedOutHeroCommand(action, locationCoords);
    if (command.destination === 'guestSearch') {
      navigation.navigate('GuestBrowse', { screen: 'SalonSearch', params: command.params });
      return;
    }
    navigation.navigate('GuestBrowse', { screen: 'Offers' });
  }

  function choose(role: 'CUSTOMER' | 'OWNER' | 'STAFF') {
    setMenuOpen(false);
    if (role === 'CUSTOMER') {
      navigation.navigate('CustomerLogin');
    } else {
      navigation.navigate('OwnerStaffLogin', { role });
    }
  }

  function employeeLogin() {
    setMenuOpen(false);
    navigation.navigate('EmployeeLogin');
  }

  // Shop-owner registration has its own email/password account-creation screen. That signup
  // creates only an authenticated onboarding account; POST /salons remains the boundary that
  // creates the real salon-scoped SALON_OWNER role and replays into the existing onboarding flow.
  function registerShop() {
    setMenuOpen(false);
    navigation.navigate(beginShopRegistrationAuthentication());
  }

  return (
    <View style={styles.root}>
      <LocationPickerModal visible={locationPickerOpen} onClose={() => setLocationPickerOpen(false)} hindi={readsHindi(language)} />
      <View style={[styles.header, compactHeader && styles.headerCompact, { paddingTop: insets.top + 8 }]}>
        <BrandLockup compact={compactHeader} markOnly={compactHeader} style={styles.brandLockup} />

        <View style={styles.headerActions}>
          <Pressable style={[styles.locationPill, compactHeader && styles.locationPillCompact]} onPress={handleChooseLocation} disabled={locating}>
            <View style={styles.locationPin} />
            <Text style={styles.locationText} numberOfLines={1}>
              {locating ? t.detectingLocationAction : locationLabel ?? t.chooseLocationAction}
            </Text>
          </Pressable>
          <Pressable
            style={styles.menuButton}
            onPress={() => setMenuOpen((value) => !value)}
            accessibilityRole="button"
            accessibilityLabel="Menu"
          >
            <View style={styles.menuLine} />
            <View style={styles.menuLine} />
            <View style={styles.menuLine} />
          </Pressable>
        </View>
      </View>

      {menuOpen && (
        <View style={[styles.menuPanel, { top: insets.top + 62 }]}>
          <View style={styles.menuLanguageRow}>
            <LanguageSwitcher compact onDark />
          </View>
          <Pressable style={styles.menuItem} onPress={() => choose('CUSTOMER')}>
            <Text style={styles.menuItemTitle}>{t.roleCustomer}</Text>
            <Text style={styles.menuItemSubtitle}>{t.roleCustomerSubtitle}</Text>
          </Pressable>
          <Pressable style={styles.menuItem} onPress={() => choose('OWNER')}>
            <Text style={styles.menuItemTitle}>{t.roleOwner}</Text>
            <Text style={styles.menuItemSubtitle}>{t.roleOwnerSubtitle}</Text>
          </Pressable>
          <Pressable style={styles.menuItem} onPress={() => choose('STAFF')}>
            <Text style={styles.menuItemTitle}>{t.roleStaff}</Text>
            <Text style={styles.menuItemSubtitle}>{t.roleStaffSubtitle}</Text>
          </Pressable>
          <Pressable
            style={styles.menuItem}
            onPress={employeeLogin}
            accessibilityRole="button"
            accessibilityLabel={t.roleEmployee}
          >
            <Text style={styles.menuItemTitle}>{t.roleEmployee}</Text>
            <Text style={styles.menuItemSubtitle}>{t.roleEmployeeSubtitle}</Text>
          </Pressable>
          <Pressable style={styles.menuItem} onPress={registerShop}>
            <Text style={styles.menuItemTitle}>{t.registerShopCta}</Text>
            <Text style={styles.menuItemSubtitle}>{t.listYourShopCta}</Text>
          </Pressable>
        </View>
      )}

      <ScrollView
        {...keyboardAware.scrollProps}
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: 88 + insets.bottom + keyboardAware.bottomInset }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
      >
        <ImageBackground
          source={{ uri: EDITORIAL_ASSET_URL.heroBand }}
          style={styles.hero}
          imageStyle={styles.heroImage}
        >
          <View style={[StyleSheet.absoluteFill, styles.heroBaseScrim]} />
          <GradientView
            colors={['transparent', 'rgba(9, 9, 12, 0.96)']}
            direction="vertical"
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.heroContent}>
            <Text style={styles.heroEyebrow}>{t.homeHeroEyebrow}</Text>
            <Text style={styles.heroHeadline}>
              {t.homeHeroHeadlineLine1}
              {'\n'}
              <Text style={styles.heroHeadlineAccent}>{t.homeHeroHeadlineLine2}</Text>
            </Text>
            <Text style={styles.heroSubcopy}>{t.homeHeroSubcopy}</Text>
            <View style={styles.benefitRow}>
              <Pressable
                style={({ pressed }) => [styles.benefitItem, pressed && styles.benefitItemPressed]}
                onPress={() => handleHeroAction('bookAhead')}
                accessibilityRole="button"
                accessibilityLabel={t.bookAheadKicker}
                hitSlop={8}
              >
                <View style={[styles.benefitIconWrap, styles.benefitPurple]}>
                  <TabIcon name="bookings" color={ON_ACCENT} size={15} />
                </View>
                <Text style={styles.benefitLabel}>{t.bookAheadKicker}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.benefitItem, pressed && styles.benefitItemPressed]}
                onPress={() => handleHeroAction('joinLive')}
                accessibilityRole="button"
                accessibilityLabel={t.joinLiveKicker}
                hitSlop={8}
              >
                <View style={[styles.benefitIconWrap, styles.benefitBlue]}>
                  <TabIcon name="queue" color={ON_ACCENT} size={15} />
                </View>
                <Text style={styles.benefitLabel}>{t.joinLiveKicker}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.benefitItem, pressed && styles.benefitItemPressed]}
                onPress={() => handleHeroAction('greatOffers')}
                accessibilityRole="button"
                accessibilityLabel={t.trustOffersLabel}
                hitSlop={8}
              >
                <View style={[styles.benefitIconWrap, styles.benefitGold]}>
                  <TabIcon name="offer" color={ON_ACCENT} size={15} />
                </View>
                <Text style={styles.benefitLabel}>{t.trustOffersLabel}</Text>
              </Pressable>
            </View>
          </View>
        </ImageBackground>

        <View style={styles.searchCard}>
          <View style={styles.segmentRow}>
            <Pressable
              style={styles.segmentPressable}
              onPress={() => setSearchMode('barber')}
              accessibilityRole="button"
              accessibilityState={{ selected: searchMode === 'barber' }}
            >
              {searchMode === 'barber' ? (
                <GradientView colors={GRADIENT_COLORS} stops={GRADIENT_STOPS} style={[styles.segment, compactCopy && styles.segmentCompact]}>
                  <TabIcon name="scissors" color={ON_ACCENT} size={compactCopy ? 14 : 16} />
                  <Text style={[styles.segmentText, styles.segmentTextActive]} numberOfLines={1}>
                    {barberModeLabel}
                  </Text>
                </GradientView>
              ) : (
                <View style={[styles.segment, compactCopy && styles.segmentCompact]}>
                  <TabIcon name="scissors" color={fastQue.textSecondary} size={compactCopy ? 14 : 16} />
                  <Text style={styles.segmentText} numberOfLines={1}>{barberModeLabel}</Text>
                </View>
              )}
            </Pressable>

            <Pressable
              style={styles.segmentPressable}
              onPress={() => setSearchMode('salon')}
              accessibilityRole="button"
              accessibilityState={{ selected: searchMode === 'salon' }}
            >
              {searchMode === 'salon' ? (
                <GradientView colors={GRADIENT_COLORS} stops={GRADIENT_STOPS} style={[styles.segment, compactCopy && styles.segmentCompact]}>
                  <TabIcon name="salon" color={ON_ACCENT} size={compactCopy ? 14 : 16} />
                  <Text style={[styles.segmentText, styles.segmentTextActive]} numberOfLines={1}>
                    {salonModeLabel}
                  </Text>
                </GradientView>
              ) : (
                <View style={[styles.segment, compactCopy && styles.segmentCompact]}>
                  <TabIcon name="salon" color={fastQue.textSecondary} size={compactCopy ? 14 : 16} />
                  <Text style={styles.segmentText} numberOfLines={1}>{salonModeLabel}</Text>
                </View>
              )}
            </Pressable>
          </View>

          <View style={styles.inputRow}>
            <TabIcon name="search" color={fastQue.text} size={22} />
            <View style={styles.inputCopy}>
              <Text style={styles.fieldLabel}>{t.shopOrServiceLabel}</Text>
              <TextInput
                style={styles.searchInput}
                placeholder={searchPlaceholder}
                placeholderTextColor={fastQue.textSecondary}
                value={query}
                onChangeText={setQuery}
                onSubmitEditing={handleFindPress}
                returnKeyType="search"
              />
            </View>
          </View>

          <Pressable style={styles.inputRow} onPress={handleChooseLocation} disabled={locating}>
            <TabIcon name="shop" color={fastQue.text} size={22} />
            <View style={styles.inputCopy}>
              <Text style={styles.fieldLabel}>{t.cityLocationLabel}</Text>
              <Text style={locationLabel ? styles.cityValueText : styles.cityPlaceholderText} numberOfLines={1}>
                {locating ? t.detectingLocationAction : locationLabel ?? t.chooseLocationAction}
              </Text>
            </View>
            <Text style={styles.chevron}>⌄</Text>
          </Pressable>

          <Pressable onPress={handleFindPress} accessibilityRole="button">
            <GradientView colors={GRADIENT_COLORS} stops={GRADIENT_STOPS} style={styles.ctaButton}>
              <Text style={styles.ctaButtonText}>
                {searchMode === 'barber' ? t.findABarberAction : t.findShopsAction} →
              </Text>
            </GradientView>
          </Pressable>
        </View>

        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>{t.popularServicesTitle}</Text>
          <Pressable onPress={() => setAllServicesOpen(true)} accessibilityRole="button" testID="popular-services-view-all">
            <Text style={styles.viewAllText}>{t.viewAllAction} →</Text>
          </Pressable>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
          {POPULAR_SERVICE_CATEGORIES.map((category) => (
            <Pressable key={category.key} style={styles.categoryChip} onPress={() => goSearch(category.value)}>
              <SafeImage url={category.imageUrl} alt={t[category.key]} style={styles.categoryThumb} />
              <Text style={styles.categoryLabel} numberOfLines={1}>{t[category.key]}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <Pressable style={styles.queueBanner} onPress={() => goSearch()} accessibilityRole="button">
          <View style={styles.queueBannerText}>
            <Text style={styles.queueBannerHeadline}>{t.queuePromoHeadlineLine1}</Text>
            <Text style={[styles.queueBannerHeadline, styles.queueBannerHeadlineAccent]}>{t.queuePromoHeadlineLine2}</Text>
            <Text style={styles.queueBannerSubcopy}>{t.queuePromoSubcopy}</Text>
          </View>
          <View style={styles.queueClock}>
            <TabIcon name="queue" color={ON_ACCENT} size={28} />
          </View>
        </Pressable>

        <View style={styles.trustStrip}>
          <View style={styles.trustItem}>
            <TabIcon name="shop" color="#26C281" size={20} />
            <Text style={styles.trustLabel} numberOfLines={2}>{t.trustShopsLabel}</Text>
          </View>
          <View style={styles.trustItem}>
            <TabIcon name="account" color={color.brandCoral} size={20} />
            <Text style={styles.trustLabel} numberOfLines={2}>{t.trustExperienceLabel}</Text>
          </View>
          <View style={styles.trustItem}>
            <TabIcon name="today" color="#2D9CDB" size={20} />
            <Text style={styles.trustLabel} numberOfLines={2}>{t.trustRealTimeLabel}</Text>
          </View>
          <Pressable style={styles.trustItem} onPress={() => handleHeroAction('greatOffers')} accessibilityRole="button" accessibilityLabel={t.trustOffersLabel}>
            <TabIcon name="offer" color="#F2994A" size={20} />
            <Text style={styles.trustLabel} numberOfLines={2}>{t.trustOffersLabel}</Text>
          </Pressable>
        </View>
      </ScrollView>

      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        <Pressable style={styles.bottomItem}>
          <TabIcon name="home" color={color.brandCoral} size={23} />
          <Text style={[styles.bottomLabel, styles.bottomLabelActive]}>{t.tabHome}</Text>
        </Pressable>
        <Pressable style={styles.bottomItem} onPress={() => goSearch()}>
          <TabIcon name="search" color={fastQue.textMuted} size={23} />
          <Text style={styles.bottomLabel}>{t.tabSearch}</Text>
        </Pressable>
        <Pressable style={styles.bottomItem} onPress={() => choose('CUSTOMER')}>
          <TabIcon name="bookings" color={fastQue.textMuted} size={23} />
          <Text style={styles.bottomLabel}>{t.tabBookings}</Text>
        </Pressable>
        <Pressable style={styles.bottomItem} onPress={() => choose('CUSTOMER')}>
          <TabIcon name="offer" color={fastQue.textMuted} size={23} />
          <Text style={styles.bottomLabel}>{savedLabel}</Text>
        </Pressable>
        <Pressable style={styles.bottomItem} onPress={() => choose('CUSTOMER')}>
          <TabIcon name="account" color={fastQue.textMuted} size={23} />
          <Text style={styles.bottomLabel}>{profileLabel}</Text>
        </Pressable>
      </View>
      <AllServicesModal
        visible={allServicesOpen}
        hindi={readsHindi(language)}
        onClose={() => setAllServicesOpen(false)}
        onPick={(value) => {
          setAllServicesOpen(false);
          goSearch(value);
        }}
      />
    </View>
  );
}

const makeStyles = ({ color, fastQue }: ThemeTokens) => StyleSheet.create({
  root: { flex: 1, backgroundColor: fastQue.background },
  scroll: { flex: 1 },

  header: {
    minHeight: 64,
    paddingHorizontal: space[4],
    paddingBottom: 9,
    backgroundColor: fastQue.background,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[2],
    zIndex: 20,
  },
  headerCompact: { paddingHorizontal: 12, paddingBottom: 7 },
  brandLockup: { flexShrink: 1, minWidth: 0 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  locationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 134,
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: fastQue.card,
    borderWidth: 1,
    borderColor: fastQue.border,
    gap: 6,
  },
  locationPillCompact: { width: 116, minHeight: 34, paddingHorizontal: 8 },
  locationPin: { width: 7, height: 7, borderRadius: 4, backgroundColor: color.brandCoral, flexShrink: 0 },
  locationText: { fontFamily: font.bodySemiBold, fontSize: 12, color: fastQue.text, flexShrink: 1 },
  menuButton: { width: 34, height: 36, alignItems: 'center', justifyContent: 'center', gap: 4 },
  menuLine: { width: 21, height: 2, borderRadius: 2, backgroundColor: fastQue.text },

  menuPanel: {
    position: 'absolute',
    right: space[4],
    width: 250,
    zIndex: 40,
    backgroundColor: fastQue.card,
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: fastQue.border,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  menuLanguageRow: { alignItems: 'flex-end', paddingBottom: 8, marginBottom: 6, borderBottomWidth: 1, borderBottomColor: fastQue.border },
  menuItem: { paddingVertical: 10, paddingHorizontal: 8, borderRadius: 10 },
  menuItemTitle: { fontFamily: font.bodyBold, fontSize: 14, color: fastQue.text },
  menuItemSubtitle: { fontFamily: font.bodyRegular, fontSize: 11, color: fastQue.textSecondary, marginTop: 2 },

  hero: { height: HERO_HEIGHT, justifyContent: 'flex-end', overflow: 'hidden' },
  heroImage: { resizeMode: 'cover' },
  heroBaseScrim: { backgroundColor: 'rgba(9, 9, 12, 0.52)' },
  heroContent: { paddingHorizontal: space[5], paddingTop: space[4], paddingBottom: 62 },
  heroEyebrow: {
    fontFamily: font.bodyBold,
    fontSize: 10.5,
    lineHeight: lineHeightFor(10.5),
    letterSpacing: 2.2,
    textTransform: 'uppercase',
    color: color.goldSoft,
    marginBottom: 8,
  },
  heroHeadline: { fontFamily: font.bodyBold, fontSize: 36, lineHeight: 39, color: ON_ACCENT, letterSpacing: -1.05 },
  heroHeadlineAccent: { color: color.brandGradientEnd },
  heroSubcopy: {
    fontFamily: font.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    color: 'rgba(255,255,255,0.88)',
    marginTop: 10,
    maxWidth: 310,
  },
  benefitRow: { flexDirection: 'row', alignItems: 'center', gap: 11, marginTop: 14 },
  benefitItem: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  benefitItemPressed: { opacity: 0.72 },
  benefitIconWrap: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  benefitPurple: { backgroundColor: '#6C2BFF' },
  benefitBlue: { backgroundColor: '#2D9CDB' },
  benefitGold: { backgroundColor: '#D6A700' },
  benefitLabel: { fontFamily: font.bodyMedium, fontSize: 9.5, lineHeight: 12, color: ON_ACCENT, maxWidth: 52 },

  searchCard: {
    backgroundColor: fastQue.card,
    marginHorizontal: space[4],
    marginTop: -44,
    borderRadius: 24,
    padding: 12,
    shadowColor: '#000000',
    shadowOpacity: 0.16,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
  segmentRow: { flexDirection: 'row', backgroundColor: fastQue.input, borderRadius: radius.pill, padding: 3, marginBottom: 8, gap: 3 },
  segmentPressable: { flex: 1 },
  segment: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40, borderRadius: radius.pill, paddingHorizontal: 7 },
  segmentCompact: { minHeight: 38, gap: 5, paddingHorizontal: 5 },
  segmentText: { fontFamily: font.bodySemiBold, fontSize: 12.5, color: fastQue.text },
  segmentTextActive: { color: ON_ACCENT },
  inputRow: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: fastQue.border,
    borderRadius: 13,
    paddingHorizontal: 12,
    marginBottom: 8,
    backgroundColor: fastQue.input,
  },
  inputCopy: { flex: 1, minWidth: 0 },
  fieldLabel: { fontFamily: font.bodyBold, fontSize: 11, color: fastQue.text, marginBottom: 1 },
  searchInput: { flex: 1, width: '100%', minWidth: 0, padding: 0, margin: 0, fontFamily: font.bodyRegular, fontSize: 13, color: fastQue.text },
  cityValueText: { fontFamily: font.bodyMedium, fontSize: 13.5, color: fastQue.text },
  cityPlaceholderText: { fontFamily: font.bodyRegular, fontSize: 13.5, color: fastQue.textSecondary },
  chevron: { fontFamily: font.bodyBold, fontSize: 22, color: fastQue.text, marginLeft: 4 },
  ctaButton: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 14, marginTop: 1 },
  ctaButtonText: { fontFamily: font.bodyBold, fontSize: 15, color: ON_ACCENT },

  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space[5], marginTop: 26 },
  sectionTitle: { fontFamily: font.bodyBold, fontSize: 20, color: fastQue.text },
  viewAllText: { fontFamily: font.bodySemiBold, fontSize: 12, color: color.brandCoral },
  categoryRow: { paddingHorizontal: space[5], gap: 12, marginTop: 12 },
  categoryChip: { width: 76, alignItems: 'center', gap: 6 },
  categoryThumb: { width: 64, height: 64, borderRadius: 15, backgroundColor: fastQue.card },
  categoryLabel: { fontFamily: font.bodyMedium, fontSize: 10.5, color: fastQue.textSecondary, textAlign: 'center' },

  queueBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: space[5],
    marginTop: 24,
    backgroundColor: color.brandNavy,
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  queueBannerText: { flexShrink: 1, gap: 1 },
  queueBannerHeadline: { fontFamily: font.bodyBold, fontSize: 18, lineHeight: 21, color: ON_ACCENT },
  queueBannerHeadlineAccent: { color: '#F2A93B' },
  queueBannerSubcopy: { fontFamily: font.bodyRegular, fontSize: 11.5, lineHeight: 16, color: 'rgba(255,255,255,0.74)', marginTop: 5, maxWidth: 220 },
  queueClock: { width: 58, height: 58, borderRadius: 29, borderWidth: 2, borderColor: color.brandCoral, alignItems: 'center', justifyContent: 'center', marginLeft: 12 },

  trustStrip: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: space[5], marginTop: 22, gap: 10 },
  trustItem: { flex: 1, alignItems: 'center', gap: 6 },
  trustLabel: { fontFamily: font.bodyMedium, fontSize: 9.5, lineHeight: 12, color: fastQue.textMuted, textAlign: 'center' },

  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    minHeight: 72,
    flexDirection: 'row',
    backgroundColor: fastQue.glassStrong,
    borderTopWidth: 1,
    borderTopColor: fastQue.border,
    paddingTop: 7,
    shadowColor: '#000000',
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: -5 },
    elevation: 12,
  },
  bottomItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  bottomLabel: { fontFamily: font.bodyMedium, fontSize: 10, color: fastQue.textMuted },
  bottomLabelActive: { color: color.brandCoral, fontFamily: font.bodyBold },
});
