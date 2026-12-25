import { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Speech from 'expo-speech';
import {
  OWNER_VOICE_STYLES,
  OWNER_VOICE_TONES,
  readsHindi,
  speechLocaleForVoiceStyle,
  type OwnerVoiceStyle,
  type OwnerVoiceTone,
} from '@barbercue/shared';
import { useLanguage } from '../../lib/language-context';
import { hiText } from '../../lib/hi-text';
import {
  setMobileOwnerVoiceProfile,
  useMobileOwnerVoiceProfile,
} from '../../lib/owner-voice-preference';
import { speakBooking } from '../../lib/voice-announce';
import { color, font, fontSize, lineHeightFor, radius, space } from '../../lib/theme';
import { Button, Card } from '../ui';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';

function primarySubtag(locale: string | undefined): string {
  return locale?.split(/[-_]/)[0]?.toLowerCase() ?? '';
}

const EN = {
  title: 'Booking voice & regional announcements',
  note: 'FastQue speaks when a booking or a Live Queue customer comes in while the app is open. Your choice is saved on this phone only.',
  language: 'Announcement language',
  tone: 'Voice tone',
  toneNote: 'The voices themselves come from your phone. Listen before you choose.',
  voice: 'Installed voice',
  automatic: 'Best match, chosen by FastQue',
  noVoice: 'This phone has no voice for this language. Add one in the phone settings, under text-to-speech.',
  noHindi: 'This phone has no Hindi voice. Add one in the phone settings, under text-to-speech, then try again.',
  noHindiIphone: 'This iPhone has no Hindi voice. Add one in Settings, Accessibility, under Spoken Content or Read & Speak, then open FastQue again.',
  more: 'Show all voices',
  listen: 'Preview selected voice',
  styles: { ACCOUNT: 'Same as app language', HINDI: 'Hindi', ENGLISH: 'English', HINDI_BIHAR: 'Hindi (Bihar style)' } as Record<OwnerVoiceStyle, string>,
  tones: { NATURAL: 'Natural', LIGHT: 'Female style (lighter)', DEEP: 'Male style (deeper)' } as Record<OwnerVoiceTone, string>,
};
const HI: typeof EN = {
  title: 'बुकिंग की आवाज़ और क्षेत्रीय घोषणाएँ',
  note: 'ऐप खुला हो और नई बुकिंग या लाइव क्यू का ग्राहक आए, तो FastQue बोलकर बताता है। आपकी पसंद सिर्फ़ इसी फ़ोन में सेव होती है।',
  language: 'किस भाषा में बोले',
  tone: 'आवाज़ कैसी हो',
  toneNote: 'आवाज़ें आपके फ़ोन की अपनी हैं। चुनने से पहले सुन लें।',
  voice: 'इस फ़ोन की आवाज़ें',
  automatic: 'सबसे सही आवाज़ FastQue चुने',
  noVoice: 'इस फ़ोन में इस भाषा की आवाज़ नहीं है। फ़ोन की सेटिंग में text-to-speech से जोड़ें।',
  noHindi: 'इस फ़ोन में हिंदी आवाज़ नहीं है। फ़ोन की सेटिंग में text-to-speech से जोड़ें, फिर कोशिश करें।',
  noHindiIphone: 'इस iPhone में हिंदी आवाज़ नहीं है। Settings, Accessibility में Spoken Content या Read & Speak से जोड़ें, फिर FastQue दोबारा खोलें।',
  more: 'सारी आवाज़ें दिखाएँ',
  listen: 'चुनी हुई आवाज़ सुनें',
  styles: { ACCOUNT: 'ऐप की भाषा में', HINDI: 'हिंदी', ENGLISH: 'अंग्रेज़ी', HINDI_BIHAR: 'हिंदी (बिहारी अंदाज़)' },
  tones: { NATURAL: 'सामान्य', LIGHT: 'महिला जैसी, हल्की', DEEP: 'पुरुष जैसी, भारी' },
};
/** Some phones carry fifty voices for one language; the rest open on request. */
const FIRST_VOICES = 5;

export function OwnerVoiceSettingsCard() {
  const styles = useThemedStyles(makeStyles);
  const { language } = useLanguage();
  const c = readsHindi(language) ? hiText(HI) : EN;
  const profile = useMobileOwnerVoiceProfile();
  const [showAll, setShowAll] = useState(false);
  const [voices, setVoices] = useState<Speech.Voice[]>([]);
  const [warning, setWarning] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Speech.getAvailableVoicesAsync()
      .then((result) => {
        if (!cancelled) setVoices(result);
      })
      .catch(() => {
        if (!cancelled) setVoices([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const locale = speechLocaleForVoiceStyle(profile.style, language);
  const compatibleVoices = useMemo(() => {
    const primary = primarySubtag(locale);
    return voices
      .filter((voice) => primarySubtag(voice.language) === primary)
      .sort((left, right) => {
        const leftExact = left.language?.toLowerCase() === locale.toLowerCase() ? 0 : 1;
        const rightExact = right.language?.toLowerCase() === locale.toLowerCase() ? 0 : 1;
        return leftExact - rightExact || left.name.localeCompare(right.name);
      });
  }, [locale, voices]);

  // The chosen voice stays in sight even when it is far down the list.
  const shownVoices = showAll
    ? compatibleVoices
    : compatibleVoices.filter((voice, index) => index < FIRST_VOICES || voice.identifier === profile.voiceIdentifier);

  function setStyle(style: OwnerVoiceStyle) {
    setWarning(null);
    void setMobileOwnerVoiceProfile({ ...profile, style, voiceIdentifier: null });
  }

  function setTone(tone: OwnerVoiceTone) {
    setWarning(null);
    void setMobileOwnerVoiceProfile({ ...profile, tone });
  }

  function selectVoice(identifier: string | null) {
    setWarning(null);
    void setMobileOwnerVoiceProfile({ ...profile, voiceIdentifier: identifier });
  }

  function preview() {
    setWarning(null);
    speakBooking({
      event: 'preview',
      bookingId: 'voice-preview',
      language,
      onHindiVoiceMissing: () =>
        setWarning(Platform.OS === 'ios' ? c.noHindiIphone : c.noHindi),
    });
  }

  return (
    <Card style={styles.card}>
      <Text style={styles.title}>{c.title}</Text>
      <Text style={styles.note}>
        {c.note}
      </Text>

      <Text style={styles.label}>{c.language}</Text>
      <View style={styles.pillRow}>
        {OWNER_VOICE_STYLES.map((style) => (
          <Pressable
            key={style}
            onPress={() => setStyle(style)}
            accessibilityRole="button"
            accessibilityState={{ selected: profile.style === style }}
            style={[styles.pill, profile.style === style && styles.pillActive]}
          >
            <Text style={[styles.pillText, profile.style === style && styles.pillTextActive]}>
              {c.styles[style]}
            </Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>{c.tone}</Text>
      <View style={styles.pillRow}>
        {OWNER_VOICE_TONES.map((tone) => (
          <Pressable
            key={tone}
            onPress={() => setTone(tone)}
            accessibilityRole="button"
            accessibilityState={{ selected: profile.tone === tone }}
            style={[styles.pill, profile.tone === tone && styles.pillActive]}
          >
            <Text style={[styles.pillText, profile.tone === tone && styles.pillTextActive]}>
              {c.tones[tone]}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.caption}>
        {c.toneNote}
      </Text>

      <Text style={styles.label}>{c.voice}</Text>
      <Pressable
        onPress={() => selectVoice(null)}
        accessibilityRole="button"
        accessibilityState={{ selected: profile.voiceIdentifier === null }}
        style={[styles.voiceRow, profile.voiceIdentifier === null && styles.voiceRowActive]}
      >
        <Text style={styles.voiceName}>{c.automatic}</Text>
        <Text style={styles.voiceMeta}>{locale}</Text>
      </Pressable>
      {shownVoices.map((voice) => (
        <Pressable
          key={voice.identifier}
          onPress={() => selectVoice(voice.identifier)}
          accessibilityRole="button"
          accessibilityState={{ selected: profile.voiceIdentifier === voice.identifier }}
          style={[styles.voiceRow, profile.voiceIdentifier === voice.identifier && styles.voiceRowActive]}
        >
          <Text style={styles.voiceName}>{voice.name}</Text>
          <Text style={styles.voiceMeta}>{voice.language}</Text>
        </Pressable>
      ))}
      {shownVoices.length < compatibleVoices.length && (
        <Pressable onPress={() => setShowAll(true)} accessibilityRole="button" style={styles.more}>
          <Text style={styles.voiceName}>{`${c.more} (${compatibleVoices.length})`}</Text>
        </Pressable>
      )}
      {compatibleVoices.length === 0 && (
        <Text style={styles.warning}>
          {c.noVoice}
        </Text>
      )}

      {warning && <Text style={styles.warning}>{warning}</Text>}
      <Button title={c.listen} variant="outline" onPress={preview} style={styles.previewButton} />
    </Card>
  );
}

const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  card: { marginBottom: space[4] },
  title: {
    fontFamily: font.displaySemiBold,
    fontSize: fontSize.lg,
    lineHeight: lineHeightFor(fontSize.lg),
    color: color.ink,
    marginBottom: space[2],
  },
  note: {
    fontFamily: font.bodyRegular,
    fontSize: fontSize.sm,
    lineHeight: lineHeightFor(fontSize.sm),
    color: color.muted,
    marginBottom: space[4],
  },
  label: {
    fontFamily: font.bodySemiBold,
    fontSize: fontSize.sm,
    lineHeight: lineHeightFor(fontSize.sm),
    color: color.ink,
    marginTop: space[2],
    marginBottom: space[2],
  },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  pill: {
    minHeight: 40,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
  },
  pillActive: { backgroundColor: color.ink, borderColor: color.ink },
  pillText: {
    fontFamily: font.bodySemiBold,
    fontSize: fontSize.xs,
    lineHeight: lineHeightFor(fontSize.xs),
    color: color.ink,
  },
  pillTextActive: { color: surface.inverseText },
  caption: {
    fontFamily: font.bodyRegular,
    fontSize: fontSize.xs,
    lineHeight: lineHeightFor(fontSize.xs),
    color: color.muted,
    marginTop: space[2],
    marginBottom: space[2],
  },
  voiceRow: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.md,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    marginBottom: space[2],
  },
  more: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  voiceRowActive: { borderColor: color.accent, backgroundColor: color.goldSoft },
  voiceName: {
    fontFamily: font.bodySemiBold,
    fontSize: fontSize.sm,
    lineHeight: lineHeightFor(fontSize.sm),
    color: color.ink,
  },
  voiceMeta: {
    fontFamily: font.bodyRegular,
    fontSize: fontSize.xs,
    lineHeight: lineHeightFor(fontSize.xs),
    color: color.muted,
    marginTop: 2,
  },
  warning: {
    fontFamily: font.bodyMedium,
    fontSize: fontSize.xs,
    lineHeight: lineHeightFor(fontSize.xs),
    color: color.accent,
    marginTop: space[2],
  },
  previewButton: { marginTop: space[3] },
});
