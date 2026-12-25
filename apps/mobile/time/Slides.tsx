import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Image, Platform, ScrollView, StyleSheet, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { wishText } from './choose';
import { useGo } from './go';
import { Icon } from './icons';
import { ON, SIDE, shade, useLook } from './look';
import { Row, T, Tap } from './parts';
import { useSay } from './say';
import { SLIDES, slideHref } from './slide-data';

const STAY_MS = 4000;
const COUNT = SLIDES.length;
/** The first slide stands again at the end, so that the last one moves on to it without running back. */
const TRACK = [...SLIDES, SLIDES[0]!];

/** May it move by itself? Not off screen, not for someone who asked for less motion or listens to the screen. */
function useMoving(): boolean {
  const focused = useIsFocused();
  const [still, setStill] = useState(false);
  const [open, setOpen] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    let gone = false;
    const look = () => void Promise.all([AccessibilityInfo.isReduceMotionEnabled(), Platform.OS === 'web' ? false : AccessibilityInfo.isScreenReaderEnabled()]) // a browser always says yes
      .then(([less, reader]) => { if (!gone) setStill(less || reader); }).catch(() => undefined);
    look();
    const all = [
      AccessibilityInfo.addEventListener('reduceMotionChanged', look),
      AccessibilityInfo.addEventListener('screenReaderChanged', look),
      AppState.addEventListener('change', (state) => setOpen(state === 'active')),
    ];
    return () => { gone = true; all.forEach((s) => s?.remove()); };
  }, []);
  return focused && open && !still;
}

/** Services one after another; a tap opens Explore with the nearby salons that offer it. */
export function Slides({ style }: { style?: StyleProp<ViewStyle> }) {
  const { say } = useSay();
  const go = useGo();
  const look = useLook();
  const { width } = useWindowDimensions();
  const rail = useRef<ScrollView>(null);
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const moving = useMoving() && !held;
  const high = Math.min(Math.round((width - 2 * SIDE) * 0.6), 340);

  const show = useCallback((i: number, animated = true) => rail.current?.scrollTo({ x: i * width, animated }), [width]);
  useEffect(() => {
    if (!moving) return undefined;
    const timer = setTimeout(() => show(at + 1), STAY_MS);
    return () => clearTimeout(timer);
  }, [at, moving, show]);
  // Turning the phone changes the width: stay on the same slide.
  const last = useRef(width);
  useEffect(() => { if (last.current !== width) { last.current = width; show(at, false); } }, [width, at, show]);

  const onScroll = ({ nativeEvent: { contentOffset: { x } } }: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (x >= COUNT * width - 1) { show(0, false); setAt(0); return; }
    const now = Math.round(x / width);
    if (now !== at && now < COUNT && Math.abs(x - now * width) < width * 0.1) setAt(now);
  };

  return (
    <View style={style}>
      <ScrollView
        ref={rail} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={16} onScroll={onScroll}
        onScrollBeginDrag={() => setHeld(true)} onScrollEndDrag={() => setHeld(false)} style={{ flexGrow: 0 }}
      >
        {TRACK.map((slide, i) => {
          const name = wishText({ popular: 'popular' in slide.wish ? slide.wish.popular : null, text: 'text' in slide.wish ? slide.wish.text : null }, say, true);
          const again = i === COUNT;
          return (
            <View key={i} style={{ width, paddingHorizontal: SIDE }} accessibilityElementsHidden={again} importantForAccessibility={again ? 'no-hide-descendants' : 'auto'}>
              <Tap role="link" onPress={() => go(slideHref(slide))} label={say(`${name}. See the salons near you`, `${name}। आस-पास के सैलून देखें`)} style={{ height: high, borderRadius: 26, overflow: 'hidden', backgroundColor: '#2b1c38' }}>
                <Image source={slide.photo} style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} resizeMode="cover" accessible={false} />
                <View style={[StyleSheet.absoluteFill, shade('linear-gradient(180deg, rgba(20,8,28,0) 35%, rgba(20,8,28,.82) 100%)')]} />
                <Row style={{ position: 'absolute', left: 18, right: 14, bottom: 14, gap: 12, alignItems: 'flex-end' }}>
                  <View style={{ flex: 1 }}>
                    <T size={30} weight={700} color={ON} height={1.1} numberOfLines={1}>{name}</T>
                    <T size={15} weight={600} color={ON} numberOfLines={1}>{say(slide.line[0], slide.line[1])}</T>
                  </View>
                  <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: ON }}><Icon name="arrow" color="#1a1023" /></View>
                </Row>
              </Tap>
            </View>
          );
        })}
      </ScrollView>
      <Row style={{ justifyContent: 'center', gap: 6, marginTop: 10 }}>
        {SLIDES.map((s, i) => <View key={s.id} style={{ width: i === at ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === at ? look.pink : look.line }} />)}
      </Row>
    </View>
  );
}
