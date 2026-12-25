import { Pressable, StyleSheet, Text, View } from 'react-native';
import { color, fastQue, font, fontSize } from '../../lib/theme';
import { useLanguage } from '../../lib/language-context';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../lib/theme-mode';

/**
 * Issue 7 (mobile stabilization mission) — a directly-visible entry point to the existing
 * NotificationsScreen, so an owner/staff/customer doesn't have to already know to drill into
 * Account first. Native-drawn (matches TabIcon's own reasoning: no font-glyph dependency), badge
 * count capped the same way the Account tab's own tabBarBadge already is.
 */
export function NotificationBell({ unreadCount, onPress, tone = 'light' }: { unreadCount: number; onPress: () => void; tone?: 'light' | 'dark' | 'onBrandBar' }) {
  const { color, fastQue } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const { t } = useLanguage();
  // Owner report (16 Nov): the bell was dark ink on the dark owner dashboard and effectively
  // invisible. Every place the bell is used sits on a dark surface, so 'light' is the default.
  // The brand bar is dark in every theme, also when fastQue.text is dark ink (light theme).
  const stroke = tone === 'onBrandBar' ? '#f7f5f4' : tone === 'light' ? fastQue.text : color.ink;
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={unreadCount > 0 ? `${t.notifications}, ${unreadCount}${t.unreadSuffix}` : t.notifications}
      style={styles.button}
    >
      <View style={styles.bellShape}>
        <View style={[styles.bellBody, { borderColor: stroke }]} />
        {tone === 'onBrandBar' ? <View style={[styles.bellBrim, { backgroundColor: stroke }]} /> : null}
        <View style={[styles.bellClapper, { backgroundColor: stroke }]} />
      </View>
      {unreadCount > 0 && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
        </View>
      )}
    </Pressable>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  button: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  bellShape: { width: 20, height: 20, alignItems: 'center' },
  bellBody: {
    width: 16,
    height: 14,
    borderWidth: 2,
    borderColor: color.ink,
    borderBottomWidth: 0,
    borderTopLeftRadius: 9,
    borderTopRightRadius: 9,
  },
  bellBrim: { width: 20, height: 2, borderRadius: 1 },
  bellClapper: { width: 6, height: 3, borderRadius: 2, backgroundColor: color.ink, marginTop: 1 },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    backgroundColor: color.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#ffffff', fontFamily: font.bodyBold, fontSize: 9 },
});
