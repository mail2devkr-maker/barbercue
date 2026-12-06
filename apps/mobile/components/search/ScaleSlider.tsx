import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, TextInput, View, Pressable, type LayoutChangeEvent } from 'react-native';
import { font, fontSize, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';

const THUMB = 28;

function snap(value: number, min: number, max: number, step: number): number {
  const stepped = Math.round((value - min) / step) * step + min;
  return Math.min(max, Math.max(min, Number(stepped.toFixed(6))));
}

/**
 * A "line" filter (owner request, 6 Dec): drag one thumb (or two, for a range) along a scale.
 * Pure JS (PanResponder), so it ships over the air without a native slider module. The value
 * updates live while dragging; `onCommit` fires once on release, so a search runs per gesture,
 * not per pixel. Screen readers get an adjustable control (swipe up/down = one step).
 */
export function ScaleSlider({
  min,
  max,
  step = 1,
  values,
  onChange,
  onCommit,
  accessibilityLabels,
  describe,
  testID,
}: {
  min: number;
  max: number;
  step?: number;
  /** One value = single thumb; two values = range [low, high]. */
  values: number[];
  onChange?: (values: number[]) => void;
  onCommit: (values: number[]) => void;
  accessibilityLabels: string[];
  /** Human text for a thumb value, read out by screen readers. */
  describe: (value: number) => string;
  testID?: string;
}) {
  const styles = useThemedStyles(makeStyles);
  const [width, setWidth] = useState(0);
  const [live, setLive] = useState(values);
  const liveRef = useRef(values);
  const active = useRef<number | null>(null);
  const startX = useRef(0);
  const widthRef = useRef(0);

  // Follow outside changes (Clear all, a custom value) while not dragging.
  useEffect(() => {
    if (active.current === null) {
      liveRef.current = values;
      setLive(values);
    }
  }, [values.join(',')]);

  const range = max - min || 1;
  // The gesture handlers are created once; they read the latest props through this ref.
  const props = useRef({ min, max, step, onCommit, onChange });
  props.current = { min, max, step, onCommit, onChange };
  const toX = (v: number) => {
    const p = props.current;
    return ((v - p.min) / (p.max - p.min || 1)) * widthRef.current;
  };
  const toValue = (x: number) => {
    const p = props.current;
    return snap((x / (widthRef.current || 1)) * (p.max - p.min) + p.min, p.min, p.max, p.step);
  };

  function update(next: number[]) {
    liveRef.current = next;
    setLive(next);
    props.current.onChange?.(next);
  }

  function moveThumb(index: number, value: number) {
    const { min, max, step } = props.current;
    const next = [...liveRef.current];
    if (next.length === 2) {
      // Thumbs never cross: keep at least one step between low and high.
      next[index] = index === 0 ? Math.min(value, next[1] - step) : Math.max(value, next[0] + step);
      next[index] = snap(next[index], min, max, step);
    } else {
      next[0] = value;
    }
    if (next.some((v, i) => v !== liveRef.current[i])) update(next);
  }

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        // Keep the gesture even if the filter sheet's ScrollView wants it.
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          const x = e.nativeEvent.locationX - THUMB / 2;
          const current = liveRef.current;
          // Grab the nearer thumb (for a range), then jump it to the touch point.
          const index =
            current.length === 2 && Math.abs(toX(current[1]) - x) < Math.abs(toX(current[0]) - x) ? 1 : 0;
          active.current = index;
          startX.current = x;
          moveThumb(index, toValue(x));
        },
        onPanResponderMove: (_e, g) => {
          if (active.current === null) return;
          moveThumb(active.current, toValue(startX.current + g.dx));
        },
        onPanResponderRelease: () => {
          active.current = null;
          props.current.onCommit(liveRef.current);
        },
        onPanResponderTerminate: () => {
          active.current = null;
          props.current.onCommit(liveRef.current);
        },
      }),
    [],
  );

  function onLayout(e: LayoutChangeEvent) {
    const w = Math.max(0, e.nativeEvent.layout.width - THUMB);
    widthRef.current = w;
    setWidth(w);
  }

  const x = (v: number) => (width ? ((v - min) / range) * width : 0);
  const fillStart = live.length === 2 ? x(live[0]) : 0;
  const fillEnd = x(live[live.length - 1]);

  return (
    <View style={styles.wrap} onLayout={onLayout} testID={testID} {...responder.panHandlers}>
      <View style={styles.track} pointerEvents="none" />
      <View pointerEvents="none" style={[styles.fill, { left: THUMB / 2 + fillStart, width: Math.max(0, fillEnd - fillStart) }]} />
      {live.map((v, i) => (
        <View
          key={i}
          style={[styles.thumb, { left: x(v) }]}
          pointerEvents="none"
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={accessibilityLabels[i]}
          accessibilityValue={{ text: describe(v) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(event) => {
            const delta = event.nativeEvent.actionName === 'increment' ? step : -step;
            moveThumb(i, snap(liveRef.current[i] + delta, min, max, step));
            onCommit(liveRef.current);
          }}
          testID={testID ? `${testID}-thumb-${i}` : undefined}
        >
          <View style={styles.thumbGloss} />
        </View>
      ))}
    </View>
  );
}

/** "Custom" box for values the scale doesn't reach (or exact values). Applies on the button. */
export function CustomValueRow({
  label,
  fields,
  applyLabel,
  onApply,
  error,
}: {
  label: string;
  fields: Array<{ placeholder: string; value: string; onChange: (text: string) => void; accessibilityLabel: string; testID?: string }>;
  applyLabel: string;
  onApply: () => void;
  error?: string | null;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.custom}>
      <Text style={styles.customLabel}>{label}</Text>
      <View style={styles.customRow}>
        {fields.map((f) => (
          <TextInput
            key={f.accessibilityLabel}
            style={styles.customInput}
            placeholder={f.placeholder}
            value={f.value}
            onChangeText={f.onChange}
            keyboardType="decimal-pad"
            returnKeyType="done"
            onSubmitEditing={onApply}
            accessibilityLabel={f.accessibilityLabel}
            testID={f.testID}
          />
        ))}
        <Pressable style={styles.customApply} onPress={onApply} accessibilityRole="button">
          <Text style={styles.customApplyText}>{applyLabel}</Text>
        </Pressable>
      </View>
      {error ? <Text style={styles.customError} accessibilityLiveRegion="polite">{error}</Text> : null}
    </View>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) =>
  StyleSheet.create({
    wrap: { height: THUMB + 16, justifyContent: 'center', marginVertical: space[2] },
    track: { position: 'absolute', left: THUMB / 2, right: THUMB / 2, height: 6, borderRadius: 3, backgroundColor: fastQue.border },
    fill: { position: 'absolute', height: 6, borderRadius: 3, backgroundColor: fastQue.pink },
    thumb: {
      position: 'absolute',
      width: THUMB,
      height: THUMB,
      borderRadius: THUMB / 2,
      backgroundColor: '#ffffff',
      borderWidth: 3,
      borderColor: fastQue.pink,
      shadowColor: '#000',
      shadowOpacity: 0.3,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 2 },
      elevation: 4,
      overflow: 'hidden',
    },
    thumbGloss: { position: 'absolute', top: 0, left: 0, right: 0, height: '45%', backgroundColor: 'rgba(255,255,255,0.6)' },
    custom: { marginTop: space[3], gap: space[2] },
    customLabel: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: fastQue.text },
    customRow: { flexDirection: 'row', gap: space[2], alignItems: 'center' },
    customInput: {
      flex: 1,
      minHeight: 44,
      paddingHorizontal: space[3],
      borderRadius: 12,
      borderWidth: 1,
      borderColor: fastQue.border,
      backgroundColor: fastQue.card,
      color: fastQue.text,
      fontFamily: font.bodyRegular,
      fontSize: fontSize.base,
    },
    customApply: { minHeight: 44, paddingHorizontal: space[4], borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: fastQue.pink },
    customApplyText: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: '#ffffff' },
    customError: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: '#ff6b6b' },
  });
