import type { ReactNode } from 'react';
import { Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';
import { readsHindi, type PeriodComparisonDto } from '@barbercue/shared';
import { hiDateLocale, hiText } from '../../../lib/hi-text';
import { useLanguage } from '../../../lib/language-context';
import { changeLabel, trendOf, type Say, type Split, type Tone } from '../../../lib/owner-dashboard';
import { font, fontSize, lineHeightFor, radius, space } from '../../../lib/theme';
import { ON_ACCENT, useThemedStyles, useThemeTokens, type ThemeTokens } from '../../../lib/theme-mode';
import { useRealInsets } from '../../TopBrandBar';
import { GradientView } from '../../ui/GradientView';

/** White line icons, coloured with tintColor. Plain images: no native library, so they ship over the air. */
const ICONS = {
  alert: require('../../../assets/owner/alert.png'),
  booking: require('../../../assets/owner/booking.png'),
  box: require('../../../assets/owner/box.png'),
  bulb: require('../../../assets/owner/bulb.png'),
  calendar: require('../../../assets/owner/calendar.png'),
  cancel: require('../../../assets/owner/cancel.png'),
  chair: require('../../../assets/owner/chair.png'),
  chart: require('../../../assets/owner/chart.png'),
  clock: require('../../../assets/owner/clock.png'),
  crown: require('../../../assets/owner/crown.png'),
  edit: require('../../../assets/owner/edit.png'),
  live: require('../../../assets/owner/live.png'),
  person: require('../../../assets/owner/people.png'),
  pin: require('../../../assets/owner/pin.png'),
  rupee: require('../../../assets/owner/rupee.png'),
  scissors: require('../../../assets/owner/scissors.png'),
  shop: require('../../../assets/owner/shop.png'),
  sparkle: require('../../../assets/owner/sparkle.png'),
  staff: require('../../../assets/owner/staff.png'),
  star: require('../../../assets/owner/star.png'),
  walkin: require('../../../assets/owner/walkin.png'),
} satisfies Record<string, ImageSourcePropType>;
export type OwnerIconName = keyof typeof ICONS;

export function OwnerIcon({ name, size = 20, color }: { name: OwnerIconName; size?: number; color?: string }) {
  const gold = useGold();
  return <Image source={ICONS[name]} accessible={false} fadeDuration={0} resizeMode="contain" tintColor={color ?? gold} style={{ width: size, height: size }} />;
}

/** The gold accent, dark enough to read on the light theme's white cards. */
export const goldFor = (tokens: Pick<ThemeTokens, 'resolved'>): string => (tokens.resolved === 'light' ? '#8a5f10' : '#f0bd55');
export const useGold = (): string => goldFor(useThemeTokens());

export const toneColor = ({ fastQue }: Pick<ThemeTokens, 'fastQue'>, tone: Tone): string => (tone === 'good' ? fastQue.success : tone === 'warning' ? fastQue.warning : fastQue.error);

/** English / Hindi / Hinglish wording plus the locale for the dates beside it. */
export function useSay(): { say: Say; locale: string } {
  const { language } = useLanguage();
  const hi = readsHindi(language);
  return { say: (en, hin) => (hi ? hiText(hin) : en), locale: hi ? hiDateLocale() : 'en-IN' };
}

export function DashCard({ children, style, onPress, label }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; label?: string }) {
  const styles = useThemedStyles(makeStyles);
  if (!onPress) return <View style={[styles.card, style]}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.card, style, pressed && styles.pressed]}>
      {children}
    </Pressable>
  );
}

export function CardTitle({ icon, title, right }: { icon?: OwnerIconName; title: string; right?: ReactNode }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.titleRow}>
      {icon ? <OwnerIcon name={icon} size={20} /> : null}
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {right}
    </View>
  );
}

/** One number with its name. Pressable tiles open the page behind the number. */
export function StatTile({ label, value, note, onPress, small = false, style }: { label: string; value: string; note?: string; onPress?: () => void; small?: boolean; style?: StyleProp<ViewStyle> }) {
  const styles = useThemedStyles(makeStyles);
  const body = (
    <>
      <Text style={[styles.tileValue, small && styles.tileValueSmall]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
      {note ? <Text style={styles.tileNote}>{note}</Text> : null}
    </>
  );
  if (!onPress) return <View accessible accessibilityLabel={`${label}: ${value}`} style={[styles.tile, style]}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={onPress} style={({ pressed }) => [styles.tile, style, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

/** A row that opens something: icon, one or two lines, arrow. */
export function LinkRow({ icon, title, note, value, onPress, last = false, iconColor }: { icon?: OwnerIconName; title: string; note?: string; value?: string; onPress: () => void; last?: boolean; iconColor?: string }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[title, value, note].filter(Boolean).join(', ')} onPress={onPress} style={({ pressed }) => [styles.linkRow, last && styles.linkRowLast, pressed && styles.pressed]}>
      {icon ? <OwnerIcon name={icon} size={20} color={iconColor} /> : null}
      <View style={styles.flex}>
        <Text style={styles.linkTitle}>{title}</Text>
        {note ? <Text style={styles.linkNote}>{note}</Text> : null}
      </View>
      {value ? <Text style={styles.linkValue}>{value}</Text> : null}
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

export function TextLink({ title, onPress }: { title: string; onPress: () => void }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.textLink, pressed && styles.pressed]}>
      <Text style={styles.textLinkText}>{`${title}  ›`}</Text>
    </Pressable>
  );
}

/** Free places in green (amber when few), taken ones in amber (red when nothing is free). */
export function SplitBar({ split, tone, label }: { split: Split; tone: Tone; label: string }) {
  const tokens = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const share = (n: number) => `${(Math.max(0, n) / Math.max(1, split.total)) * 100}%` as const;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={styles.track}>
      {split.available > 0 ? <View style={[styles.fill, { width: share(split.available), backgroundColor: toneColor(tokens, tone) }]} /> : null}
      {split.busy > 0 ? <View style={[styles.fill, { width: share(split.busy), backgroundColor: toneColor(tokens, tone === 'critical' ? 'critical' : 'warning'), opacity: tone === 'warning' ? 0.45 : 0.85 }]} /> : null}
    </View>
  );
}

/** Change against the period before. `goodWhen` decides the colour; the sign and arrow say it without colour. */
export function Change({ value, goodWhen = 'up' }: { value: PeriodComparisonDto; goodWhen?: 'up' | 'down' }) {
  const styles = useThemedStyles(makeStyles);
  const { fastQue } = useThemeTokens();
  const { say } = useSay();
  const trend = trendOf(value.changePercent);
  if (trend === 'none') return <Text style={styles.linkNote}>{say('Nothing earlier to compare', 'तुलना के लिए पहले का डेटा नहीं')}</Text>;
  const tint = trend === 'same' ? fastQue.textMuted : trend === goodWhen ? fastQue.success : fastQue.error;
  return <Text style={[styles.change, { color: tint }]}>{`${trend === 'up' ? '↑ ' : trend === 'down' ? '↓ ' : ''}${changeLabel(value.changePercent)}`}</Text>;
}

/** Two or more choices in one pill; the chosen one carries the brand gradient. */
export function Segments<T extends string>({ items, value, onChange }: { items: { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  const { fastQue } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  return (
    <View accessibilityRole="tablist" style={styles.segments}>
      {items.map((item) => {
        const on = item.id === value;
        const text = <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{item.label}</Text>;
        return (
          <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(item.id)} style={styles.segment}>
            {on ? <GradientView colors={[fastQue.gradientStart, fastQue.gradientMid, fastQue.gradientEnd]} stops={[0, 0.55, 1]} style={styles.segmentFill}>{text}</GradientView> : <View style={styles.segmentFill}>{text}</View>}
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chips<T extends string>({ items, value, onChange }: { items: { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.chips}>
      {items.map((item) => (
        <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: item.id === value }} onPress={() => onChange(item.id)} style={[styles.chip, item.id === value && styles.chipOn]}>
          <Text style={[styles.chipText, item.id === value && styles.chipTextOn]}>{item.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A full-screen page over the dashboard for details and short forms; the phone's Back closes it. */
export function DetailSheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const styles = useThemedStyles(makeStyles);
  const insets = useRealInsets();
  const { say } = useSay();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView style={styles.sheet} behavior="padding" enabled={Platform.OS !== 'web'}>
        <View style={[styles.sheetHead, { paddingTop: insets.top + space[2] }]}>
          <Text accessibilityRole="header" style={styles.sheetTitle} numberOfLines={2}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={say('Close', 'बंद करें')} onPress={onClose} hitSlop={8} style={styles.sheetClose}>
            <Text style={styles.sheetCloseText}>✕</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={[styles.sheetBody, { paddingBottom: insets.bottom + space[6] }]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (tokens: ThemeTokens) => {
  const { fastQue } = tokens;
  return StyleSheet.create({
    flex: { flex: 1, minWidth: 0 },
    pressed: { opacity: 0.75 },
    card: { backgroundColor: fastQue.card, borderWidth: 1, borderColor: fastQue.border, borderRadius: 18, padding: 14 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginBottom: 10 },
    title: { flex: 1, fontFamily: font.bodyBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.text },
    tile: { flex: 1, minWidth: 0, minHeight: 64, justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 8, borderRadius: radius.md, borderWidth: 1, borderColor: fastQue.border, backgroundColor: fastQue.backgroundRaised, alignItems: 'center' },
    tileValue: { fontFamily: font.bodyBold, fontSize: 22, lineHeight: 30, color: fastQue.text, textAlign: 'center' },
    tileValueSmall: { fontSize: 18, lineHeight: 26 },
    tileLabel: { fontFamily: font.bodyMedium, fontSize: 12, lineHeight: 18, color: fastQue.textSecondary, textAlign: 'center' },
    tileNote: { fontFamily: font.bodyRegular, fontSize: 11, lineHeight: 17, color: fastQue.textMuted, textAlign: 'center' },
    linkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: fastQue.border },
    linkRowLast: { borderBottomWidth: 0 },
    linkTitle: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
    linkNote: { fontFamily: font.bodyRegular, fontSize: 12, lineHeight: 18, color: fastQue.textMuted },
    linkValue: { fontFamily: font.bodyBold, fontSize: fontSize.sm, color: fastQue.text },
    chevron: { fontFamily: font.bodyMedium, fontSize: 22, lineHeight: 26, color: fastQue.textMuted },
    change: { fontFamily: font.bodyBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm) },
    textLink: { alignSelf: 'center', minHeight: 40, justifyContent: 'center', paddingHorizontal: space[3], marginTop: 4 },
    textLinkText: { fontFamily: font.bodyBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.pink, textAlign: 'center' },
    track: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2, backgroundColor: fastQue.border },
    fill: { height: '100%', borderRadius: 4, flexShrink: 1 },
    segments: { flexDirection: 'row', padding: 4, borderRadius: radius.pill, borderWidth: 1, borderColor: fastQue.border, backgroundColor: fastQue.card },
    segment: { flex: 1, borderRadius: radius.pill, overflow: 'hidden' },
    segmentFill: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
    segmentText: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary },
    segmentTextOn: { fontFamily: font.bodyBold, color: ON_ACCENT },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: { flexGrow: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderRadius: radius.pill, borderWidth: 1, borderColor: fastQue.border },
    chipOn: { borderColor: fastQue.pink, backgroundColor: tokens.resolved === 'light' ? 'rgba(209,8,111,0.08)' : 'rgba(242,10,131,0.16)' },
    chipText: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textSecondary },
    chipTextOn: { fontFamily: font.bodyBold, color: fastQue.text },
    sheet: { flex: 1, backgroundColor: fastQue.background },
    sheetHead: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[4], paddingBottom: space[2], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: fastQue.border, backgroundColor: fastQue.backgroundRaised },
    sheetTitle: { flex: 1, fontFamily: font.displaySemiBold, fontSize: fontSize.lg, lineHeight: lineHeightFor(fontSize.lg), color: fastQue.text },
    sheetClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: fastQue.border },
    sheetCloseText: { fontSize: 16, color: fastQue.text },
    sheetBody: { padding: space[4], gap: space[3] },
  });
};
