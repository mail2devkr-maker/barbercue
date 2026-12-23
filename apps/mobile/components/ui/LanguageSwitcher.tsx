import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LANGUAGE_LABELS, LANGUAGE_SHORT_LABELS, Language } from '@barbercue/shared';
import { useLanguage } from '../../lib/language-context';
import { color, font, fontSize, lineHeightFor } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';

/**
 * Issue 9 (mobile launch mission) — directly visible, not buried in Account: rendered on the
 * pre-auth landing (RoleSelectScreen) and the customer Home header. One pill per
 * Language enum value: English, Hindi, and Hinglish (Hindi in Roman letters).
 *
 * `compact` renders LANGUAGE_SHORT_LABELS ("EN"/"HI"/"HIN") instead of LANGUAGE_LABELS' full word
 * ("English"/"हिन्दी") — not a smaller font (the mission's own "never solve cropping via
 * unreadably small text" rule), a shorter but still fully legible label. Home's premium header
 * packs a brand wordmark + location pill + this switcher + a bell into one row; at a 320px-wide
 * device the full-word pills left no room for the wordmark at all (it shrank to zero width) even
 * though nothing was clipped off-screen. AccountScreen/DashboardAccountScreen/RoleSelectScreen have
 * a full row to themselves and keep the default full-word labels.
 *
 * `onDark`: for a header or panel that stays dark in every look (the landing menu, the search header),
 * so the choices that are not selected stay readable.
 */
export function LanguageSwitcher({ compact = false, onDark = false }: { compact?: boolean; onDark?: boolean }) {
  const styles = useThemedStyles(makeStyles);
  const { language, setLanguage, t } = useLanguage();
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={t.language}>
      {Object.values(Language).map((lang) => (
        <Pressable
          key={lang}
          onPress={() => setLanguage(lang)}
          accessibilityRole="radio"
          accessibilityLabel={LANGUAGE_LABELS[lang]}
          accessibilityState={{ selected: language === lang }}
          style={[styles.pill, compact && styles.pillCompact, onDark && styles.pillOnDark, language === lang && (onDark ? styles.pillActiveOnDark : styles.pillActive)]}
        >
          <Text style={[styles.pillText, onDark && styles.pillTextOnDark, language === lang && (onDark ? styles.pillTextActiveOnDark : styles.pillTextActive)]}>
            {compact ? LANGUAGE_SHORT_LABELS[lang] : LANGUAGE_LABELS[lang]}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  // flexShrink: 0 — a sibling in a flex row (e.g. Home's header title) must never compress this
  // control instead of wrapping/truncating itself; see HomeScreen's header layout for the other
  // half of the Part 7 cropping fix (the row that was pushing this off-screen, not this component).
  row: { flexDirection: 'row', gap: 6, flexShrink: 0 },
  pill: {
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.border,
  },
  pillCompact: { minHeight: 28, paddingVertical: 4, paddingHorizontal: 6 },
  pillActive: { backgroundColor: color.ink, borderColor: color.ink },
  pillText: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: color.ink },
  pillTextActive: { color: surface.inverseText },
  pillOnDark: { borderColor: 'rgba(255,255,255,0.45)' },
  pillActiveOnDark: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  pillTextOnDark: { color: '#FFFFFF' },
  pillTextActiveOnDark: { color: '#141014' },
});
