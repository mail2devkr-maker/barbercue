import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import {
  DISCOVERY_PATHS,
  Language,
  rankRecommendedShops,
  withViewerDistance,
  type PaginatedResult,
  type SalonListItemDto,
  readsHindi,
} from '@barbercue/shared';
import { apiFetch } from '../../lib/api';
import { font, space } from '../../lib/theme';
import { useLanguage } from '../../lib/language-context';
import { useThemeTokens } from '../../lib/theme-mode';
import { DEFAULT_DISCOVERY_FILTERS, buildDiscoveryQuery } from '../../lib/discovery-search';
import { cityQueryParams, getLocationChoice } from '../../lib/location-choice';
import { getViewerCoordinatesIfAllowed } from '../../lib/nearby-city-fallback';
import { SafeImage, Skeleton } from '../ui';
import { hiText } from '../../lib/hi-text';

export const QUEUE_ART = {
  hero: require('../../assets/dashboard/queue_hero.png') as ImageSourcePropType,
};

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ready'; data: SalonListItemDto[] };

/** Loads real discovery results for the customer's chosen city / location and ranks them. */
export function useRecommendedShops() {
  const [shops, setShops] = useState<Load>({ state: 'loading' });
  const load = useCallback(async () => {
    try {
      const choice = getLocationChoice();
      const coords = choice?.kind === 'gps' ? choice.coords : null;
      const viewer = coords ? null : await getViewerCoordinatesIfAllowed();
      const built = buildDiscoveryQuery({
        text: '',
        coords,
        filters: DEFAULT_DISCOVERY_FILTERS,
        favoriteIds: null,
        city: cityQueryParams(choice),
        viewer,
      });
      if (built.kind !== 'search') return setShops({ state: 'ready', data: [] });
      const result = await apiFetch<PaginatedResult<SalonListItemDto>>(`${DISCOVERY_PATHS.salons}?${built.query}`);
      setShops({ state: 'ready', data: rankRecommendedShops(withViewerDistance(result.items, viewer)) });
    } catch {
      setShops({ state: 'error' });
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { shops, reload: load };
}

export type ShopIntent = 'join' | 'book';

export function RecommendedShops({
  shops,
  onOpen,
  onSeeAll,
}: {
  shops: Load;
  onOpen: (shop: SalonListItemDto, intent: ShopIntent) => void;
  onSeeAll: () => void;
}) {
  const { language } = useLanguage();
  const hi = readsHindi(language);
  const { fastQue } = useThemeTokens(); // drawn on PremiumScreen
  return (
    <View testID="recommended-shops">
      <View style={styles.headRow}>
        <Text style={styles.headStar}>★</Text>
        <Text style={[styles.headTitle, { color: fastQue.text }]} accessibilityRole="header">
          {hi ? hiText('आपके पास के सुझाए गए सैलून') : 'Recommended Shops Near You'}
        </Text>
        <Pressable onPress={onSeeAll} hitSlop={8} accessibilityRole="link">
          <Text style={styles.seeAll}>{hi ? hiText('सभी देखें →') : 'See All →'}</Text>
        </Pressable>
      </View>
      {shops.state === 'loading' && (
        <View style={{ gap: space[3] }}>
          <Skeleton style={styles.skeleton} />
          <Skeleton style={styles.skeleton} />
        </View>
      )}
      {shops.state === 'error' && (
        <Text style={[styles.muted, { color: fastQue.textSecondary }]}>{hi ? hiText('सैलून लोड नहीं हो सके।') : "Couldn't load nearby shops."}</Text>
      )}
      {shops.state === 'ready' && shops.data.length === 0 && (
        <Text style={[styles.muted, { color: fastQue.textSecondary }]}>{hi ? hiText('अभी आपके पास कोई सैलून नहीं मिला।') : 'No shops found near you yet.'}</Text>
      )}
      {shops.state === 'ready' &&
        shops.data.map((shop) => <ShopCard key={shop.id} shop={shop} hi={hi} onOpen={onOpen} />)}
    </View>
  );
}

function ShopCard({ shop, hi, onOpen }: { shop: SalonListItemDto; hi: boolean; onOpen: (s: SalonListItemDto, i: ShopIntent) => void }) {
  const queueOpen = shop.isOpenNow !== false && !shop.queuePaused;
  const bookOpen = !shop.bookingsPaused;
  const meta: string[] = [];
  if (shop.distanceKm !== null) meta.push(`${shop.distanceKm} km`);
  if (shop.isOpenNow === true) meta.push(hi ? hiText('अभी खुला') : 'Open now');
  else if (shop.isOpenNow === false) meta.push(hi ? hiText('अभी बंद') : 'Closed now');
  const tag = shop.selectedService?.name ?? null;
  return (
    <Pressable style={styles.card} onPress={() => onOpen(shop, 'book')} accessibilityRole="button" accessibilityLabel={shop.name}>
      {/* The shop's own photo, given depth: a darker base under a slightly tilted face, a gloss
          strip on top and a coloured glow, so it reads as a 3D tile without changing the photo. */}
      <View style={styles.thumbBase} testID={`shop-photo-${shop.id}`}>
        <View style={styles.thumb}>
          {shop.coverPhotoUrl ? (
            <SafeImage url={shop.coverPhotoUrl} alt={shop.name} style={styles.thumbImg} />
          ) : (
            <View style={styles.initialTile}>
              <Text style={styles.initial}>{shop.name.trim().charAt(0).toUpperCase() || '★'}</Text>
            </View>
          )}
          <View style={styles.gloss} pointerEvents="none" />
        </View>
      </View>
      <View style={styles.body}>
        <Text style={styles.name} numberOfLines={1}>
          {shop.name}
          {shop.verified ? <Text style={styles.verified}> ✔</Text> : null}
        </Text>
        {meta.length > 0 && <Text style={styles.meta} numberOfLines={1}>📍 {meta.join(' • ')}</Text>}
        {shop.ratingAverage !== null && (
          <Text style={styles.meta}>⭐ {shop.ratingAverage.toFixed(1)} ({shop.ratingCount})</Text>
        )}
        {shop.waitingCount > 0 && (
          <Text style={styles.waiting}>{hi ? hiText(`${shop.waitingCount} लोग कतार में`) : `${shop.waitingCount} in queue`}</Text>
        )}
        {tag && <Text style={styles.tag} numberOfLines={1}>{tag}</Text>}
      </View>
      <View style={styles.actions}>
        <Pressable
          testID={`join-${shop.id}`}
          disabled={!queueOpen}
          onPress={() => onOpen(shop, 'join')}
          style={({ pressed }) => [styles.btn, styles.btnJoin, !queueOpen && styles.btnOff, pressed && styles.btnPressed]}
          accessibilityRole="button"
          accessibilityState={{ disabled: !queueOpen }}
          accessibilityLabel={`${hi ? hiText('कतार में जुड़ें') : 'Join queue'}: ${shop.name}`}
        >
          <View style={[styles.btnFace, styles.btnFaceJoin]}>
            <Text style={styles.btnIcon}>👥</Text>
            <Text style={styles.btnText}>{hi ? hiText('कतार\nजुड़ें') : 'Join\nQueue'}</Text>
          </View>
        </Pressable>
        <Pressable
          testID={`book-${shop.id}`}
          disabled={!bookOpen}
          onPress={() => onOpen(shop, 'book')}
          style={({ pressed }) => [styles.btn, styles.btnBook, !bookOpen && styles.btnOff, pressed && styles.btnPressed]}
          accessibilityRole="button"
          accessibilityState={{ disabled: !bookOpen }}
          accessibilityLabel={`${hi ? hiText('बुक करें') : 'Book now'}: ${shop.name}`}
        >
          <View style={[styles.btnFace, styles.btnFaceBook]}>
            <Text style={styles.btnIcon}>📅</Text>
            <Text style={styles.btnText}>{hi ? hiText('अभी\nबुक') : 'Book\nNow'}</Text>
          </View>
        </Pressable>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: space[4], marginBottom: space[3] },
  headStar: { fontSize: 20, color: '#ff2e93' },
  headTitle: { flex: 1, fontFamily: font.bodySemiBold, fontSize: 17, color: '#ffffff' },
  seeAll: { fontFamily: font.bodySemiBold, fontSize: 13, color: '#ff4fa8' },
  muted: { fontFamily: font.bodyRegular, fontSize: 14, color: 'rgba(236,225,255,0.75)' },
  skeleton: { height: 120, borderRadius: 20 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    marginBottom: space[3],
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(139,61,255,0.55)',
    backgroundColor: '#170a2c',
    shadowColor: '#8b3dff',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  thumbBase: {
    width: 86,
    height: 90,
    borderRadius: 18,
    paddingBottom: 5,
    backgroundColor: '#3a1675',
    shadowColor: '#ff2e93',
    shadowOpacity: 0.45,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
    transform: [{ perspective: 600 }, { rotateY: '-8deg' }, { rotateX: '4deg' }],
  },
  thumb: {
    flex: 1,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#24113f',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  thumbImg: { width: '100%', height: '100%' },
  gloss: { position: 'absolute', top: 0, left: 0, right: 0, height: '38%', backgroundColor: 'rgba(255,255,255,0.14)' },
  initialTile: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#5b23c4' },
  initial: { fontFamily: font.bodySemiBold, fontSize: 36, color: '#ffffff' },
  body: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontFamily: font.bodySemiBold, fontSize: 15, color: '#ffffff' },
  verified: { color: '#4aa3ff', fontSize: 13 },
  meta: { fontFamily: font.bodyRegular, fontSize: 12, color: 'rgba(236,225,255,0.82)' },
  waiting: { fontFamily: font.bodySemiBold, fontSize: 12, color: '#3ee07a' },
  tag: {
    alignSelf: 'flex-start',
    marginTop: 3,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)',
    fontFamily: font.bodyRegular,
    fontSize: 11,
    color: '#ffffff',
  },
  actions: { gap: 8, width: 92 },
  // "3D" buttons: a darker base (btn) under a lighter face, offset by 3px, plus a coloured glow.
  btn: { borderRadius: 14, paddingBottom: 3, shadowOpacity: 0.55, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  btnJoin: { backgroundColor: '#4b1fb0', shadowColor: '#8b3dff' },
  btnBook: { backgroundColor: '#b4540a', shadowColor: '#ff8a1f' },
  btnPressed: { paddingBottom: 0, marginTop: 3, shadowOpacity: 0.25 },
  btnOff: { opacity: 0.4 },
  btnFace: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 14, borderTopWidth: 1 },
  btnFaceJoin: { backgroundColor: '#7a3cff', borderTopColor: '#b28cff' },
  btnFaceBook: { backgroundColor: '#ff8a1f', borderTopColor: '#ffc48a' },
  btnIcon: { fontSize: 18 },
  btnText: { flex: 1, fontFamily: font.bodySemiBold, fontSize: 12, lineHeight: 14, color: '#ffffff' },
});
