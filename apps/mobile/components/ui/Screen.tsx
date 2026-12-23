import { useEffect, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardAwareScroll } from '../../lib/keyboard-aware';
import { space } from '../../lib/theme';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../lib/theme-mode';

interface ScreenProps {
  children: ReactNode;
  /** Scrollable content (most screens) vs. a fixed layout (e.g. a screen that manages its own
   * ScrollView/FlatList, or a centered empty/loading state). Defaults to scrollable. */
  scroll?: boolean;
  /** Pull-to-refresh — only meaningful when scroll is true. */
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
  edges?: Array<'top' | 'bottom'>;
  /** A scrolling screen goes back to the top when this changes (e.g. its own tab was switched). */
  topKey?: string;
}

/**
 * Base screen wrapper: cream surface, safe-area padding, optional scroll + pull-to-refresh. Every
 * top-level tab/stack screen should use this instead of hand-rolling its own root View so safe
 * areas and background are never re-solved per screen.
 */
export function Screen({ children, scroll = true, refreshing, onRefresh, contentStyle, edges = ['top', 'bottom'], topKey }: ScreenProps) {
  const insets = useSafeAreaInsets();
  const { color } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const keyboardAware = useKeyboardAwareScroll({ padAndroid: false });
  const { scrollRef } = keyboardAware;
  useEffect(() => { if (topKey !== undefined) scrollRef.current?.scrollTo({ y: 0, animated: false }); }, [topKey, scrollRef]);
  const padding = {
    paddingTop: edges.includes('top') ? insets.top : 0,
    paddingBottom: edges.includes('bottom') ? insets.bottom : 0,
  };

  // Android: the whole screen avoids the keyboard (below). iOS: a fixed screen avoids it here and a
  // scrolling screen adjusts its insets automatically.
  const fixed = <View style={[styles.root, padding, contentStyle]}>{children}</View>;
  const content = !scroll ? (
    Platform.OS === 'ios' ? <KeyboardAvoidingView style={styles.root} behavior="padding">{fixed}</KeyboardAvoidingView> : fixed
  ) : (
    <ScrollView
      {...keyboardAware.scrollProps}
      style={styles.root}
      contentContainerStyle={[styles.scrollContent, padding, contentStyle]}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} tintColor={color.accent} colors={[color.accent]} />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  );
  return Platform.OS === 'android' ? (
    <KeyboardAvoidingView style={styles.root} behavior="padding">{content}</KeyboardAvoidingView>
  ) : content;
}

const makeStyles = ({ color }: ThemeTokens) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: color.surface },
    scrollContent: { flexGrow: 1, padding: space[5] },
  });
