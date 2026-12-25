import { useMemo, useState } from 'react';
import { StyleSheet, Text, View, type AccessibilityActionEvent, type GestureResponderEvent } from 'react-native';
import { mixColor, niceMax, smoothLine } from '../../../lib/owner-dashboard';
import { font } from '../../../lib/theme';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../../lib/theme-mode';

export interface TrendPoint { key: string; label: string; value: number }

const LINE = 2;
const MAX_COLUMNS = 80;

/**
 * One line over time, drawn with plain views (the app has no SVG library, and adding one would need a new store
 * build). Touch or drag to read any point; a screen reader steps through the points one by one.
 */
export function TrendChart({ points, format, axisFormat, title, height = 132 }: { points: TrendPoint[]; format: (value: number) => string; axisFormat: (value: number) => string; title: string; height?: number }) {
  const { fastQue } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const last = points.length - 1;
  const selected = picked === null ? null : Math.min(picked, last);

  const plot = useMemo(() => {
    const max = niceMax(Math.max(0, ...points.map((p) => p.value)));
    // Refunds can push a day below zero.
    const lowest = Math.min(0, ...points.map((p) => p.value));
    const min = lowest < 0 ? -niceMax(-lowest) : 0;
    const x = (i: number) => (last <= 0 ? width / 2 : (i / last) * (width - LINE * 2) + LINE);
    const y = (v: number) => ((max - v) / (max - min)) * (height - LINE * 2) + LINE;
    const at = points.map((p, i) => ({ x: x(i), y: y(p.value) }));
    const zero = y(0);
    const steps = last > 40 ? 1 : Math.min(8, Math.ceil(60 / Math.max(1, last)));
    const path = smoothLine(at.map((p) => p.y), steps).map((p) => ({ x: x(p.at), y: p.y }));
    const columns: { left: number; width: number; top: number; height: number }[] = [];
    if (width > 0 && last > 0) {
      const count = Math.min(MAX_COLUMNS, Math.floor(width / 4));
      const step = width / count;
      for (let c = 0; c < count; c += 1) {
        const place = ((c + 0.5) / count) * last;
        const spot = (place / last) * (path.length - 1);
        const i = Math.min(path.length - 2, Math.floor(spot));
        const top = path[i].y + (path[i + 1].y - path[i].y) * (spot - i);
        // Whole-pixel edges: overlapping or gapped columns would show as stripes.
        const left = Math.round(c * step);
        columns.push({ left, width: Math.round((c + 1) * step) - left, top: Math.min(top, zero), height: Math.abs(zero - top) });
      }
    }
    return { max, min, at, path, zero, columns };
  }, [points, width, last, height]);

  function pick(event: GestureResponderEvent) {
    if (width <= 0 || last < 0) return;
    setPicked(Math.max(0, Math.min(last, Math.round((event.nativeEvent.locationX / width) * last))));
  }
  function step(event: AccessibilityActionEvent) {
    const from = selected ?? last;
    setPicked(Math.max(0, Math.min(last, from + (event.nativeEvent.actionName === 'increment' ? 1 : -1))));
  }

  const shown = points[selected ?? last];
  // As many dates as fit (five at most), always including the first and the last.
  const every = Math.max(1, Math.ceil(last / Math.max(1, Math.min(4, Math.floor(width / 52) - 1))));
  const ticks = points.map((p, i) => ({ ...p, i })).filter(({ i }) => i === last || (i % every === 0 && last - i >= every * 0.6));

  return (
    <View>
      <Text style={[styles.readout, selected === null && styles.readoutHint]} numberOfLines={1}>
        {selected === null || !shown ? ' ' : `${shown.label} · ${format(shown.value)}`}
      </Text>
      <View style={styles.row}>
        <View style={[styles.axis, { height }]}>
          <Text style={styles.axisText}>{axisFormat(plot.max)}</Text>
          {plot.min === 0 ? <Text style={styles.axisText}>{axisFormat(plot.max / 2)}</Text> : null}
          <Text style={styles.axisText}>{axisFormat(plot.min)}</Text>
        </View>
        <View style={styles.flex}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={title}
            accessibilityValue={{ text: shown ? `${shown.label}, ${format(shown.value)}` : '' }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={step}
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderGrant={pick}
            onResponderMove={pick}
            onResponderTerminationRequest={() => true}
            style={[styles.plot, { height }]}
            testID="trend-chart"
          >
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              {[0, 0.5, 1].map((t) => <View key={t} style={[styles.grid, { top: t * (height - 1) }]} />)}
              {plot.min < 0 ? <View style={[styles.zero, { top: plot.zero }]} /> : null}
              {plot.columns.map((c) => (
                <View key={c.left} style={[styles.area, c, { backgroundColor: mixColor(fastQue.gradientStart, fastQue.gradientEnd, c.left / width) }]} />
              ))}
              {width > 0 && plot.path.slice(0, -1).map((a, i) => {
                const b = plot.path[i + 1];
                const length = Math.hypot(b.x - a.x, b.y - a.y);
                return (
                  <View
                    key={i}
                    style={[styles.line, {
                      left: (a.x + b.x) / 2 - (length + LINE) / 2,
                      top: (a.y + b.y) / 2 - LINE / 2,
                      width: length + LINE,
                      backgroundColor: mixColor(fastQue.gradientStart, fastQue.gradientEnd, (i + 0.5) / (plot.path.length - 1)),
                      transform: [{ rotate: `${Math.atan2(b.y - a.y, b.x - a.x)}rad` }],
                    }]}
                  />
                );
              })}
              {selected !== null && plot.at[selected] ? <View style={[styles.cursor, { left: plot.at[selected].x }]} /> : null}
              {width > 0 && plot.at[selected ?? last] ? (
                <View style={[styles.dot, { left: plot.at[selected ?? last].x - 5, top: plot.at[selected ?? last].y - 5, backgroundColor: mixColor(fastQue.gradientStart, fastQue.gradientEnd, last > 0 ? (selected ?? last) / last : 1) }]} />
              ) : null}
            </View>
          </View>
          <View style={styles.ticks}>
            {width > 0 && ticks.map(({ key, label, i }) => (
              <Text key={key} style={[styles.tick, i === 0 && last > 0 ? styles.tickFirst : i === last && last > 0 ? styles.tickLast : { left: plot.at[i].x - 30 }]} numberOfLines={1}>{label}</Text>
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  readout: { fontFamily: font.bodySemiBold, fontSize: 12, lineHeight: 19, color: fastQue.text, textAlign: 'right' },
  readoutHint: { color: fastQue.textMuted },
  row: { flexDirection: 'row', gap: 6 },
  axis: { justifyContent: 'space-between', minWidth: 30 },
  axisText: { fontFamily: font.bodyRegular, fontSize: 10, lineHeight: 14, color: fastQue.textMuted, textAlign: 'right' },
  plot: { overflow: 'hidden' },
  grid: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: fastQue.border },
  zero: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: fastQue.textMuted, opacity: 0.6 },
  area: { position: 'absolute', opacity: 0.22 },
  line: { position: 'absolute', height: LINE, borderRadius: LINE / 2 },
  cursor: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: fastQue.textMuted },
  dot: { position: 'absolute', width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: fastQue.card },
  ticks: { height: 18, marginTop: 4 },
  tick: { position: 'absolute', width: 60, textAlign: 'center', fontFamily: font.bodyRegular, fontSize: 10, lineHeight: 16, color: fastQue.textMuted },
  tickFirst: { left: 0, textAlign: 'left' },
  tickLast: { right: 0, textAlign: 'right' },
});
