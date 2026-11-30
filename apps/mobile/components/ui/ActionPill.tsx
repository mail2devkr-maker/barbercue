import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';
import { font, fontSize } from '../../lib/theme';
import { GradientView } from './GradientView';

/**
 * Coloured booking-action pill with an icon, matching the website's BookingActionsBar: Maps-style
 * directions, green call, purple share, WhatsApp green, brand-gradient book again, amber reschedule.
 * Icons are bundled PNGs (assets/actions), so this ships over OTA with no native dependency.
 */
export type ActionPillKind = 'directions' | 'call' | 'share' | 'whatsapp' | 'rebook' | 'reschedule' | 'cancel';

const ICONS: Record<ActionPillKind, ImageSourcePropType> = {
  directions: require('../../assets/actions/pin.png'),
  call: require('../../assets/actions/phone.png'),
  share: require('../../assets/actions/share.png'),
  whatsapp: require('../../assets/actions/whatsapp.png'),
  rebook: require('../../assets/actions/repeat.png'),
  reschedule: require('../../assets/actions/calendar.png'),
  cancel: require('../../assets/actions/cancel.png'),
};

const LOOK: Record<ActionPillKind, { bg: string; border: string; text: string }> = {
  directions: { bg: '#ffffff', border: '#dadce0', text: '#1a73e8' },
  call: { bg: '#e6f4ea', border: '#b7dfc2', text: '#137333' },
  share: { bg: '#f3e8ff', border: '#dcc4fb', text: '#6b21a8' },
  whatsapp: { bg: '#25d366', border: '#25d366', text: '#ffffff' },
  rebook: { bg: '#f20a83', border: 'transparent', text: '#ffffff' },
  reschedule: { bg: '#fff4e0', border: '#f6d39a', text: '#a15c00' },
  cancel: { bg: '#fdecea', border: '#f5c2c0', text: '#b3261e' },
};

export function ActionPill({
  kind,
  title,
  onPress,
  loading,
  disabled,
  compact,
  style,
}: {
  kind: ActionPillKind;
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const look = LOOK[kind];
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [
        styles.pill,
        compact && styles.compact,
        { backgroundColor: look.bg, borderColor: look.border },
        pressed && styles.pressed,
        off && styles.disabled,
        style,
      ]}
    >
      {kind === 'rebook' && (
        <GradientView colors={['#f20a83', '#ff3e57', '#ff7a45']} direction="horizontal" style={[StyleSheet.absoluteFill, styles.round]} />
      )}
      <View style={styles.row}>
        {loading ? (
          <ActivityIndicator size="small" color={look.text} />
        ) : (
          <Image source={ICONS[kind]} style={styles.icon} accessibilityIgnoresInvertColors />
        )}
        <Text style={[styles.text, compact && styles.textCompact, { color: look.text }]} numberOfLines={1}>
          {title}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    minHeight: 46,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  compact: { minHeight: 38, paddingHorizontal: 12 },
  round: { borderRadius: 999 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  icon: { width: 18, height: 18 },
  text: { fontFamily: font.bodyBold, fontSize: fontSize.sm },
  textCompact: { fontSize: fontSize.xs },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.55 },
});
