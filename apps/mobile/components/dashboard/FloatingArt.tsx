import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, type ImageSourcePropType, type ImageStyle, type StyleProp } from 'react-native';

export const DASHBOARD_ART = {
  calendar: require('../../assets/dashboard/calendar_clock.png') as ImageSourcePropType,
  live: require('../../assets/dashboard/live_board.png') as ImageSourcePropType,
  gift: require('../../assets/dashboard/gift_box.png') as ImageSourcePropType,
  robot: require('../../assets/dashboard/assistant_robot.png') as ImageSourcePropType,
  salon: require('../../assets/dashboard/salon_store.png') as ImageSourcePropType,
};

/** 3D art that gently bobs up and down (native driver); still when reduce-motion is on. */
export function FloatingArt({ source, size, delay = 0, style }: { source: ImageSourcePropType; size: number; delay?: number; style?: StyleProp<ImageStyle> }) {
  const t = useRef(new Animated.Value(0)).current;
  const [still, setStill] = useState(true);

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => { if (alive) setStill(reduced); })
      .catch(() => { if (alive) setStill(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (still) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(t, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(t, { toValue: 0, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [still, delay, t]);

  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [0, -6] });
  return (
    <Animated.Image
      source={source}
      resizeMode="contain"
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[{ width: size, height: size, transform: [{ translateY }] }, style]}
    />
  );
}
