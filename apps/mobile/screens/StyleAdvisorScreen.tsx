import { useEffect, useState } from 'react';
import { FlatList, Image, StyleSheet, Text, TextInput, View } from 'react-native';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type * as ImagePicker from 'expo-image-picker';
import { Language, readsHindi } from '@barbercue/shared';
import type { HairstylePreviewDto, StyleAdvisorAllowanceDto } from '@barbercue/shared';
import { useLanguage } from '../lib/language-context';
import { font, fontSize, radius, space } from '../lib/theme';
import { Screen, SectionHeader, Card, Button, InlineError, Skeleton, SafeImage } from '../components/ui';
import type { HomeStackParamList, TabParamList } from '../navigation/types';
import { useThemedStyles, type ThemeTokens } from '../lib/theme-mode';
import { getAllowance, lookError, makeLooks, pickPhoto } from '../lib/style-looks-api';
import { hiText } from '../lib/hi-text';

// Registered in both HomeStack and AccountStack with the identical route shape.
type Props = CompositeScreenProps<NativeStackScreenProps<HomeStackParamList, 'StyleAdvisor'>, BottomTabScreenProps<TabParamList>>;
type Status = 'idle' | 'analyzing' | 'results';

// Same suggestions and wording as the website's StyleAdvisorFlow.
const SUGGESTIONS = [
  { name: 'Textured pompadour', prompt: 'A textured pompadour with volume at the front and tapered sides' },
  { name: 'Textured crop', prompt: 'A short textured crop with a soft fringe and clean tapered sides' },
  { name: 'Salon blowout', prompt: 'A smooth, bouncy blowout with volume and soft curled ends' },
  { name: 'Warm balayage', prompt: 'Warm caramel balayage with face-framing highlights and loose waves' },
  { name: 'Layered haircut', prompt: 'Shoulder-length layers with a soft face-framing shape and rounded ends' },
];

// AI Style Advisor (app parity with web #592, 10 Dec): free daily looks, no Premium lock. The
// customer's photo goes to Gemini through FastQue and is not stored.
export default function StyleAdvisorScreen({ navigation }: Props) {
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useLanguage();
  const hi = readsHindi(language);
  const L = (en: string, hin: string) => (hi ? hiText(hin) : en);
  const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [prompt, setPrompt] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<HairstylePreviewDto[]>([]);
  const [allowance, setAllowance] = useState<StyleAdvisorAllowanceDto | null | 'loading'>('loading');

  useEffect(() => {
    let cancelled = false;
    getAllowance()
      .then((a) => { if (!cancelled) setAllowance(a); })
      .catch(() => { if (!cancelled) setAllowance(null); });
    return () => { cancelled = true; };
  }, []);

  async function choose() {
    const picked = await pickPhoto();
    if (picked === 'denied') { setError(t.photoLibraryAccessNeeded); return; }
    if (!picked) return;
    setAsset(picked);
    setError(null);
    setStatus('idle');
  }

  async function analyze() {
    if (!asset) return;
    setStatus('analyzing');
    setError(null);
    try {
      const out = await makeLooks(asset, undefined, prompt.trim() || undefined);
      setResults(out.results);
      setStatus('results');
      if (allowance && allowance !== 'loading' && typeof out.freeLeftToday === 'number') {
        setAllowance({ ...allowance, freeLeftToday: out.freeLeftToday });
      }
    } catch (err) {
      setError(lookError(err, hi));
      setStatus('idle');
    }
  }

  if (allowance === 'loading') {
    return (
      <Screen contentStyle={styles.checkingContent}>
        <Skeleton style={styles.checkingSkeleton} />
      </Screen>
    );
  }

  const runSize = allowance?.advisorRunImages ?? 3;
  const needed = prompt.trim() ? 1 : runSize;
  const canMake = !!allowance?.available && allowance.freeLeftToday >= needed;

  if (status === 'results') {
    return (
      <Screen scroll={false} contentStyle={styles.screenContent}>
        <SectionHeader eyebrow={t.aiStyleAdvisorEyebrow} title={t.yourLooksTitle} subtitle={t.aiStyleMatchDisclaimer} />
        <FlatList
          data={results}
          keyExtractor={(item) => item.styleId}
          contentContainerStyle={styles.resultsList}
          ListFooterComponent={<Button title={L('Try another photo', 'दूसरी फ़ोटो आज़माएँ')} variant="outline" onPress={() => { setStatus('idle'); setResults([]); }} />}
          renderItem={({ item }) => (
            <Card style={styles.resultCard}>
              <SafeImage url={item.previewUrl} alt={item.styleName} style={styles.previewImage} />
              <Text style={styles.cardTitle}>{item.styleName}</Text>
              <Text style={styles.cardSubtitle}>{t.aiStyleMatchPrefix}{item.matchPercent}{t.aiStyleMatchSuffix}</Text>
              <Button title={t.tryThisLookAction} onPress={() => navigation.navigate('SearchTab', { screen: 'SalonSearch', params: item.styleId === 'custom' ? {} : { selectedStyleName: item.styleName } })} />
            </Card>
          )}
        />
      </Screen>
    );
  }

  return (
    <Screen contentStyle={styles.screenContent}>
      <SectionHeader
        eyebrow={t.aiStyleAdvisorEyebrow}
        title={t.previewYourNextLookTitle}
        subtitle={L(`Add a clear front photo. We make ${runSize} looks that suit your face.`, `सामने से ली गई साफ़ फ़ोटो जोड़ें। हम आपके चेहरे पर जँचने वाले ${runSize} लुक्स बनाएँगे।`)}
      />

      {asset && <Image source={{ uri: asset.uri }} style={styles.preview} />}

      <Button title={asset ? t.chooseDifferentPhotoAction : t.choosePhotoAction} variant="secondary" onPress={() => void choose()} style={styles.pickButton} />

      <Text style={styles.note}>{L('Describe your hairstyle or beard (optional)', 'अपना हेयरस्टाइल या दाढ़ी लिखें (वैकल्पिक)')}</Text>
      <View style={styles.chips}>
        {SUGGESTIONS.map((look) => (
          <Button
            key={look.name}
            title={look.name}
            variant={prompt === look.prompt ? 'secondary' : 'outline'}
            disabled={status === 'analyzing'}
            onPress={() => setPrompt(prompt === look.prompt ? '' : look.prompt)}
          />
        ))}
      </View>
      <TextInput
        accessibilityLabel="Describe your hairstyle"
        value={prompt}
        onChangeText={setPrompt}
        maxLength={400}
        multiline
        editable={status !== 'analyzing'}
        placeholder={L('Try: shoulder-length layers with soft waves', 'जैसे: कंधे तक लेयर्स और हल्की वेव्स')}
        style={styles.input}
      />

      {error && <InlineError message={error} />}

      {allowance ? (
        <Text style={styles.note}>
          {allowance.available
            ? L(`Free today: ${allowance.freeLeftToday} of ${allowance.freePerDay} pictures`, `आज मुफ़्त: ${allowance.freePerDay} में से ${allowance.freeLeftToday} तस्वीरें`)
            : L('AI looks are busy right now. Please try again later.', 'AI लुक्स अभी व्यस्त हैं। कृपया थोड़ी देर बाद कोशिश करें।')}
        </Text>
      ) : null}
      {allowance && allowance.available && !canMake && (
        <Text style={styles.note}>{L('You have used today\u2019s free looks. Come back tomorrow, or try one look in the Style Gallery.', 'आज के मुफ़्त लुक्स पूरे हो गए। कल फिर आएँ, या स्टाइल गैलरी में एक लुक आज़माएँ।')}</Text>
      )}

      <Button
        title={prompt.trim() ? L('Generate my look', 'मेरा लुक बनाएँ') : L(`Make ${runSize} looks for me`, `मेरे लिए ${runSize} लुक्स बनाएँ`)}
        onPress={() => void analyze()}
        loading={status === 'analyzing'}
        disabled={!asset || !canMake}
        style={styles.analyzeButton}
      />
      <Button
        title={L('Open AI Style Gallery', 'AI स्टाइल गैलरी खोलें')}
        variant="outline"
        onPress={() => navigation.navigate('StyleGallery')}
        style={styles.analyzeButton}
      />

      <Text style={styles.note}>{t.photoNotStoredNote}</Text>
    </Screen>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  screenContent: { padding: space[5] },
  checkingContent: { justifyContent: 'center', alignItems: 'center' },
  checkingSkeleton: { width: 200, height: 20, borderRadius: 6 },
  note: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginTop: space[4] },
  preview: { width: 180, height: 180, borderRadius: radius.lg, marginBottom: space[4], alignSelf: 'center' },
  previewImage: { width: '100%', height: 260, borderRadius: radius.md, marginBottom: space[3] },
  pickButton: { marginTop: space[2] },
  analyzeButton: { marginTop: space[3] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: space[2] },
  input: { borderWidth: 1, borderColor: color.border, borderRadius: radius.md, padding: space[3], marginTop: space[3], color: color.ink, fontFamily: font.bodyRegular, minHeight: 72, textAlignVertical: 'top' },
  resultsList: { paddingTop: space[2], paddingBottom: space[6] },
  resultCard: { marginBottom: space[3] },
  cardTitle: { fontFamily: font.displaySemiBold, fontSize: fontSize.base, color: color.ink },
  cardSubtitle: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: color.muted, marginTop: space[1], marginBottom: space[3] },
});
