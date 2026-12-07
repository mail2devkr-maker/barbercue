import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Image, StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { fastQue, font } from '../../lib/theme';
import { GradientView } from '../ui/GradientView';

const HERO_VIDEO = require('../../assets/dashboard/hero_motion.mp4');
const HERO_POSTER = require('../../assets/dashboard/hero_poster.jpg');
/**
 * 512 x 2 px PNG laid over the whole banner: the same pink->coral->orange brand gradient, fully opaque
 * up to 42% of the width, then a smooth (smoothstep) fade to transparent by 70%. One stretched raster,
 * so there are no vertical bands like the old stepped solid Views had.
 */
const HERO_FADE_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAgAAAAACCAYAAAAuL2TYAAACoElEQVR42u3W+WvPcRwH8K+bXTabzWxmZmZmZmb3wWx23/veu+/7vg9jLKWklJSUkpKSkpKSkpQkJUmSJJKIiM3u7/fz8vzs02ef9/f9/f4Hvj88/oeHatJhgpY5ik5ZcxKdpCmWs2xc4cI7IdnIO05Troq/LLcxa5tExyy5y0YteSimPUYkm3nDEk8bvIasbRENLplheYsGLG1l9St8WH0SX8WsbFuvbX491raLuq35S+b8uxQ7WJ2KAFaHZKcNge3L5lm72qwFyVot7Za1KIIVC8HNkj22NNFCiA17G20LFTXQImufrF4RxqpT7OfV0mK4wrSshkwHbIiotnawWpBUicxgWhJZtQgLpsjKBXNk5TzMmaMqZ2EGpmHKHFUxCX/M0RW/4Rf8hB/m6PLv5pjyb/AVvsBn+GSOLfsIH+C9EFv2Dt7CGyGu7LUQV/oKXsILeC7Elz6Dp0J8yRN4DI/goZBQ8gDuwz0hwXgX7giJxttwC25SovEGJRquU5LhGlyFK3AZLlGS/iId0l+A83AOztJh/Rk4DRMwTsn6MUrWjcIQ9NMRXS90QTu0UoquCeqhFqooVVcBpZSqNYCOjmrVUAT5lKbNhSzIgDRK16ZAMiRRuiaBMjRxEAOREEGZmnAIg1AIoSxNMARBIARQttof/MCXctQ+4A1e4Em5ag9wBzdwpTy1CzhTXrETOFJ+sQNsgPWwjgqK18IaWA2rqHDJyiVFRSsYKirmqDkaUaFCy9Ex9LICiYFj5JSw8lVUyiljlHMqRHmKSk4Vp1qWK6lh1HLqWDkqquc0cBo5TdmKZk4Lp1WWJWnjtHM6GJ2Zlro43ZweUYail9PH6JelSwY4g5whVpqKhjkjEpU9APYA2ANgD4A9APYA2APw/wXgH++Tmlv+Ynx5AAAAAElFTkSuQmCC';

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
 * Dashboard banner: Assistant-button pink->coral->orange panel, the salon motion clip on the right, the greeting on the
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
      {/* Owner (7 Dec): same brand gradient as the Assistant button. */}
      <GradientView
        colors={[fastQue.gradientStart, fastQue.gradientMid, fastQue.gradientEnd]}
        stops={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.media} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Image source={HERO_POSTER} style={StyleSheet.absoluteFill} resizeMode="cover" />
        {video && <HeroVideo onError={dropVideo} />}
      </View>
      {/* Owner (7 Dec): solid colour up to ~42%, then the photo fades in smoothly. */}
      <Image source={{ uri: HERO_FADE_URI }} resizeMode="stretch" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      <View style={styles.text}>
        <Text style={styles.eyebrow}>{eyebrow}</Text>
        <View style={styles.eyebrowLine} />
        <Text style={styles.greetFirst} accessibilityRole="header">
          {rest ? first : `${first}!`}
        </Text>
        {rest ? <Text style={styles.greetRest}>{`${rest}!`}</Text> : null}
        <Text style={styles.subtitle}>{subtitle}</Text>
      </View>
      {/* Owner video (3 Dec): the thin gold diagonal line across the bottom was removed. */}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    minHeight: 210,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: fastQue.gradientMid,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    marginBottom: 16,
    justifyContent: 'center',
  },
  media: { position: 'absolute', top: 0, bottom: 0, right: 0, width: '60%', overflow: 'hidden' },
  text: { width: '62%', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 26 },
  eyebrow: { fontFamily: font.bodySemiBold, fontSize: 12, letterSpacing: 3.5, color: '#ffffff' },
  eyebrowLine: { width: 70, height: 3, borderRadius: 2, backgroundColor: '#f6c453', marginTop: 6, marginBottom: 10 },
  greetFirst: { fontFamily: font.displaySemiBold, fontSize: 36, lineHeight: 40, color: '#ffffff' },
  greetRest: { fontFamily: font.displaySemiBold, fontSize: 34, lineHeight: 40, color: '#ffe9a3', fontStyle: 'italic', textShadowColor: 'rgba(90,0,35,0.45)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 6 },
  subtitle: { fontFamily: font.bodyRegular, fontSize: 15, color: 'rgba(255,255,255,0.92)', marginTop: 10, fontStyle: 'italic' },
});
