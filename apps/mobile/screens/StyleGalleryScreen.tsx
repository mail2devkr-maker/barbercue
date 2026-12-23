import { useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type * as ImagePicker from 'expo-image-picker';
import { Language, STYLE_GALLERY_CATALOG, readsHindi } from '@barbercue/shared';
import type { HairstylePreviewDto, StyleAdvisorAllowanceDto } from '@barbercue/shared';
import { useLanguage } from '../lib/language-context';
import { font, fontSize, radius, space } from '../lib/theme';
import { Screen, SectionHeader, Card, Button, InlineError, SafeImage } from '../components/ui';
import type { HomeStackParamList, TabParamList } from '../navigation/types';
import { useThemedStyles, type ThemeTokens } from '../lib/theme-mode';
import { galleryImageUrl, getAllowance, lookError, makeLooks, pickPhoto } from '../lib/style-looks-api';
import { hiText } from '../lib/hi-text';

type Props = CompositeScreenProps<NativeStackScreenProps<HomeStackParamList, 'StyleGallery'>, BottomTabScreenProps<TabParamList>>;
type Kind = 'hair' | 'beard';
type Look = (typeof STYLE_GALLERY_CATALOG)[number];

// AI Style Gallery (app parity with web #592, 10 Dec): pick a look, add your photo, and Gemini
// draws that look on you. One free picture per try; the photo is not stored.
export default function StyleGalleryScreen({ navigation }: Props) {
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useLanguage();
  const hi = readsHindi(language);
  const L = (en: string, hin: string) => (hi ? hiText(hin) : en);
  const [kind, setKind] = useState<Kind>('hair');
  const [chosen, setChosen] = useState<Look | null>(null);
  const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<HairstylePreviewDto | null>(null);
  const [allowance, setAllowance] = useState<StyleAdvisorAllowanceDto | null>(null);

  useEffect(() => {
    let cancelled = false;
    getAllowance().then((a) => { if (!cancelled) setAllowance(a); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const looks = useMemo(() => STYLE_GALLERY_CATALOG.filter((s) => s.kind === kind), [kind]);
  const canMake = !!allowance?.available && allowance.freeLeftToday > 0;

  async function choose() {
    const picked = await pickPhoto();
    if (picked === 'denied') { setError(t.photoLibraryAccessNeeded); return; }
    if (!picked) return;
    setAsset(picked);
    setError(null);
    setResult(null);
  }

  async function putOnMe() {
    if (!asset || !chosen) return;
    setBusy(true);
    setError(null);
    try {
      const out = await makeLooks(asset, chosen.id);
      setResult(out.results[0] ?? null);
      if (allowance && typeof out.freeLeftToday === 'number') setAllowance({ ...allowance, freeLeftToday: out.freeLeftToday });
    } catch (err) {
      setError(lookError(err, hi));
    } finally {
      setBusy(false);
    }
  }

  if (chosen) {
    return (
      <Screen contentStyle={styles.screenContent}>
        <SectionHeader eyebrow={L('AI Style Gallery', 'AI स्टाइल गैलरी')} title={chosen.name} subtitle={chosen.note} />
        <View style={styles.pair}>
          <View style={styles.pairCol}>
            <Image source={{ uri: galleryImageUrl(chosen.id) }} style={styles.pairImg} />
            <Text style={styles.caption}>{L('Example', 'उदाहरण')}</Text>
          </View>
          <View style={styles.pairCol}>
            {result ? (
              <SafeImage url={result.previewUrl} alt={`You with ${chosen.name}`} style={styles.pairImg} />
            ) : asset ? (
              <Image source={{ uri: asset.uri }} style={styles.pairImg} />
            ) : (
              <View style={[styles.pairImg, styles.empty]}><Text style={styles.caption}>{L('Your photo', 'आपकी फ़ोटो')}</Text></View>
            )}
            <Text style={styles.caption}>{result ? L('You, with this look', 'आप, इस लुक में') : L('Your photo', 'आपकी फ़ोटो')}</Text>
          </View>
        </View>

        {error && <InlineError message={error} />}

        <Button title={asset ? t.chooseDifferentPhotoAction : t.choosePhotoAction} variant="secondary" onPress={() => void choose()} style={styles.gap} />
        <Button
          title={L('Put this look on me', 'यह लुक मुझ पर लगाएँ')}
          onPress={() => void putOnMe()}
          loading={busy}
          disabled={!asset || !canMake}
          style={styles.gap}
        />
        {result && (
          <Button
            title={t.tryThisLookAction}
            variant="outline"
            onPress={() => navigation.navigate('SearchTab', { screen: 'SalonSearch', params: { selectedStyleName: chosen.name } })}
            style={styles.gap}
          />
        )}
        <Button title={L('Back to all looks', 'सभी लुक्स पर वापस')} variant="outline" onPress={() => { setChosen(null); setResult(null); setError(null); }} style={styles.gap} />

        {allowance && (
          <Text style={styles.note}>
            {allowance.available
              ? L(`Free today: ${allowance.freeLeftToday} of ${allowance.freePerDay} pictures`, `आज मुफ़्त: ${allowance.freePerDay} में से ${allowance.freeLeftToday} तस्वीरें`)
              : L('AI looks are busy right now. Please try again later.', 'AI लुक्स अभी व्यस्त हैं। कृपया थोड़ी देर बाद कोशिश करें।')}
          </Text>
        )}
        <Text style={styles.note}>{t.photoNotStoredNote}</Text>
      </Screen>
    );
  }

  return (
    <Screen scroll={false} contentStyle={styles.listContent}>
      <FlatList
        data={looks}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={styles.row}
        ListHeaderComponent={
          <View>
            <SectionHeader
              eyebrow={L('AI Style Gallery', 'AI स्टाइल गैलरी')}
              title={L('Pick a look to try on', 'आज़माने के लिए लुक चुनें')}
              subtitle={L('Tap a look, add your photo, and see it on you.', 'लुक चुनें, अपनी फ़ोटो जोड़ें और उसे खुद पर देखें।')}
            />
            <View style={styles.tabs}>
              {(['hair', 'beard'] as const).map((k) => (
                <Pressable key={k} onPress={() => setKind(k)} style={[styles.tab, kind === k && styles.tabOn]} accessibilityRole="button" accessibilityState={{ selected: kind === k }}>
                  <Text style={[styles.tabText, kind === k && styles.tabTextOn]}>{k === 'hair' ? L('Hair', 'बाल') : L('Beard', 'दाढ़ी')}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable style={styles.cell} onPress={() => setChosen(item)} accessibilityRole="button" accessibilityLabel={item.name}>
            <Card style={styles.cellCard}>
              <Image source={{ uri: galleryImageUrl(item.id) }} style={styles.cellImg} />
              <Text style={styles.cellTitle} numberOfLines={1}>{item.name}</Text>
            </Card>
          </Pressable>
        )}
      />
    </Screen>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  screenContent: { padding: space[5] },
  listContent: { paddingHorizontal: space[4], paddingTop: space[4] },
  row: { gap: space[3] },
  cell: { flex: 1, marginBottom: space[3] },
  cellCard: { padding: space[2] },
  cellImg: { width: '100%', aspectRatio: 1, borderRadius: radius.md, marginBottom: space[2] },
  cellTitle: { fontFamily: font.displaySemiBold, fontSize: fontSize.sm, color: color.ink },
  tabs: { flexDirection: 'row', gap: space[2], marginBottom: space[4] },
  tab: { paddingVertical: space[2], paddingHorizontal: space[4], borderRadius: radius.lg, borderWidth: 1, borderColor: color.border },
  tabOn: { backgroundColor: color.ink, borderColor: color.ink },
  tabText: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: color.ink },
  tabTextOn: { color: color.surface },
  pair: { flexDirection: 'row', gap: space[3], marginBottom: space[3] },
  pairCol: { flex: 1, alignItems: 'center' },
  pairImg: { width: '100%', aspectRatio: 3 / 4, borderRadius: radius.md },
  empty: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.border, borderStyle: 'dashed' },
  caption: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginTop: space[1] },
  gap: { marginTop: space[3] },
  note: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginTop: space[4] },
});
