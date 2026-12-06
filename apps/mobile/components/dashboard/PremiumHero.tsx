import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Image, StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { font } from '../../lib/theme';

const HERO_VIDEO = require('../../assets/dashboard/hero_motion.mp4');
const HERO_POSTER = require('../../assets/dashboard/hero_poster.jpg');

/** "Good evening" -> ["Good", "evening"]; a one-word greeting stays on the first line. */
export function splitGreeting(greeting: string): [string, string] {
  const space = greeting.indexOf(' ');
  return space === -1 ? [greeting, ''] : [greeting.slice(0, space), greeting.slice(space + 1)];
}

/** Muted looping clip; it is only mounted when reduce-motion is off, and it unmounts on any error. */
function HeroVideo({ onError }: { onError: () => void }) {
  const player = useVideoPlayer(HERO_VIDEO, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  useEffect(() => {
    const sub = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') onError();
    });
    return () => sub.remove();
  }, [player, onError]);
  return <VideoView testID="hero-motion-video" style={StyleSheet.absoluteFill} player={player} nativeControls={false} contentFit="cover" />;
}

/**
 * Dashboard banner: black/purple panel, the salon motion clip on the right, the greeting on the
 * left. The poster image is always painted underneath, so the banner is never empty while the
 * video loads, under reduce-motion, or if the video can't play.
 */
export function PremiumHero({ eyebrow, greeting, subtitle }: { eyebrow: string; greeting: string; subtitle: string }) {
  const [video, setVideo] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => { if (alive) setVideo(!reduced); })
      .catch(() => { if (alive) setVideo(true); });
    return () => { alive = false; };
  }, []);
  const [first, rest] = splitGreeting(greeting);
  const dropVideo = useCallback(() => setVideo(false), []);

  return (
    <View style={styles.hero}>
      <View style={styles.glowPurple} />
      <View style={styles.glowPink} />
      <View style={styles.media} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Image source={HERO_POSTER} style={StyleSheet.absoluteFill} resizeMode="cover" />
        {video && <HeroVideo onError={dropVideo} />}
        {/* Stepped dark fade so the text side blends into the panel (no gradient native module). */}
        {FADE_STEPS.map((opacity, i) => (
          <View key={i} style={[styles.fadeStep, { left: `${i * 8}%`, opacity }]} />
        ))}
      </View>
      <View style={styles.text}>
        <Text style={styles.eyebrow}>{eyebrow}</Text>
        <View style={styles.eyebrowLine} />
        <Text style={styles.greetFirst} accessibilityRole="header">
          {rest ? first : `${first}!`}
        </Text>
        {rest ? <Text style={styles.greetRest}>{`${rest}!`}</Text> : null}
        <Text style={styles.subtitle}>{subtitle}</Text>
      </View>
      <View style={styles.streak} />
    </View>
  );
}

const FADE_STEPS = [0.95, 0.75, 0.5, 0.28, 0.1];

const styles = StyleSheet.create({
  hero: {
    minHeight: 210,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#0b0613',
    borderWidth: 1,
    borderColor: 'rgba(168,85,247,0.45)',
    marginBottom: 16,
    justifyContent: 'center',
  },
  glowPurple: { position: 'absolute', top: -80, left: -60, width: 240, height: 240, borderRadius: 120, backgroundColor: 'rgba(139,61,255,0.35)' },
  glowPink: { position: 'absolute', bottom: -90, right: -40, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(255,46,147,0.18)' },
  media: { position: 'absolute', top: 0, bottom: 0, right: 0, width: '60%', overflow: 'hidden' },
  fadeStep: { position: 'absolute', top: 0, bottom: 0, width: '9%', backgroundColor: '#0b0613' },
  text: { width: '62%', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 26 },
  eyebrow: { fontFamily: font.bodySemiBold, fontSize: 12, letterSpacing: 3.5, color: '#ffffff' },
  eyebrowLine: { width: 70, height: 3, borderRadius: 2, backgroundColor: '#f6c453', marginTop: 6, marginBottom: 10 },
  greetFirst: { fontFamily: font.displaySemiBold, fontSize: 36, lineHeight: 40, color: '#ffffff' },
  greetRest: { fontFamily: font.displaySemiBold, fontSize: 34, lineHeight: 40, color: '#f6c453', fontStyle: 'italic', textShadowColor: 'rgba(246,196,83,0.45)', textShadowRadius: 10 },
  subtitle: { fontFamily: font.bodyRegular, fontSize: 15, color: 'rgba(255,255,255,0.92)', marginTop: 10, fontStyle: 'italic' },
  streak: { position: 'absolute', left: -20, right: -20, bottom: 14, height: 2, backgroundColor: '#f6c453', opacity: 0.7, transform: [{ rotate: '-4deg' }] },
});
