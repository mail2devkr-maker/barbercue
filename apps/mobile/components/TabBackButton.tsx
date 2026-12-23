import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { useNavigation, type NavigationProp, type ParamListBase } from '@react-navigation/native';
import { font, fontSize } from '../lib/theme';
import { useLanguage } from '../lib/language-context';
import { useThemedStyles, useThemeTokens } from '../lib/theme-mode';
import { GradientView } from './ui/GradientView';
import { hiText } from '../lib/hi-text';
import { readsHindi } from '@barbercue/shared';

type Nav = NavigationProp<ParamListBase>;

/** The nearest bottom-tab navigator above this screen, if any. */
function tabNavigatorOf(navigation: Nav): Nav | null {
  let current: Nav | undefined = navigation;
  while (current) {
    if (current.getState()?.type === 'tab') return current;
    current = current.getParent();
  }
  return null;
}

/**
 * Owner report (18 Nov): "there is no back button in the app". Tab screens (Search, Bookings, Queue,
 * Shop, Account...) had no way back except the phone's own back gesture. This "‹ Back" returns to
 * the previous screen (tab history), and when the app was opened straight on this tab it goes to
 * the first tab (the Dashboard). Android and iOS identical.
 */
export function TabBackButton({ style, compact = false }: { style?: StyleProp<ViewStyle>; compact?: boolean }) {
  const styles = useThemedStyles(makeStyles);
  const { fastQue: fq } = useThemeTokens();
  const navigation = useNavigation<Nav>();
  const { language } = useLanguage();
  const label = readsHindi(language) ? hiText('पीछे') : 'Back';

  function goBack() {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    const tabs = tabNavigatorOf(navigation);
    const first = tabs?.getState()?.routeNames[0];
    if (tabs && first) tabs.navigate(first);
  }

  return (
    <Pressable
      onPress={goBack}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[compact ? styles.compact : styles.button, style]}
    >
      {/* Owner video (3 Dec): same pink gradient pill as the Assistant button. */}
      <GradientView colors={[fq.gradientStart, fq.gradientMid, fq.gradientEnd]} stops={[0, 0.55, 1]} style={styles.pill}>
        <Text style={styles.text}>{`‹ ${label}`}</Text>
      </GradientView>
    </Pressable>
  );
}

const makeStyles = () => StyleSheet.create({
  button: { alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center', marginBottom: 4 },
  compact: { alignSelf: 'flex-start' },
  pill: { flexDirection: 'row', alignItems: 'center', height: 34, paddingHorizontal: 14, borderRadius: 17 },
  text: { fontFamily: font.bodyBold, fontSize: fontSize.sm, color: '#ffffff' },
});
