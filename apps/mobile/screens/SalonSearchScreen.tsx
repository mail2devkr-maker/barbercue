import { useEffect, useRef, useState } from 'react';
import { FlatList, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  DISCOVERY_PATHS,
  FAVORITES_PATHS,
  Language,
  POPULAR_SERVICES,
  Role,
  SHOP_CLOSED_TODAY_MESSAGE,
  salonOfferHeadline,
  SALON_DISCOVERY_CATEGORIES,
  formatDistance,
  formatMoney,
  type SalonSortOption,
  type SalonTypeFilter,
  readsHindi,
} from '@barbercue/shared';
import type { PaginatedResult, SalonListItemDto, ServiceSuggestionDto } from '@barbercue/shared';
import { withViewerDistance } from '@barbercue/shared';
import { apiFetch, ApiError } from '../lib/api';
import { directionsUrl } from '../lib/booking-actions';
import { color, fastQue, font, fontSize, premiumShadow, radius, space } from '../lib/theme';
import {
  EmptyState,
  Skeleton,
  InlineError,
  SafeImage,
  PremiumButton,
  PremiumScreen,
  PremiumSectionHeader,
  PremiumTextField,
  FilterDropdown,
  type FilterDropdownOption,
} from '../components/ui';
import { useLanguage } from '../lib/language-context';
import { useAuth } from '../lib/auth-context';
import { DEFAULT_DISCOVERY_FILTERS, buildDiscoveryQuery, type DiscoveryFilters } from '../lib/discovery-search';
import { cityQueryParams, getLocationChoice, locationChoiceLabel, setLocationChoice, useLocationChoice, type LocationChoice } from '../lib/location-choice';
import { LocationPickerModal } from '../components/location/LocationPickerModal';
import { TwoPaneFilters, FilterOption } from '../components/search/TwoPaneFilters';
import { DistanceScale, PriceScale, RatingScale } from '../components/search/ScaleFilters';
import { EDITORIAL_ASSET_URL } from '../lib/editorial';
import { findCityForDeviceLocation, buildCityFallbackQuery, appendCityMatchesToNearby, getSearchGpsCoordinates, getViewerCoordinatesIfAllowed } from '../lib/nearby-city-fallback';
import type { SearchStackParamList } from '../navigation/types';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../lib/theme-mode';
import { Icon3D } from '../components/dashboard/Icon3D';
import { hiText } from '../lib/hi-text';

type Props = NativeStackScreenProps<SearchStackParamList, 'SalonSearch'>;

// Owner requirement: canonical discovery categories, shared with apps/web's search page so the
// two clients can never drift onto two different service-filter lists (see that module's own doc
// comment on why these specific keywords are safe substring matches against real Service rows).
// Labels are localized here (the shared list only carries the canonical English label).
type ServiceCategoryLabelKey =
  | 'serviceCategoryHair'
  | 'serviceCategoryBarber'
  | 'serviceCategoryBeard'
  | 'serviceCategoryNails'
  | 'serviceCategoryFacial'
  | 'serviceCategoryMakeup'
  | 'serviceCategoryWaxingThreading'
  | 'serviceCategorySpaMassage'
  | 'serviceCategoryBridalEvent';

const SERVICE_CATEGORY_LABEL_KEYS: Record<string, ServiceCategoryLabelKey> = {
  hair: 'serviceCategoryHair',
  barber: 'serviceCategoryBarber',
  beard: 'serviceCategoryBeard',
  nails: 'serviceCategoryNails',
  facial: 'serviceCategoryFacial',
  makeup: 'serviceCategoryMakeup',
  'waxing-threading': 'serviceCategoryWaxingThreading',
  'spa-massage': 'serviceCategorySpaMassage',
  'bridal-event': 'serviceCategoryBridalEvent',
};

const SERVICE_ALL_ID = 'all';
const ANY_ID = 'any';

const SALON_TYPE_LABEL_KEYS: Record<SalonTypeFilter, 'salonTypeMale' | 'salonTypeFemale' | 'salonTypeUnisex'> = {
  GENTS: 'salonTypeMale',
  LADIES: 'salonTypeFemale',
  UNISEX: 'salonTypeUnisex',
};
const SORT_LABEL_KEYS: Record<SalonSortOption, 'sortRecommended' | 'sortDistance' | 'sortPrice' | 'sortRating'> = {
  relevance: 'sortRecommended',
  distance: 'sortDistance',
  price: 'sortPrice',
  rating: 'sortRating',
};

// Below this width a single row can't fit the search field and the Search button without
// clipping the button off the right edge (the owner-reported hard-FAIL screenshot) — stack the
// button under the field instead of forcing both into an oversized row.
const NARROW_SEARCH_ROW_WIDTH = 380;

// Same image-backed shortcuts as Home's Popular services (real search terms, editorial images).
const SEARCH_POPULAR_SERVICES = [
  { key: 'categoryHaircut', value: 'Haircut', imageUrl: EDITORIAL_ASSET_URL.categoryHaircut },
  { key: 'categoryBeardTrim', value: 'Beard Trim', imageUrl: EDITORIAL_ASSET_URL.categoryBeardTrim },
  { key: 'categoryFade', value: 'Fade', imageUrl: EDITORIAL_ASSET_URL.categoryFade },
  { key: 'categoryShave', value: 'Shave', imageUrl: EDITORIAL_ASSET_URL.categoryShave },
  { key: 'categoryNails', value: 'Nails', imageUrl: EDITORIAL_ASSET_URL.categoryNails },
  { key: 'categorySpa', value: 'Spa', imageUrl: EDITORIAL_ASSET_URL.categorySpa },
] as const;


// Public discovery endpoint — no auth required, mirrors apps/web's search page.
export default function SalonSearchScreen({ navigation, route }: Props) {
  const { color, fastQue } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useLanguage();
  const { width: windowWidth } = useWindowDimensions();
  const stackSearchRow = windowWidth < NARROW_SEARCH_ROW_WIDTH;
  const selectedStyleName = route.params?.selectedStyleName;
  const { initialQuery, initialLat, initialLng, initialFavoritesOnly } = route.params ?? {};
  const [q, setQ] = useState(initialQuery ?? '');
  const [serviceSuggestions, setServiceSuggestions] = useState<ServiceSuggestionDto[]>([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [results, setResults] = useState<SalonListItemDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const searchSequence = useRef(0);
  const [nearMe, setNearMe] = useState<{ lat: number; lng: number } | null>(
    initialLat !== undefined && initialLng !== undefined ? { lat: initialLat, lng: initialLng } : null,
  );
  const [locating, setLocating] = useState(false);
  // Whether the last search knew the customer's own position (location already allowed). When it
  // didn't, pinned shops can't show a distance, so a one-tap "Show distance" asks once.
  const [viewerKnown, setViewerKnown] = useState(false);
  // Website parity: one shared city / current-location choice (also shown on Home).
  const locationChoice = useLocationChoice();
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  // Part 8/9 (distance + price + service filters).
  const [radiusKm, setRadiusKm] = useState<number | null>(null);
  const [priceMin, setPriceMin] = useState<number | null>(null);
  const [priceMax, setPriceMax] = useState<number | null>(null);
  const [service, setService] = useState<string | null>(null);
  // Owner (18 Nov, website parity): every search option behind ONE "Filters" button.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [shopName, setShopName] = useState('');
  // Discovery upgrade (parity with apps/web's /search): salon type, a popular service to compare
  // prices by, sort, minimum rating, open now and favorites.
  const [discovery, setDiscovery] = useState<
    Pick<DiscoveryFilters, 'salonType' | 'popularService' | 'sort' | 'minRating' | 'openNow' | 'favoritesOnly'>
  >({ ...DEFAULT_DISCOVERY_FILTERS, favoritesOnly: initialFavoritesOnly === true });
  const [notice, setNotice] = useState<string | null>(null);
  const { user, status: authStatus } = useAuth();
  const isCustomer = authStatus === 'authenticated' && !!user?.roles.includes(Role.CUSTOMER);
  // The customer's saved salon IDs; null while signed out (or not loaded yet).
  const [favoriteIds, setFavoriteIds] = useState<Set<string> | null>(null);

  useEffect(() => {
    if (!isCustomer) {
      setFavoriteIds(null);
      return undefined;
    }
    let cancelled = false;
    apiFetch<{ salonIds: string[] }>(`${FAVORITES_PATHS.favorites}/${FAVORITES_PATHS.ids}`)
      .then((result) => {
        if (!cancelled) setFavoriteIds(new Set(result.salonIds));
      })
      .catch(() => {
        /* hearts stay neutral; a tap still works */
      });
    return () => {
      cancelled = true;
    };
  }, [isCustomer]);

  async function toggleFavorite(salonId: string) {
    if (!isCustomer) {
      setNotice(t.favoritesSignInHint);
      return;
    }
    const before = favoriteIds ?? new Set<string>();
    const saving = !before.has(salonId);
    const next = new Set(before);
    if (saving) next.add(salonId);
    else next.delete(salonId);
    setFavoriteIds(next);
    setNotice(null);
    try {
      await apiFetch(`${FAVORITES_PATHS.favorites}/${salonId}`, { method: saving ? 'POST' : 'DELETE' });
      // In the favorites-only list, a removed salon leaves the list straight away.
      if (!saving && discovery.favoritesOnly) setResults((items) => items.filter((item) => item.id !== salonId));
    } catch {
      setFavoriteIds(before);
      setNotice(t.favoriteUpdateFailed);
    }
  }

  async function runSearch(
    isRefresh: boolean,
    coords: { lat: number; lng: number } | null,
    overrides: Partial<DiscoveryFilters> = {},
    queryOverride?: string,
  ) {
    const filters: DiscoveryFilters = { radiusKm, priceMin, priceMax, service, shopName, ...discovery, ...overrides };
    const city = coords ? null : cityQueryParams(getLocationChoice());
    const requestId = ++searchSequence.current;
    // A picked city still shows distances (nearest first) when the phone already allows location.
    if (city) isRefresh ? setRefreshing(true) : setLoading(true);
    // Owner report (14 Nov, round 2): also for a plain search (no city, no Near me), so map-pinned
    // shops show how far they are. Only when location is ALREADY allowed; never prompts here.
    const viewer = coords ? null : await getViewerCoordinatesIfAllowed();
    setViewerKnown(Boolean(coords || viewer));
    if (requestId !== searchSequence.current) return;
    const built = buildDiscoveryQuery({
      text: queryOverride ?? q,
      coords,
      filters,
      favoriteIds: isCustomer ? favoriteIds : null,
      city,
      viewer,
    });
    setSearched(true);
    setError(null);
    setNotice(null);
    if (built.kind !== 'search') {
      setResults([]);
      setLoading(false);
      setRefreshing(false);
      setNotice(built.kind === 'favorites-sign-in' ? t.favoritesSignInHint : t.favoritesEmptyHint);
      return;
    }
    isRefresh ? setRefreshing(true) : setLoading(true);
    try {
      const result = await apiFetch<PaginatedResult<SalonListItemDto>>(
        `${DISCOVERY_PATHS.salons}?${built.query}`,
      );
      if (requestId !== searchSequence.current) return;
      setResults(withViewerDistance(result.items, viewer));

      // Older salons without verified map pins are excluded from nearby rankings.
      // Without a hard radius, supplement with canonical same-city salons,
      // preserving real distances for pinned shops and null for unpinned ones.
      if (coords && filters.radiusKm === null) {
        const city = await findCityForDeviceLocation(coords);
        if (requestId !== searchSequence.current) return;
        if (city) {
          try {
            const byCity = await apiFetch<PaginatedResult<SalonListItemDto>>(
              `${DISCOVERY_PATHS.salons}?${buildCityFallbackQuery(built.query, city)}`,
            );
            if (requestId !== searchSequence.current) return;
            const combined = appendCityMatchesToNearby(result.items, byCity.items, coords);
            if (combined.length > result.items.length) {
              setResults(combined);
              setNotice(readsHindi(language)
                ? hiText(`${city.name} के अन्य सैलून दिखाए गए हैं। बिना मैप पिन वाले सैलून की दूरी उपलब्ध नहीं है।`)
                : `Showing other ${city.name} shops. Distance is unavailable for shops without map pins.`);
            }
          } catch {
            // Keep actual GPS results if the optional city lookup fails.
          }
        }
      }
    } catch (err) {
      if (requestId === searchSequence.current) {
        setError(err instanceof ApiError ? err.message : t.couldNotSearchSalons);
      }
    } finally {
      if (requestId === searchSequence.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }

  function handleSearch(isRefresh = false) {
    if (!isRefresh) setSuggestionsOpen(false);
    return runSearch(isRefresh, nearMe);
  }

  useEffect(() => {
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setServiceSuggestions([]);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      apiFetch<ServiceSuggestionDto[]>(
        `${DISCOVERY_PATHS.salons}/${DISCOVERY_PATHS.serviceSuggestions}?${new URLSearchParams({
          q: trimmed,
          limit: '250',
        }).toString()}`,
      )
        .then((items) => {
          if (!cancelled) setServiceSuggestions(items);
        })
        .catch(() => {
          if (!cancelled) setServiceSuggestions([]);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q]);

  // Owner-reported discoverability fix: Distance is visible before "Near me" has ever been used —
  // picking an actual radius here is itself a location request, applied to the same search in one
  // step, rather than requiring a separate prior tap on "Near me" first.
  async function selectRadius(value: number | null) {
    if (value !== null) {
      setLocating(true);
      setError(null);
      try {
        const gps = await getSearchGpsCoordinates(false);
        if (gps.kind !== 'ok') {
          setError(gps.kind === 'denied' ? t.locationDenied : t.couldNotGetLocation);
          return;
        }
        const coords = gps.coords;
        setNearMe(coords);
        setRadiusKm(value);
        await runSearch(false, coords, { radiusKm: value, priceMin, priceMax, service });
      } catch {
        setError(t.couldNotGetLocation);
      } finally {
        setLocating(false);
      }
      return;
    }
    setRadiusKm(value);
    void runSearch(false, nearMe, { radiusKm: value, priceMin, priceMax, service });
  }

  function selectPrice(min: number | null, max: number | null) {
    setPriceMin(min);
    setPriceMax(max);
    void runSearch(false, nearMe, { radiusKm, priceMin: min, priceMax: max, service });
  }

  function selectDiscovery(changes: Partial<DiscoveryFilters>) {
    const next = { ...discovery, ...changes };
    // A price sort needs a compared service; dropping the service drops the sort too.
    if (next.sort === 'price' && !next.popularService && !service) next.sort = 'relevance';
    // A new compared service starts with a fresh price range (a haircut range means nothing for a facial).
    const resetsPrice = 'popularService' in changes && changes.popularService !== discovery.popularService;
    if (resetsPrice) {
      setPriceMin(null);
      setPriceMax(null);
    }
    setDiscovery(next);
    void runSearch(false, nearMe, { ...next, ...(resetsPrice ? { priceMin: null, priceMax: null } : {}) });
  }

  function selectService(value: string | null) {
    setService(value);
    void runSearch(false, nearMe, { radiusKm, priceMin, priceMax, service: value });
  }

  // Home's search card / Popular Services chips hand off a query (and, when already known,
  // coordinates) via route params rather than this screen re-deriving them — runs once per mount,
  // not on every param change, so returning to this same screen instance later doesn't re-fire a
  // stale search.
  useEffect(() => {
    // Owner (2 Dec): always load salons on open so the tab is never blank. A favorites-only
    // handoff waits for the favorites ids instead (effect below).
    if (initialFavoritesOnly) return;
    const saved = getLocationChoice();
    const coords =
      initialLat !== undefined && initialLng !== undefined
        ? { lat: initialLat, lng: initialLng }
        : saved?.kind === 'gps'
          ? saved.coords
          : null;
    if (coords && saved?.kind === 'gps') setNearMe(coords);
    void runSearch(false, coords);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initialFavoritesSearchStarted = useRef(false);
  useEffect(() => {
    if (!initialFavoritesOnly || !isCustomer || favoriteIds === null || initialFavoritesSearchStarted.current) return;
    initialFavoritesSearchStarted.current = true;
    void runSearch(false, nearMe, { favoritesOnly: true });
    // This one-time handoff waits for the authenticated favorites request before building `ids`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFavoritesOnly, isCustomer, favoriteIds]);

  // "Near Me" (Phase 4) — expo-location's foreground permission flow, no paid Maps/geocoding SDK.
  // Denial/unavailability degrades gracefully to the existing text search rather than blocking the
  // screen (see the caught branches below).
  // Asks for location once (explicit tap), then re-runs the same search: a picked city stays
  // picked and its shops come back nearest first; other searches get distances for pinned shops.
  async function handleShowDistance() {
    setLocating(true);
    setError(null);
    try {
      const gps = await getSearchGpsCoordinates(true);
      if (gps.kind !== 'ok') {
        setError(gps.kind === 'denied' ? t.locationDenied : t.couldNotGetLocation);
        return;
      }
      await runSearch(false, nearMe);
    } catch {
      setError(t.couldNotGetLocation);
    } finally {
      setLocating(false);
    }
  }

  async function handleNearMe() {
    setLocating(true);
    setError(null);
    try {
      const gps = await getSearchGpsCoordinates(true);
      if (gps.kind !== 'ok') {
        setError(gps.kind === 'denied' ? t.locationDenied : t.couldNotGetLocation);
        return;
      }
      const coords = gps.coords;
      setNearMe(coords);
      if (getLocationChoice()?.kind !== 'gps') {
        setLocationChoice({ kind: 'gps', label: t.nearMeFound, coords });
      }
      await runSearch(false, coords);
    } catch {
      setError(t.couldNotGetLocation);
    } finally {
      setLocating(false);
    }
  }

  // A choice made in the picker re-runs the search the way the website's City / location control does.
  function applyLocationChoice(choice: LocationChoice | null) {
    if (choice?.kind === 'gps') {
      setNearMe(choice.coords);
      void runSearch(false, choice.coords);
      return;
    }
    setNearMe(null);
    setRadiusKm(null);
    void runSearch(false, null, { radiusKm: null });
  }

  // "Clear all" in the Filters panel: every option in it, city and Near me included (website parity).
  function clearAllFilters() {
    const cleared = {
      ...DEFAULT_DISCOVERY_FILTERS,
      shopName: null,
    };
    setQ('');
    setShopName('');
    setService(null);
    setRadiusKm(null);
    setPriceMin(null);
    setPriceMax(null);
    setDiscovery({
      salonType: null,
      popularService: null,
      sort: discovery.sort === 'distance' || discovery.sort === 'price' ? 'relevance' : discovery.sort,
      minRating: null,
      openNow: false,
      favoritesOnly: false,
    });
    setNearMe(null);
    setLocationChoice(null);
    setSuggestionsOpen(false);
    void runSearch(false, null, cleared, '');
  }


  const serviceOptions: FilterDropdownOption[] = [
    { id: SERVICE_ALL_ID, label: t.serviceFilterAll },
    ...SALON_DISCOVERY_CATEGORIES.map((category) => ({
      id: category.id,
      label: t[SERVICE_CATEGORY_LABEL_KEYS[category.id]] ?? category.label,
    })),
  ];
  const salonTypeOptions: FilterDropdownOption[] = [
    { id: ANY_ID, label: t.salonTypeAll },
    ...(Object.keys(SALON_TYPE_LABEL_KEYS) as SalonTypeFilter[]).map((type) => ({ id: type, label: t[SALON_TYPE_LABEL_KEYS[type]] })),
  ];
  const compareOptions: FilterDropdownOption[] = [
    { id: ANY_ID, label: t.compareServiceNone },
    ...POPULAR_SERVICES.map((entry) => ({ id: entry.id, label: entry.label })),
  ];
  const comparedService = POPULAR_SERVICES.find((entry) => entry.id === discovery.popularService) ?? null;
  // Distance sort only once a location is known; price sort only once a service is compared.
  const sortOptions: FilterDropdownOption[] = (['relevance', 'distance', 'price', 'rating'] as const)
    .filter((option) => option !== 'distance' || nearMe)
    .filter((option) => option !== 'price' || comparedService || service)
    .map((option) => ({ id: option, label: t[SORT_LABEL_KEYS[option]] }));
  const activeSort = discovery.sort === 'distance' && !nearMe ? 'relevance' : discovery.sort;
  const activeServiceCategory = SALON_DISCOVERY_CATEGORIES.find((category) => category.query === service);
  const serviceValueLabel = activeServiceCategory
    ? t[SERVICE_CATEGORY_LABEL_KEYS[activeServiceCategory.id]] ?? activeServiceCategory.label
    : t.serviceFilterAll;
  const hi = readsHindi(language);
  // The badge on the one Filters button: every active search option.
  const activeFilterCount = [
    q.trim(),
    shopName.trim(),
    service,
    locationChoice && locationChoice.kind !== 'gps' ? 'city' : null,
    nearMe ? 'near' : null,
    radiusKm !== null ? 'radius' : null,
    priceMin !== null || priceMax !== null ? 'price' : null,
    discovery.salonType,
    discovery.popularService,
    discovery.minRating !== null ? 'rating' : null,
    discovery.openNow ? 'open' : null,
    discovery.favoritesOnly ? 'fav' : null,
  ].filter(Boolean).length;

  return (
    <PremiumScreen scroll={false} contentStyle={styles.screenContent}>
      {/* Owner-reported (13 Nov, Android + iOS): the search box and filters used to be fixed above a
          short results list, so after a search they filled ~90% of the screen and shops were barely
          visible. The whole page is now ONE list: the header scrolls away with the results. The
          header is passed as an element (not an inline component) so the search TextInput is never
          remounted and keeps its focus/keyboard while typing. */}
      <FlatList
        style={styles.list}
        data={loading && !refreshing ? [] : results}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void handleSearch(true)} tintColor={color.accent} />}
        ListHeaderComponent={
          <>
        {/* Owner (2 Dec): the Search tab opened almost blank (only a Filters button until a search
            ran). It now opens like the owner's design: title + city, a search box with a
            "Search salons" button, Near me / Open now / Filters chips, popular services and the
            salons list (loaded straight away). Filters opens the two-pane screen below. */}
        <View style={styles.topRow}>
          <View style={styles.titleWrap}>
            <Icon3D glyph="🔍" tone="blue" size={40} />
            <Text style={styles.pageTitle} accessibilityRole="header">{hi ? hiText('सैलून खोजें') : 'Find a salon'}</Text>
          </View>
          <Pressable
            style={styles.cityChip}
            onPress={() => setLocationPickerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={hi ? hiText('शहर / लोकेशन बदलें') : 'Change city / location'}
          >
            <Text style={styles.cityChipPin}>📍</Text>
            <Text style={styles.cityChipText} numberOfLines={1}>
              {locationChoiceLabel(locationChoice) ?? (hi ? hiText('सभी शहर') : 'All cities')}
            </Text>
            <Text style={styles.cityChipCaret}>▾</Text>
          </Pressable>
        </View>
        {selectedStyleName && (
          <Text style={styles.styleNote}>
            {t.bookingForTheLookPrefix}<Text style={styles.styleNoteBold}>{selectedStyleName}</Text>{t.bookingForTheLookSuffix}
          </Text>
        )}

        <View style={styles.searchBox}>
          <Text style={styles.searchGlyph} accessible={false}>⌕</Text>
          <TextInput
            style={styles.searchInput}
            placeholder={hi ? hiText('सर्विस या सैलून खोजें') : 'Search services or salons'}
            placeholderTextColor={fastQue.textMuted}
            value={q}
            onChangeText={(value) => {
              setQ(value);
              setSuggestionsOpen(true);
            }}
            onSubmitEditing={() => {
              setSuggestionsOpen(false);
              void handleSearch();
            }}
            returnKeyType="search"
            accessibilityLabel={hi ? hiText('सर्विस या सैलून खोजें') : 'Search services or salons'}
            testID="search-input"
          />
          {q.length > 0 ? (
            <Pressable
              onPress={() => {
                setQ('');
                setSuggestionsOpen(false);
                void runSearch(false, nearMe, {}, '');
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={hi ? hiText('खोज साफ़ करें') : 'Clear search'}
            >
              <Text style={styles.searchClear}>✕</Text>
            </Pressable>
          ) : null}
        </View>

        {suggestionsOpen && q.trim().length >= 2 && serviceSuggestions.length > 0 && (
          <ScrollView style={styles.suggestionsBox} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {serviceSuggestions.map((suggestion) => (
              <Pressable
                key={`${suggestion.name}-${suggestion.category ?? ''}`}
                style={styles.suggestionItem}
                onPress={() => {
                  setQ(suggestion.name);
                  setService(null);
                  setSuggestionsOpen(false);
                  void runSearch(false, nearMe, { radiusKm, priceMin, priceMax, service: null }, suggestion.name);
                }}
                accessibilityRole="button"
                accessibilityLabel={suggestion.name}
              >
                <Text style={styles.suggestionName}>{suggestion.name}</Text>
                {suggestion.category ? <Text style={styles.suggestionCategory}>{suggestion.category}</Text> : null}
              </Pressable>
            ))}
          </ScrollView>
        )}

        <PremiumButton
          title={hi ? hiText('सैलून खोजें') : 'Search salons'}
          onPress={() => {
            setSuggestionsOpen(false);
            void handleSearch();
          }}
          loading={loading && !refreshing}
          style={styles.searchSalonsButton}
        />

        <View style={styles.chipRow}>
          <Pressable
            style={[styles.quickChip, nearMe && styles.quickChipOn]}
            onPress={() => void handleNearMe()}
            disabled={locating}
            accessibilityRole="button"
            accessibilityState={{ selected: !!nearMe, busy: locating }}
            testID="chip-near-me"
          >
            <Icon3D glyph="📍" tone="pink" size={24} />
            <Text style={[styles.quickChipText, nearMe && styles.quickChipTextOn]} numberOfLines={1}>
              {locating ? t.locatingAction : t.nearMe}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.quickChip, discovery.openNow && styles.quickChipOn]}
            onPress={() => selectDiscovery({ openNow: !discovery.openNow })}
            accessibilityRole="switch"
            accessibilityState={{ checked: discovery.openNow }}
            testID="chip-open-now"
          >
            <Icon3D glyph="🕒" tone="green" size={24} />
            <Text style={[styles.quickChipText, discovery.openNow && styles.quickChipTextOn]} numberOfLines={1}>
              {t.openNowLabel}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.quickChip, activeFilterCount > 0 && styles.quickChipOn]}
            onPress={() => setFiltersOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`${hi ? hiText('फ़िल्टर') : 'Filters'}${activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}`}
            testID="chip-filters"
          >
            <Icon3D glyph="🎚️" tone="purple" size={24} />
            <Text style={[styles.quickChipText, activeFilterCount > 0 && styles.quickChipTextOn]} numberOfLines={1}>
              {hi ? hiText('फ़िल्टर') : 'Filters'}
            </Text>
            {activeFilterCount > 0 ? (
              <View style={styles.filtersBadge}>
                <Text style={styles.filtersBadgeText}>{activeFilterCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>

        <Text style={styles.sectionTitle}>{t.popularServicesTitle}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.serviceRow}>
          {SEARCH_POPULAR_SERVICES.map((entry) => {
            const on = q.trim().toLowerCase() === entry.value.toLowerCase();
            return (
              <Pressable
                key={entry.key}
                style={[styles.serviceCard, on && styles.serviceCardOn]}
                onPress={() => {
                  const next = on ? '' : entry.value;
                  setQ(next);
                  setService(null);
                  setSuggestionsOpen(false);
                  void runSearch(false, nearMe, { service: null }, next);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={t[entry.key]}
              >
                <SafeImage url={entry.imageUrl} alt={t[entry.key]} style={styles.serviceImage} />
                <View style={styles.serviceLabelRow}>
                  <Text style={styles.serviceLabel} numberOfLines={1}>{t[entry.key]}</Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.resultsHeader}>
          <Text style={styles.sectionTitleInline}>
            {nearMe ? (hi ? hiText('आपके पास के सैलून') : 'Salons near you') : hi ? hiText('सैलून') : 'Salons'}
          </Text>
          <View style={styles.sortSlot}>
            <FilterDropdown
              label={t.sortLabel}
              valueLabel={t[SORT_LABEL_KEYS[activeSort]]}
              options={sortOptions}
              selectedId={activeSort}
              onSelect={(id) => selectDiscovery({ sort: id as SalonSortOption })}
              closeLabel={t.closeFilterMenu}
            />
          </View>
        </View>

        <LocationPickerModal
          visible={locationPickerOpen}
          onClose={() => setLocationPickerOpen(false)}
          onChosen={applyLocationChoice}
          hindi={hi}
        />

        <TwoPaneFilters
          visible={filtersOpen}
          title={hi ? hiText('फ़िल्टर') : 'Filters'}
          onClose={() => setFiltersOpen(false)}
          onClear={clearAllFilters}
          onApply={() => {
            setFiltersOpen(false);
            void handleSearch();
          }}
          applying={loading}
          clearLabel={hi ? hiText('सब हटाएं') : 'Clear all'}
          applyLabel={hi ? hiText('नतीजे देखें') : 'Show results'}
          closeLabel={t.closeFilterMenu}
          tabs={[
            {
              id: 'service',
              label: t.serviceFilterLabel,
              active: !!service,
              content: serviceOptions.map((option) => (
                <FilterOption
                  key={option.id}
                  label={option.label}
                  selected={option.id === (service ? (activeServiceCategory?.id ?? null) : SERVICE_ALL_ID)}
                  onPress={() => {
                    if (option.id === SERVICE_ALL_ID) {
                      selectService(null);
                      return;
                    }
                    const category = SALON_DISCOVERY_CATEGORIES.find((entry) => entry.id === option.id);
                    selectService(category?.query ?? null);
                  }}
                />
              )),
            },
            {
              id: 'location',
              label: hi ? hiText('शहर / लोकेशन') : 'City / location',
              active: !!locationChoice,
              content: (
                <>
                  <FilterOption
                    label={`📍 ${locationChoiceLabel(locationChoice) ?? (hi ? hiText('सभी शहर') : 'All cities')}`}
                    selected={!!locationChoice && locationChoice.kind !== 'gps'}
                    onPress={() => setLocationPickerOpen(true)}
                  />
                  <FilterOption
                    label={locating ? t.locatingAction : nearMe ? t.nearMeFound : t.nearMe}
                    selected={!!nearMe}
                    onPress={() => void handleNearMe()}
                  />
                </>
              ),
            },
            {
              id: 'distance',
              label: t.distanceFilterLabel,
              active: radiusKm !== null,
              content: (
                <>
                  {/* Owner (6 Dec): a draggable line plus a custom value beyond the scale. */}
                  <DistanceScale radiusKm={radiusKm} disabled={locating} hi={hi} onSelect={(km) => void selectRadius(km)} />
                  {!nearMe ? <Text style={styles.filterHint}>{t.distanceFilterLocationHint}</Text> : null}
                </>
              ),
            },
            {
              id: 'price',
              label: t.priceFilterLabel,
              active: priceMin !== null || priceMax !== null,
              content: (
                <>
                  <PriceScale priceMin={priceMin} priceMax={priceMax} hi={hi} onSelect={selectPrice} />
                </>
              ),
            },
            {
              id: 'rating',
              label: t.ratingFilterLabel,
              active: discovery.minRating !== null,
              content: (
                <RatingScale minRating={discovery.minRating} hi={hi} onSelect={(rating) => selectDiscovery({ minRating: rating })} />
              ),
            },
            {
              id: 'type',
              label: t.salonTypeFilterLabel,
              active: !!discovery.salonType,
              content: salonTypeOptions.map((option) => (
                <FilterOption
                  key={option.id}
                  label={option.label}
                  selected={option.id === (discovery.salonType ?? ANY_ID)}
                  onPress={() => selectDiscovery({ salonType: option.id === ANY_ID ? null : (option.id as SalonTypeFilter) })}
                />
              )),
            },
            {
              id: 'compare',
              label: t.compareServiceLabel,
              active: !!discovery.popularService,
              content: compareOptions.map((option) => (
                <FilterOption
                  key={option.id}
                  label={option.label}
                  selected={option.id === (discovery.popularService ?? ANY_ID)}
                  onPress={() => selectDiscovery({ popularService: option.id === ANY_ID ? null : option.id })}
                />
              )),
            },
            {
              id: 'shop',
              label: hi ? hiText('दुकान') : 'Shop name',
              active: shopName.trim().length > 0,
              content: (
                <PremiumTextField
                  style={styles.input}
                  placeholder={hi ? hiText('दुकान का नाम लिखें…') : 'Type a shop name…'}
                  placeholderTextColor={fastQue.textMuted}
                  value={shopName}
                  onChangeText={setShopName}
                  returnKeyType="search"
                  accessibilityLabel={hi ? hiText('दुकान से फ़िल्टर करें') : 'Filter by shop'}
                />
              ),
            },
            {
              id: 'more',
              label: hi ? hiText('और') : 'More',
              active: discovery.openNow || discovery.favoritesOnly,
              content: [
                { key: 'openNow' as const, label: t.openNowLabel },
                { key: 'favoritesOnly' as const, label: t.favoritesOnlyLabel },
              ].map((toggle) => (
                <FilterOption
                  key={toggle.key}
                  multi
                  label={toggle.label}
                  selected={discovery[toggle.key]}
                  onPress={() => selectDiscovery({ [toggle.key]: !discovery[toggle.key] })}
                />
              )),
            },
          ]}
        />
        {!nearMe && !viewerKnown && results.some((item) => item.lat != null && item.lng != null) ? (
          <PremiumButton
            title={readsHindi(language) ? hiText('📍 हर दुकान की दूरी देखें') : '📍 Show how far each shop is'}
            variant="quiet"
            onPress={() => void handleShowDistance()}
            loading={locating}
            style={styles.showDistanceButton}
          />
        ) : null}
        {notice && <Text style={styles.filterHint}>{notice}</Text>}

        {error && <InlineError message={error} />}

          </>
        }
        ListEmptyComponent={
          loading && !refreshing ? (
            <View style={styles.skeletonStack}>
              <Skeleton style={styles.skeletonCard} />
              <Skeleton style={styles.skeletonCard} />
              <Skeleton style={styles.skeletonCard} />
            </View>
          ) : searched && !error && !notice ? (
            <EmptyState title={t.noSalonsFoundTitle} message={t.noSalonsFoundHint} />
          ) : null
        }
        renderItem={({ item }) => (
          <Pressable
            style={styles.card}
            onPress={() =>
              navigation.navigate('SalonProfile', {
                countryCode: item.countryCode,
                citySlug: item.citySlug,
                salonSlug: item.slug,
                selectedStyleName,
              })
            }
          >
            {/* Owner (6 Dec): the shop's own photo, with a 3D frame (base edge, rim, glow, slight tilt). */}
            <View style={styles.cardImageBase}>
              <SafeImage url={item.coverPhotoUrl} alt={item.name} style={styles.cardImage} />
            </View>
            <Pressable
              style={styles.heart}
              onPress={() => void toggleFavorite(item.id)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`${favoriteIds?.has(item.id) ? t.removeFavoriteAction : t.saveFavoriteAction}: ${item.name}`}
              accessibilityState={{ selected: !!favoriteIds?.has(item.id) }}
            >
              <Text style={[styles.heartText, favoriteIds?.has(item.id) && styles.heartTextOn]}>
                {favoriteIds?.has(item.id) ? '♥' : '♡'}
              </Text>
            </Pressable>
            <View style={styles.cardBody}>
              <Text style={styles.cardTitle}>
                {item.name}
                {item.verified && <Text style={styles.verifiedMark}> ✓</Text>}
              </Text>
              {/* Owner video (3 Dec): no address on the card (distance + Directions instead), and no
                  "Type not set" placeholder — the type shows only when the owner confirmed it. */}
              {item.salonType && item.salonTypeConfirmed ? (
                <Text style={styles.cardType}>{t[SALON_TYPE_LABEL_KEYS[item.salonType]]}</Text>
              ) : null}
              {item.ratingCount > 0 && (
                <Text style={styles.cardMeta}>
                  ★ {item.ratingAverage?.toFixed(1)} ({item.ratingCount})
                </Text>
              )}
              {item.selectedService ? (
                <Text style={styles.cardPrice}>
                  {item.selectedService.name} · {formatMoney(item.selectedService.price, item.currency, item.countryCode)}
                </Text>
              ) : item.priceMin !== null && (
                <Text style={styles.cardPrice}>
                  {t.startingPricePrefix}{formatMoney(item.priceMin, item.currency, item.countryCode)}
                </Text>
              )}
              {salonOfferHeadline(item, (amount) => formatMoney(amount, item.currency, item.countryCode)) ? (
                <Text style={styles.cardOffer}>
                  {'🏷 ' + salonOfferHeadline(item, (amount) => formatMoney(amount, item.currency, item.countryCode))}
                  {item.offers?.[0]?.title ? ` · ${item.offers[0].title}` : ''}
                </Text>
              ) : null}
              {item.isClosedForToday && (
                <Text style={styles.closedToday}>{SHOP_CLOSED_TODAY_MESSAGE}</Text>
              )}
              {(item.isOpenNow !== null || item.distanceKm !== null) && (
                <Text style={[styles.cardStatus, item.isOpenNow === true && styles.cardStatusOpen]}>
                  {item.isOpenNow !== null ? (item.isOpenNow ? t.openNowLabel : t.closedNowLabel) : ''}
                  {item.isOpenNow !== null && item.distanceKm !== null ? ' · ' : ''}
                  {item.distanceKm !== null ? `${formatDistance(item.distanceKm, item.countryCode)}${t.awaySuffix}` : ''}
                </Text>
              )}
              {nearMe && (item.lat == null || item.lng == null) && (
                <Text style={styles.cardMeta}>
                  {readsHindi(language) ? hiText('दूरी उपलब्ध नहीं (मैप पिन बाकी)') : 'Distance unavailable (shop pin missing)'}
                </Text>
              )}
              {/* Owner video (3 Dec): act straight from the list — Book opens the booking page,
                  Join Queue opens the live-queue join, Directions opens Maps. */}
              <View style={styles.cardActions}>
                <Pressable
                  style={({ pressed }) => [styles.cardAction, styles.cardActionPrimary, pressed && styles.cardActionPressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`${readsHindi(language) ? hiText('बुक करें') : 'Book'}: ${item.name}`}
                  onPress={() => navigation.navigate('SalonProfile', { countryCode: item.countryCode, citySlug: item.citySlug, salonSlug: item.slug, selectedStyleName, intent: 'book' })}
                >
                  <Text style={styles.cardActionPrimaryText}>{readsHindi(language) ? hiText('बुक') : 'Book'}</Text>
                </Pressable>
                {!item.isClosedForToday && (
                  <Pressable
                    style={({ pressed }) => [styles.cardAction, pressed && styles.cardActionPressed]}
                    accessibilityRole="button"
                    accessibilityLabel={`${readsHindi(language) ? hiText('क्यू में जुड़ें') : 'Join Queue'}: ${item.name}`}
                    onPress={() => navigation.navigate('SalonProfile', { countryCode: item.countryCode, citySlug: item.citySlug, salonSlug: item.slug, selectedStyleName, intent: 'join' })}
                  >
                    <Text style={styles.cardActionText}>{readsHindi(language) ? hiText('क्यू') : 'Join Queue'}</Text>
                  </Pressable>
                )}
                <Pressable
                  style={({ pressed }) => [styles.cardAction, pressed && styles.cardActionPressed]}
                  accessibilityRole="link"
                  accessibilityLabel={`${readsHindi(language) ? hiText('रास्ता') : 'Directions'}: ${item.name}`}
                  onPress={() => void Linking.openURL(directionsUrl({ salonLat: item.lat ?? null, salonLng: item.lng ?? null, salonAddress: item.addressLine, salonName: item.name }))}
                >
                  <Text style={styles.cardActionText}>{readsHindi(language) ? hiText('रास्ता') : 'Directions'}</Text>
                </Pressable>
              </View>
            </View>
          </Pressable>
        )}
      />
    </PremiumScreen>
  );
}


const makeStyles = ({ color, fastQue }: ThemeTokens) => StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2], marginTop: space[2], marginBottom: space[4] },
  titleWrap: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexShrink: 1 },
  pageTitle: { flexShrink: 1, fontFamily: font.displaySemiBold, fontSize: 30, color: fastQue.text },
  cityChip: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '52%', minHeight: 40, paddingHorizontal: space[3], borderRadius: 20, borderWidth: 1, borderColor: fastQue.border, backgroundColor: fastQue.card },
  cityChipPin: { fontSize: 13 },
  cityChipText: { flexShrink: 1, fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: fastQue.text },
  cityChipCaret: { fontSize: 12, color: fastQue.textMuted },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 54, paddingHorizontal: space[4], borderRadius: radius.md, borderWidth: 1, borderColor: fastQue.border, backgroundColor: fastQue.input },
  searchGlyph: { fontSize: 22, color: fastQue.textMuted, marginTop: -2 },
  searchInput: { flex: 1, minHeight: 50, fontFamily: font.bodyRegular, fontSize: fontSize.base, color: fastQue.text },
  searchClear: { fontSize: 14, color: fastQue.textMuted, paddingHorizontal: 4 },
  searchSalonsButton: { marginTop: space[3] },
  chipRow: { flexDirection: 'row', gap: space[2], marginTop: space[3] },
  quickChip: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, minHeight: 44, paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: fastQue.border, backgroundColor: fastQue.card },
  quickChipOn: { borderColor: color.accent, backgroundColor: color.accent },
  quickChipIcon: { fontSize: 13, color: fastQue.text },
  quickChipText: { flexShrink: 1, fontFamily: font.bodySemiBold, fontSize: 13, color: fastQue.text },
  quickChipTextOn: { color: '#ffffff' },
  sectionTitle: { fontFamily: font.displaySemiBold, fontSize: fontSize.xl, color: fastQue.text, marginTop: space[5], marginBottom: space[3] },
  sectionTitleInline: { flexShrink: 1, fontFamily: font.displaySemiBold, fontSize: fontSize.xl, color: fastQue.text },
  serviceRow: { gap: space[3], paddingRight: space[2] },
  serviceCard: { width: 112, borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: fastQue.border, backgroundColor: fastQue.card },
  serviceCardOn: { borderColor: color.accent, borderWidth: 2 },
  serviceImage: { width: '100%', height: 92 },
  serviceLabelRow: { paddingHorizontal: space[2], paddingVertical: space[2] },
  serviceLabel: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: fastQue.text },
  resultsHeader: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space[3], marginTop: space[5], marginBottom: space[3] },
  screenContent: { padding: space[5] },
  // Owner (18 Nov): the one Filters button and the panel it opens (website parity).
  filterBarRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: space[2], marginBottom: space[2] },
  filtersButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: 48,
    paddingHorizontal: space[4],
    borderRadius: 999,
    backgroundColor: fastQue.pink,
  },
  filtersButtonOpen: { backgroundColor: fastQue.coral },
  filtersIcon: { width: 18, alignItems: 'center', gap: 3 },
  filtersIconLine: { height: 2, borderRadius: 1, backgroundColor: fastQue.text },
  filtersButtonText: { fontFamily: font.bodySemiBold, fontSize: 16, color: '#ffffff' },
  filtersBadge: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff' },
  filtersBadgeText: { fontFamily: font.bodySemiBold, fontSize: 12, color: fastQue.background },
  sortSlot: { width: 150 },
  filterPanel: {
    padding: space[3],
    marginBottom: space[3],
    borderRadius: 16,
    borderWidth: 1,
    borderColor: fastQue.borderStrong,
    backgroundColor: fastQue.backgroundRaised,
  },
  filterPanelLabel: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, color: fastQue.textSecondary, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: space[2] },
  filterPanelFooter: { flexDirection: 'row', gap: space[2], marginTop: space[2] },
  filterPanelFooterButton: { flex: 1 },
  styleNote: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: fastQue.textSecondary, marginTop: -space[2], marginBottom: space[3] },
  styleNoteBold: { fontFamily: font.bodySemiBold, color: fastQue.text },
  // Owner-reported cropping fix: `minWidth: 0` lets the field shrink below its own content's
  // natural width instead of forcing the row wider than the screen (the RN-web/flexbox default is
  // otherwise "never shrink below content size", the same rule that made this overflow visible in
  // the Expo web preview the owner's screenshot was taken from). On very narrow phones the row
  // itself switches to a column (searchRowStacked) so the button gets its own full-width row
  // instead of squeezing beside the field.
  searchRow: { flexDirection: 'row', gap: space[2], marginBottom: space[4] },
  searchRowStacked: { flexDirection: 'column' },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 50,
    backgroundColor: fastQue.input,
    borderWidth: 1,
    borderColor: fastQue.border,
    borderRadius: radius.sm,
    color: fastQue.text,
    fontFamily: font.bodyRegular,
    paddingHorizontal: space[4],
    fontSize: fontSize.base,
  },
  searchButton: { flexBasis: 110, flexGrow: 0 },
  // Owner correction, round 2: the first fix dropped `flexGrow: 1` but forgot that `searchButton`'s
  // own `flexBasis: 110` (a WIDTH hint for row mode) is still merged in underneath this style and,
  // once searchRow is a column, `flexBasis` sizes the main (vertical) axis instead — so the button
  // rendered at a fixed 110px height even with flexGrow reset to 0. `flexBasis: 'auto'` here cancels
  // that inherited value so height comes from PremiumButton's own minHeight (52) instead; `width:
  // '100%'` is what makes it full-width in a column (flexBasis no longer does, on this axis).
  searchButtonStacked: { flexBasis: 'auto', flexGrow: 0, width: '100%' },
  suggestionsBox: {
    maxHeight: 280,
    marginTop: -space[3],
    marginBottom: space[3],
    backgroundColor: fastQue.card,
    borderWidth: 1,
    borderColor: fastQue.border,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  suggestionItem: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: space[4],
    paddingVertical: space[2],
    borderBottomWidth: 1,
    borderBottomColor: fastQue.border,
  },
  suggestionName: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: fastQue.text },
  suggestionCategory: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: fastQue.textMuted, marginTop: 2 },
  nearMeButton: { marginBottom: space[4], flexShrink: 0 },
  locationRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2], flexWrap: 'wrap' },
  cityButton: { flex: 1, minWidth: 140, minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: 12, borderWidth: 1, borderColor: fastQue.borderStrong, backgroundColor: fastQue.card, marginBottom: space[4] },
  cityButtonText: { fontFamily: font.bodySemiBold, color: fastQue.text, fontSize: 14 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginBottom: space[2] },
  toggleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginBottom: space[2] },
  toggleChip: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: space[3],
    borderWidth: 1,
    borderColor: fastQue.border,
    borderRadius: radius.pill,
    backgroundColor: fastQue.card,
  },
  toggleChipOn: { borderColor: fastQue.pink, backgroundColor: 'rgba(242,10,131,0.14)' },
  toggleChipText: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, color: fastQue.text },
  toggleChipTextOn: { color: fastQue.pink },
  heart: { position: 'absolute', top: space[2], right: space[2], zIndex: 1, padding: space[1] },
  heartText: { fontSize: 22, color: fastQue.textMuted },
  heartTextOn: { color: fastQue.pink },
  cardType: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, color: fastQue.textMuted, marginTop: space[1] },
  showDistanceButton: { alignSelf: 'flex-start', marginTop: 8 },
  filterHint: {
    fontFamily: font.bodyRegular,
    fontSize: fontSize.sm,
    color: fastQue.textMuted,
    marginBottom: space[3],
  },
  customForm: { paddingHorizontal: space[4], paddingTop: space[3] },
  customBack: { marginBottom: space[3] },
  customBackText: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: fastQue.pink },
  customFieldLabel: {
    fontFamily: font.bodyBold,
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: fastQue.textMuted,
    marginBottom: space[1],
  },
  customInput: {
    minHeight: 48,
    backgroundColor: fastQue.input,
    borderWidth: 1,
    borderColor: fastQue.border,
    borderRadius: radius.sm,
    color: fastQue.text,
    fontFamily: font.bodyRegular,
    paddingHorizontal: space[3],
    fontSize: fontSize.base,
    marginBottom: space[3],
  },
  customError: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, color: fastQue.error, marginBottom: space[2] },
  customActions: { flexDirection: 'row', gap: space[2], marginTop: space[1] },
  customActionButton: { flex: 1 },
  skeletonStack: { gap: space[3] },
  skeletonCard: { height: 84, borderRadius: radius.lg },
  list: { flex: 1 },
  listContent: { paddingBottom: space[6] },
  card: {
    flexDirection: 'row',
    backgroundColor: fastQue.card,
    borderWidth: 1,
    borderColor: fastQue.border,
    borderRadius: radius.lg,
    padding: space[3],
    marginBottom: space[3],
    ...premiumShadow,
  },
  cardImageBase: {
    // Owner video (3 Dec): the photo fills the card's height (no purple block under a small photo).
    alignSelf: 'stretch',
    width: 96,
    marginRight: space[3],
    borderRadius: radius.md + 2,
    paddingBottom: 4,
    backgroundColor: '#3a1675',
    shadowColor: '#ff2e93',
    shadowOpacity: 0.4,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 5 },
    elevation: 7,
    transform: [{ perspective: 600 }, { rotateY: '-7deg' }],
  },
  // flex: 1 (not height '100%'): the photo grows to the frame's stretched height. A percentage
  // height here has no definite parent height, which blew the photo up on phones (6 Dec hotfix).
  cardImage: { width: 96, flex: 1, minHeight: 96, borderRadius: radius.md, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.35)' },
  // paddingRight keeps the name clear of the heart button (absolute, top-right).
  cardBody: { flex: 1, justifyContent: 'center', paddingRight: space[6] },
  cardTitle: { fontFamily: font.displaySemiBold, fontSize: fontSize.base, color: fastQue.text },
  verifiedMark: { color: color.success, fontFamily: font.bodyBold },
  cardSubtitle: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: fastQue.textMuted, marginTop: space[1] },
  cardMeta: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, color: fastQue.textSecondary, marginTop: space[1] },
  // Owner video (3 Dec): thin orange price/status text was unreadable on the phone — solid, theme-aware colours.
  cardPrice: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: fastQue.text, marginTop: space[1] },
  cardOffer: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.accent, marginTop: space[1] },
  cardStatus: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, color: fastQue.textSecondary, marginTop: space[1] },
  cardStatusOpen: { color: fastQue.success },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: space[2] },
  cardAction: { minHeight: 32, paddingHorizontal: space[3], borderRadius: 16, borderWidth: 1, borderColor: fastQue.border, backgroundColor: fastQue.input, alignItems: 'center', justifyContent: 'center' },
  cardActionPrimary: { borderColor: color.accent, backgroundColor: color.accent },
  cardActionPressed: { opacity: 0.8 },
  cardActionText: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, color: fastQue.text },
  cardActionPrimaryText: { fontFamily: font.bodyBold, fontSize: fontSize.xs, color: '#ffffff' },
  closedToday: {
    alignSelf: 'flex-start',
    fontFamily: font.bodyBold,
    fontSize: fontSize.xs,
    color: fastQue.warning,
    backgroundColor: fastQue.input,
    borderWidth: 1,
    borderColor: fastQue.warning,
    borderRadius: radius.sm,
    paddingHorizontal: space[2],
    paddingVertical: space[1],
    marginTop: space[2],
  },
});
