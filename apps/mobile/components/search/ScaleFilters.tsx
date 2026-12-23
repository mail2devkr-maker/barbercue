import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  DISTANCE_CUSTOM_MAX_KM,
  DISTANCE_SCALE_KM,
  PRICE_SCALE,
  RATING_SCALE,
  distanceFromPosition,
  formatDistanceKm,
  parseCustomNumber,
  positionFromDistance,
  positionFromRating,
  ratingFromPosition,
} from '@barbercue/shared';
import { font, fontSize, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { CustomValueRow, ScaleSlider } from './ScaleSlider';
import { hiText } from '../../lib/hi-text';

const rupees = (n: number) => `₹${new Intl.NumberFormat('en-IN').format(n)}`;

function Header({ value, ends }: { value: string; ends: [string, string] }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <>
      <Text style={styles.value} accessibilityLiveRegion="polite">{value}</Text>
      <View style={styles.endsRow}>
        <Text style={styles.end}>{ends[0]}</Text>
        <Text style={styles.end}>{ends[1]}</Text>
      </View>
    </>
  );
}

/** Distance line: 100 m … 20 km, then "Any". Custom: any radius up to the API's 500 km. */
export function DistanceScale({
  radiusKm,
  disabled,
  hi,
  onSelect,
}: {
  radiusKm: number | null;
  disabled?: boolean;
  hi: boolean;
  onSelect: (km: number | null) => void;
}) {
  const [position, setPosition] = useState(positionFromDistance(radiusKm));
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setPosition(positionFromDistance(radiusKm)), [radiusKm]);

  const anyLabel = hi ? hiText('कोई भी दूरी') : 'Any distance';
  const describe = (p: number) => {
    const km = distanceFromPosition(p);
    return km === null ? anyLabel : `${hi ? hiText('अंदर') : 'Within'} ${formatDistanceKm(km)}`;
  };
  // A custom radius off the marks (e.g. 35 km) is shown as itself, not as the thumb's end mark.
  const offScale = radiusKm !== null && !DISTANCE_SCALE_KM.includes(radiusKm as (typeof DISTANCE_SCALE_KM)[number]);
  const label = offScale && position === positionFromDistance(radiusKm)
    ? `${hi ? hiText('अंदर') : 'Within'} ${formatDistanceKm(radiusKm)}`
    : describe(position);

  const commit = useCallback((v: number[]) => onSelect(distanceFromPosition(v[0])), [onSelect]);
  function applyCustom() {
    const parsed = parseCustomNumber(text, { min: 0, minExclusive: true, max: DISTANCE_CUSTOM_MAX_KM });
    if ('error' in parsed) return setError(parsed.error);
    setError(null);
    onSelect(parsed.value);
  }

  return (
    <View pointerEvents={disabled ? 'none' : 'auto'} style={disabled ? { opacity: 0.5 } : undefined}>
      <Header value={label} ends={['100 m', anyLabel]} />
      <ScaleSlider
        min={0}
        max={DISTANCE_SCALE_KM.length}
        values={[position]}
        onChange={(v) => setPosition(v[0])}
        onCommit={commit}
        accessibilityLabels={[hi ? hiText('दूरी') : 'Distance']}
        describe={describe}
        testID="distance-scale"
      />
      <CustomValueRow
        label={hi ? hiText('कस्टम दूरी (km, 500 तक)') : 'Custom distance (km, up to 500)'}
        fields={[{ placeholder: hi ? hiText('जैसे 35') : 'e.g. 35', value: text, onChange: setText, accessibilityLabel: hi ? hiText('कस्टम दूरी km में') : 'Custom distance in km', testID: 'distance-custom' }]}
        applyLabel={hi ? hiText('लगाएं') : 'Apply'}
        onApply={applyCustom}
        error={error}
      />
    </View>
  );
}

/** Price line: two thumbs over ₹0 … ₹2000+. Custom: any min/max, including above ₹2000. */
export function PriceScale({
  priceMin,
  priceMax,
  hi,
  onSelect,
}: {
  priceMin: number | null;
  priceMax: number | null;
  hi: boolean;
  onSelect: (min: number | null, max: number | null) => void;
}) {
  const clamp = (n: number) => Math.min(PRICE_SCALE.max, Math.max(PRICE_SCALE.min, n));
  const fromProps = (): number[] => [clamp(priceMin ?? PRICE_SCALE.min), clamp(priceMax ?? PRICE_SCALE.max)];
  const [range, setRange] = useState(fromProps);
  const [minText, setMinText] = useState('');
  const [maxText, setMaxText] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setRange(fromProps()), [priceMin, priceMax]);

  const describe = (v: number) => (v >= PRICE_SCALE.max ? `${rupees(PRICE_SCALE.max)}+` : rupees(v));
  const anyLabel = hi ? hiText('कोई भी कीमत') : 'Any price';
  // Custom values beyond the scale are shown exactly (the thumbs sit at the ends).
  const shownMin = priceMin !== null && priceMin > PRICE_SCALE.max ? priceMin : range[0];
  const shownMax = priceMax !== null && priceMax > PRICE_SCALE.max ? priceMax : range[1];
  const label =
    priceMin === null && priceMax === null && range[0] <= PRICE_SCALE.min && range[1] >= PRICE_SCALE.max
      ? anyLabel
      : `${rupees(shownMin)} – ${shownMax >= PRICE_SCALE.max && (priceMax === null || priceMax === PRICE_SCALE.max) ? `${rupees(PRICE_SCALE.max)}+` : rupees(shownMax)}`;

  const commit = useCallback(
    (v: number[]) => onSelect(v[0] <= PRICE_SCALE.min ? null : v[0], v[1] >= PRICE_SCALE.max ? null : v[1]),
    [onSelect],
  );
  function applyCustom() {
    const lo = parseCustomNumber(minText, { min: 0 });
    const hiV = parseCustomNumber(maxText, { min: 0 });
    if ('error' in lo) return setError(`${hi ? hiText('न्यूनतम') : 'Min'}: ${lo.error}`);
    if ('error' in hiV) return setError(`${hi ? hiText('अधिकतम') : 'Max'}: ${hiV.error}`);
    if (lo.value !== null && hiV.value !== null && lo.value > hiV.value) {
      return setError(hi ? hiText('न्यूनतम, अधिकतम से ज़्यादा नहीं हो सकता') : 'Min can’t be more than max');
    }
    setError(null);
    onSelect(lo.value, hiV.value);
  }

  return (
    <View>
      <Header value={label} ends={[rupees(PRICE_SCALE.min), `${rupees(PRICE_SCALE.max)}+`]} />
      <ScaleSlider
        min={PRICE_SCALE.min}
        max={PRICE_SCALE.max}
        step={PRICE_SCALE.step}
        values={range}
        onChange={setRange}
        onCommit={commit}
        accessibilityLabels={[hi ? hiText('न्यूनतम कीमत') : 'Minimum price', hi ? hiText('अधिकतम कीमत') : 'Maximum price']}
        describe={describe}
        testID="price-scale"
      />
      <CustomValueRow
        label={hi ? hiText('कस्टम कीमत (कोई भी रकम)') : 'Custom price (any amount)'}
        fields={[
          { placeholder: hi ? hiText('न्यूनतम ₹') : 'Min ₹', value: minText, onChange: setMinText, accessibilityLabel: hi ? hiText('न्यूनतम कीमत') : 'Custom minimum price', testID: 'price-custom-min' },
          { placeholder: hi ? hiText('अधिकतम ₹') : 'Max ₹', value: maxText, onChange: setMaxText, accessibilityLabel: hi ? hiText('अधिकतम कीमत') : 'Custom maximum price', testID: 'price-custom-max' },
        ]}
        applyLabel={hi ? hiText('लगाएं') : 'Apply'}
        onApply={applyCustom}
        error={error}
      />
    </View>
  );
}

/** Rating line: Any, 1★ … 5★ in half stars. Custom: an exact minimum such as 4.2. */
export function RatingScale({
  minRating,
  hi,
  onSelect,
}: {
  minRating: number | null;
  hi: boolean;
  onSelect: (rating: number | null) => void;
}) {
  const [position, setPosition] = useState(positionFromRating(minRating));
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setPosition(positionFromRating(minRating)), [minRating]);

  const anyLabel = hi ? hiText('कोई भी रेटिंग') : 'Any rating';
  const describe = (p: number) => {
    const r = ratingFromPosition(p);
    return r === null ? anyLabel : `${r}★ ${hi ? hiText('और ऊपर') : '& up'}`;
  };
  const exact = minRating !== null && !RATING_SCALE.includes(minRating as (typeof RATING_SCALE)[number]);
  const label = exact && position === positionFromRating(minRating) ? `${minRating}★ ${hi ? hiText('और ऊपर') : '& up'}` : describe(position);

  const commit = useCallback((v: number[]) => onSelect(ratingFromPosition(v[0])), [onSelect]);
  function applyCustom() {
    const parsed = parseCustomNumber(text, { min: 1, max: 5 });
    if ('error' in parsed) return setError(parsed.error);
    setError(null);
    onSelect(parsed.value);
  }

  return (
    <View>
      <Header value={label} ends={[anyLabel, '5★']} />
      <ScaleSlider
        min={0}
        max={RATING_SCALE.length}
        values={[position]}
        onChange={(v) => setPosition(v[0])}
        onCommit={commit}
        accessibilityLabels={[hi ? hiText('न्यूनतम रेटिंग') : 'Minimum rating']}
        describe={describe}
        testID="rating-scale"
      />
      <CustomValueRow
        label={hi ? hiText('कस्टम रेटिंग (1 से 5, जैसे 4.2)') : 'Custom rating (1 to 5, e.g. 4.2)'}
        fields={[{ placeholder: '4.2', value: text, onChange: setText, accessibilityLabel: hi ? hiText('कस्टम न्यूनतम रेटिंग') : 'Custom minimum rating', testID: 'rating-custom' }]}
        applyLabel={hi ? hiText('लगाएं') : 'Apply'}
        onApply={applyCustom}
        error={error}
      />
    </View>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) =>
  StyleSheet.create({
    value: { fontFamily: font.bodySemiBold, fontSize: fontSize.lg, color: fastQue.text, marginBottom: space[1] },
    endsRow: { flexDirection: 'row', justifyContent: 'space-between' },
    end: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, color: fastQue.textMuted },
  });
