import { Image, StyleSheet, Text, View, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';
import { DASHBOARD_ART } from './FloatingArt';

export type Icon3DTone = 'purple' | 'pink' | 'gold' | 'blue' | 'green';

const TONES: Record<Icon3DTone, { base: string; face: string; rim: string; glow: string }> = {
  purple: { base: '#3d1590', face: '#7a3cff', rim: '#b896ff', glow: '#8b3dff' },
  pink: { base: '#8a0f4f', face: '#ff2e93', rim: '#ff9ccb', glow: '#ff2e93' },
  gold: { base: '#8a5a07', face: '#f6c453', rim: '#ffe7a8', glow: '#f6c453' },
  blue: { base: '#0d3c8a', face: '#2f86ff', rim: '#9cc6ff', glow: '#2f86ff' },
  green: { base: '#0b6b3a', face: '#22c06b', rim: '#9cf0c3', glow: '#22c06b' },
};

/** Map of the 3D art we ship, by name, so callers can pick art without importing the requires. */
export const ICON_ART: Record<'calendar' | 'live' | 'gift' | 'robot', ImageSourcePropType> = DASHBOARD_ART;

/**
 * A raised, glossy "3D" icon: a darker base under a coloured face (offset 3px), a light rim on top,
 * a gloss strip and a coloured glow. Shows a 3D art image when one fits, otherwise a glyph/emoji.
 * Purely decorative — screen readers read the label next to it, not this.
 */
export function Icon3D({
  glyph,
  art,
  tone = 'purple',
  size = 40,
  style,
}: {
  glyph?: string;
  art?: ImageSourcePropType;
  tone?: Icon3DTone;
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const c = TONES[tone];
  const r = Math.round(size * 0.32);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.base,
        { width: size, height: size + 3, borderRadius: r, backgroundColor: c.base, shadowColor: c.glow },
        style,
      ]}
    >
      <View style={[styles.face, { borderRadius: r, backgroundColor: c.face, borderTopColor: c.rim }]}>
        <View style={[styles.gloss, { borderTopLeftRadius: r, borderTopRightRadius: r }]} />
        {art ? (
          <Image source={art} style={{ width: size * 0.86, height: size * 0.86 }} resizeMode="contain" />
        ) : (
          <Text style={{ fontSize: size * 0.5, lineHeight: size * 0.62 }}>{glyph}</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  base: { paddingBottom: 3, shadowOpacity: 0.5, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  face: { flex: 1, alignItems: 'center', justifyContent: 'center', borderTopWidth: 1, overflow: 'hidden' },
  gloss: { position: 'absolute', top: 0, left: 0, right: 0, height: '42%', backgroundColor: 'rgba(255,255,255,0.18)' },
});
