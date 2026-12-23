import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type KeyboardTypeOptions, type StyleProp, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FilterSheet } from '../../ui/FilterSheet';
import { useLanguage } from '../../../lib/language-context';
import { font, fontSize, radius, space } from '../../../lib/theme';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../../lib/theme-mode';
import { hiText } from '../../../lib/hi-text';
import { readsHindi } from '@barbercue/shared';

/**
 * Small form and card pieces shared by the owner's FastQue Connect, Photos & Videos and Hire Staff
 * screens. Plain React Native only, so everything here ships over the air.
 */

/** Asks before a step that cannot be undone. (Alert has no web version; the browser is only used for local checks.) */
export function confirmAction(message: string, onYes: () => void, yes = 'Yes', no = 'No'): void {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onYes();
    return;
  }
  Alert.alert(message, undefined, [{ text: no, style: 'cancel' }, { text: yes, onPress: onYes }]);
}

/** The few words these pieces add themselves, in the owner's language. */
function useWords() {
  const hi = readsHindi(useLanguage().language);
  return (en: string, hindi: string) => (hi ? hiText(hindi) : en);
}

type Tone = 'ok' | 'hot' | 'plain';

export function Btn({ label, onPress, kind = 'ghost', disabled, style, a11y }: {
  label: string; onPress: () => void; kind?: 'primary' | 'ghost' | 'danger'; disabled?: boolean; style?: StyleProp<ViewStyle>; a11y?: string;
}) {
  const s = useThemedStyles(makeStyles);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      accessibilityState={{ disabled: !!disabled }}
      style={[s.btn, kind === 'primary' && s.btnPrimary, kind === 'danger' && s.btnDanger, disabled && s.off, style]}
    >
      <Text style={[s.btnText, kind === 'primary' && s.btnPrimaryText, kind === 'danger' && s.btnDangerText]}>{label}</Text>
    </Pressable>
  );
}
export const Row = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[base.row, style]}>{children}</View>;
export const Split = ({ children }: { children: ReactNode }) => <View style={base.split}>{children}</View>;
export function Box({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const s = useThemedStyles(makeStyles);
  return <View style={[s.box, style]}>{children}</View>;
}
export function Chip({ text, tone = 'plain' }: { text: string; tone?: Tone }) {
  const s = useThemedStyles(makeStyles);
  return <View style={[s.chip, tone === 'ok' && s.chipOk, tone === 'hot' && s.chipHot]}><Text style={[s.chipText, tone === 'ok' && s.chipOkText, tone === 'hot' && s.chipHotText]}>{text}</Text></View>;
}
export function Txt({ children, kind = 'body', lines }: { children: ReactNode; kind?: 'body' | 'muted' | 'strong' | 'h1' | 'h2' | 'big'; lines?: number }) {
  const s = useThemedStyles(makeStyles);
  return <Text style={s[kind]} numberOfLines={lines} accessibilityRole={kind === 'h1' || kind === 'h2' ? 'header' : undefined}>{children}</Text>;
}
export function Note({ text, tone = 'info' }: { text: string; tone?: 'info' | 'bad' | 'good' }) {
  const s = useThemedStyles(makeStyles);
  return <View style={[s.note, tone === 'bad' && s.noteBad, tone === 'good' && s.noteGood]} accessibilityRole={tone === 'bad' ? 'alert' : undefined} accessibilityLiveRegion="polite"><Text style={[s.body, tone === 'bad' && s.noteBadText]}>{text}</Text></View>;
}
export function Loading() {
  const { color } = useThemeTokens();
  return <View style={base.loading}><ActivityIndicator color={color.accent} /></View>;
}
/** Label on the left, value on the right. */
export function Facts({ rows }: { rows: [string, string | null | undefined][] }) {
  const s = useThemedStyles(makeStyles);
  return <View style={base.facts}>{rows.filter((r) => r[1]).map(([k, v]) => <View key={k} style={base.split}><Text style={s.muted}>{k}</Text><Text style={[s.strong, base.factValue]}>{v}</Text></View>)}</View>;
}
export function Tiles({ items }: { items: [string, string | number][] }) {
  const s = useThemedStyles(makeStyles);
  return <View style={base.tiles}>{items.map(([label, value]) => <View key={label} style={s.tile}><Text style={s.big}>{value}</Text><Text style={s.muted}>{label}</Text></View>)}</View>;
}

/** Sideways scrolling choices (page tabs, folders, categories). */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (id: T) => void; label: string }) {
  const s = useThemedStyles(makeStyles);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={base.noGrow} contentContainerStyle={base.tabs} accessibilityRole="tablist" accessibilityLabel={label} keyboardShouldPersistTaps="handled">
      {tabs.map((t) => (
        <Pressable key={t.id} onPress={() => onChange(t.id)} accessibilityRole="tab" accessibilityState={{ selected: t.id === value }} style={[s.tab, t.id === value && s.tabOn]}>
          <Text style={[s.tabText, t.id === value && s.tabOnText]}>{t.label}{t.count ? `  ${t.count}` : ''}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** A button that shows or hides more content under it. */
export function Expand({ label, children, primary, startOpen = false }: { label: string; children: ReactNode; primary?: boolean; startOpen?: boolean }) {
  const s = useThemedStyles(makeStyles);
  const [open, setOpen] = useState(startOpen);
  return (
    <View style={base.gap}>
      <Pressable onPress={() => setOpen((x) => !x)} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} style={[s.btn, primary && s.btnPrimary]}>
        <Text style={[s.btnText, primary && s.btnPrimaryText]}>{label}  {open ? '▴' : '▾'}</Text>
      </Pressable>
      {open && <View style={base.gap}>{children}</View>}
    </View>
  );
}

type Notice = { text: string; tone?: 'info' | 'bad' | 'good' } | null;
const NoticeContext = createContext<((n: Notice) => void) | null>(null);
/** Keeps the answer to an action in view: long pages would otherwise show it far above the button that was tapped. */
export function NoteHost({ children }: { children: ReactNode }) {
  const { color } = useThemeTokens();
  const [n, setN] = useState<Notice>(null);
  return (
    <NoticeContext.Provider value={setN}>
      {n && <View style={[base.notice, { backgroundColor: color.surface }]} accessibilityLiveRegion="polite"><Note text={n.text} tone={n.tone} /></View>}
      {children}
    </NoticeContext.Provider>
  );
}
/** The result of an action. Shown at the top of the surrounding NoteHost, or in place when there is none. */
export function TopNote({ text, tone }: { text: string | null | undefined; tone?: 'info' | 'bad' | 'good' }) {
  const host = useContext(NoticeContext);
  useEffect(() => {
    if (!host || !text) return undefined;
    host({ text, tone });
    return () => host(null);
  }, [host, text, tone]);
  return !host && text ? <Note text={text} tone={tone} /> : null;
}

/** A full page over the current one, for longer forms than the small choice sheet can hold. */
export function PageSheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const s = useThemedStyles(makeStyles);
  const w = useWords();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={[s.sheetPage, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={s.sheetHead}><View style={base.grow}><Text style={s.h2} accessibilityRole="header" numberOfLines={1}>{title}</Text></View><Btn label={w('Close', 'बंद करें')} onPress={onClose} /></View>
        <NoteHost><ScrollView contentContainerStyle={base.page} keyboardShouldPersistTaps="handled">{children}</ScrollView></NoteHost>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const s = useThemedStyles(makeStyles);
  return <View style={base.field}><Text style={s.label}>{label}</Text>{children}{!!hint && <Text style={s.muted}>{hint}</Text>}</View>;
}
export function Input({ label, value, onChange, multiline, keyboard, placeholder, max, hint, onBlur }: {
  label: string; value: string; onChange: (v: string) => void; multiline?: boolean; keyboard?: KeyboardTypeOptions; placeholder?: string; max?: number; hint?: string; onBlur?: () => void;
}) {
  const s = useThemedStyles(makeStyles);
  const { color } = useThemeTokens();
  return (
    <Field label={label} hint={hint}>
      <TextInput accessibilityLabel={label} style={[s.input, multiline && s.multiline]} value={value} onChangeText={onChange} onBlur={onBlur} multiline={multiline} keyboardType={keyboard} placeholder={placeholder} placeholderTextColor={color.muted} maxLength={max} />
    </Field>
  );
}
export function Check({ label, checked, onChange, radio }: { label: string; checked: boolean; onChange: (v: boolean) => void; radio?: boolean }) {
  const s = useThemedStyles(makeStyles);
  return (
    <Pressable onPress={() => onChange(radio ? true : !checked)} accessibilityRole={radio ? 'radio' : 'checkbox'} accessibilityLabel={label} accessibilityState={{ checked }} style={base.check}>
      <View style={[s.tick, radio && s.round, checked && s.tickOn]}>{checked && <Text style={s.tickMark}>{radio ? '●' : '✓'}</Text>}</View>
      <Text style={[s.body, base.grow]}>{label}</Text>
    </Pressable>
  );
}
export interface Option { id: string; label: string }
export function Select({ label, value, options, onChange, placeholder }: { label: string; value: string; options: Option[]; onChange: (id: string) => void; placeholder?: string }) {
  const s = useThemedStyles(makeStyles);
  const [open, setOpen] = useState(false);
  const w = useWords();
  const now = options.find((o) => o.id === value)?.label ?? placeholder ?? w('Choose…', 'चुनें…');
  return (
    <Field label={label}>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`${label}: ${now}`} style={[s.input, base.split]}>
        <Text style={[s.body, base.grow]} numberOfLines={1}>{now}</Text><Text style={s.muted}>▾</Text>
      </Pressable>
      <FilterSheet visible={open} title={label} onClose={() => setOpen(false)} closeLabel={w('Close', 'बंद करें')}>
        <ScrollView contentContainerStyle={base.sheet} keyboardShouldPersistTaps="handled">
          {options.map((o) => (
            <Pressable key={o.id} onPress={() => { onChange(o.id); setOpen(false); }} accessibilityRole="button" accessibilityLabel={o.label} accessibilityState={{ selected: o.id === value }} style={s.option}>
              <Text style={[s.optionText, o.id === value && s.optionOn]}>{o.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </FilterSheet>
    </Field>
  );
}

// ---------- Dates (India time), without a native picker ----------
const DAY = 86_400_000;
export const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
export const istPlus = (days: number) => new Date(Date.now() + 330 * 60_000 + days * DAY).toISOString().slice(0, 10);
/** "YYYY-MM-DDTHH:MM" typed as India time, as the instant the server stores. */
export const istToIso = (local: string) => new Date(`${local}:00+05:30`).toISOString();
export const isoToIst = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 16);
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_HI = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
export const dayText = (ymd: string, hi = false) => `${Number(ymd.slice(8, 10))} ${hi ? hiText(MONTHS_HI[Number(ymd.slice(5, 7)) - 1]) : MONTHS[Number(ymd.slice(5, 7)) - 1]?.slice(0, 3)} ${ymd.slice(0, 4)}`;
export function timeText(hhmm: string): string {
  const h = Number(hhmm.slice(0, 2));
  return `${h % 12 || 12}:${hhmm.slice(3, 5)} ${h >= 12 ? 'PM' : 'AM'}`;
}
/** Days of a month laid out in weeks, Monday first; empty string for a blank cell. */
export function monthCells(ym: string): string[] {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [...Array<string>(lead).fill(''), ...Array.from({ length: days }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)];
}
export function shiftMonth(ym: string, by: number): string {
  return new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + by, 1)).toISOString().slice(0, 7);
}
const TIMES = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);

export function DateField({ label, value, onChange, min, max, optional }: { label: string; value: string; onChange: (ymd: string) => void; min?: string; max?: string; optional?: boolean }) {
  const s = useThemedStyles(makeStyles);
  const [open, setOpen] = useState(false);
  const w = useWords();
  const hi = w('en', 'hi') === 'hi';
  const start = (value || (min && min > istToday() ? min : istToday())).slice(0, 7);
  const [ym, setYm] = useState(start);
  const shown = value ? dayText(value, hi) : optional ? w('Not set', 'तय नहीं') : w('Choose a date', 'तारीख चुनें');
  return (
    <Field label={label}>
      <Pressable onPress={() => { setYm(start); setOpen(true); }} accessibilityRole="button" accessibilityLabel={`${label}: ${shown}`} style={[s.input, base.split]}>
        <Text style={s.body}>{shown}</Text><Text style={s.muted}>📅</Text>
      </Pressable>
      <FilterSheet visible={open} title={label} onClose={() => setOpen(false)} closeLabel={w('Close', 'बंद करें')}>
        <View style={base.sheet}>
          <View style={base.split}>
            <Pressable onPress={() => setYm(shiftMonth(ym, -1))} hitSlop={12} accessibilityRole="button" accessibilityLabel={w('Previous month', 'पिछला महीना')} style={base.arrow}><Text style={s.optionText}>‹</Text></Pressable>
            <Text style={s.optionText}>{(hi ? hiText(MONTHS_HI) : MONTHS)[Number(ym.slice(5, 7)) - 1]} {ym.slice(0, 4)}</Text>
            <Pressable onPress={() => setYm(shiftMonth(ym, 1))} hitSlop={12} accessibilityRole="button" accessibilityLabel={w('Next month', 'अगला महीना')} style={base.arrow}><Text style={s.optionText}>›</Text></Pressable>
          </View>
          <View style={base.month}>
            {(hi ? hiText(['सो', 'मं', 'बु', 'गु', 'शु', 'श', 'र']) : ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']).map((d) => <View key={d} style={base.cell}><Text style={s.sheetMuted}>{d}</Text></View>)}
            {monthCells(ym).map((d, i) => {
              const off = !d || (min !== undefined && d < min) || (max !== undefined && max !== '' && d > max);
              return (
                <Pressable key={d || `b${i}`} disabled={off} onPress={() => { onChange(d); setOpen(false); }} accessibilityRole={d ? 'button' : undefined} accessibilityLabel={d ? dayText(d, hi) : undefined} style={[base.cell, d !== '' && d === value && s.cellOn]}>
                  <Text style={[s.optionText, off && s.off, d !== '' && d === value && s.cellOnText]}>{d ? Number(d.slice(8)) : ''}</Text>
                </Pressable>
              );
            })}
          </View>
          {optional && !!value && <Pressable onPress={() => { onChange(''); setOpen(false); }} accessibilityRole="button" style={s.option}><Text style={s.optionText}>{w('Clear the date', 'तारीख हटाएँ')}</Text></Pressable>}
        </View>
      </FilterSheet>
    </Field>
  );
}
export function TimeField({ label, value, onChange, optional }: { label: string; value: string; onChange: (hhmm: string) => void; optional?: boolean }) {
  const w = useWords();
  const list = value && !TIMES.includes(value) ? [value, ...TIMES] : TIMES;
  return <Select label={label} value={value} onChange={onChange} placeholder={optional ? w('Not set', 'तय नहीं') : w('Choose a time', 'समय चुनें')} options={[...(optional ? [{ id: '', label: w('Not set', 'तय नहीं') }] : []), ...list.map((t) => ({ id: t, label: timeText(t) }))]} />;
}
/** value: "YYYY-MM-DDTHH:MM" in India time, or "". Choosing only the day starts at 11 AM. */
export function DateTimeField({ label, value, onChange, min, optional }: { label: string; value: string; onChange: (v: string) => void; min?: string; optional?: boolean }) {
  const w = useWords();
  // Picking the time first: never a day before the earliest one allowed.
  const day = !min ? istToday() : min > istToday() ? min : istPlus(1);
  return (
    <View style={base.pair}>
      <View style={base.grow}><DateField label={label} value={value.slice(0, 10)} min={min} optional={optional} onChange={(d) => onChange(d ? `${d}T${value.slice(11, 16) || '11:00'}` : '')} /></View>
      <View style={base.grow}><TimeField label={w('Time', 'समय')} value={value.slice(11, 16)} onChange={(t) => onChange(`${value.slice(0, 10) || day}T${t}`)} /></View>
    </View>
  );
}

/** A button that asks for a reason before acting. */
export function AskReason({ label, reasonLabel, backLabel = 'Back', onSubmit, disabled, min = 5, start = '', max = 300, plain }: { plain?: boolean; label: string; reasonLabel: string; backLabel?: string; onSubmit: (reason: string) => void; disabled?: boolean; min?: number; start?: string; max?: number }) {
  const [open, setOpen] = useState(false);
  const [r, setR] = useState(start);
  const kind = plain ? 'ghost' : 'danger';
  if (!open) return <Btn label={label} kind={kind} disabled={disabled} onPress={() => setOpen(true)} />;
  return (
    <View style={base.gap}>
      <Input label={reasonLabel} value={r} onChange={setR} max={max} />
      <Row><Btn label={label} kind={kind} disabled={disabled || r.trim().length < min} onPress={() => { setOpen(false); onSubmit(r.trim()); }} /><Btn label={backLabel} onPress={() => setOpen(false)} /></Row>
    </View>
  );
}

export const base = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], alignItems: 'center' },
  split: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  gap: { gap: space[3] },
  page: { padding: space[4], paddingTop: space[4], paddingBottom: 96, gap: space[4] },
  notice: { paddingHorizontal: space[4], paddingVertical: space[2] },
  loading: { paddingVertical: space[6], alignItems: 'center' },
  facts: { gap: space[1] },
  factValue: { flexShrink: 1, textAlign: 'right' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  noGrow: { flexGrow: 0 },
  tabs: { gap: space[2], paddingVertical: space[1] },
  field: { gap: space[1] },
  check: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 40 },
  grow: { flex: 1, minWidth: 0 },
  pair: { flexDirection: 'row', gap: space[2] },
  sheet: { padding: space[4], gap: space[2] },
  month: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.28%', minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  arrow: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});

export const makeStyles = ({ color, fastQue, surface }: ThemeTokens) => StyleSheet.create({
  sheetPage: { flex: 1, backgroundColor: color.surface },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[4], paddingVertical: space[2], borderBottomWidth: 1, borderBottomColor: color.border },
  btn: { minHeight: 42, borderRadius: radius.sm, borderWidth: 1, borderColor: color.border, backgroundColor: surface.card, paddingHorizontal: space[4], paddingVertical: space[2], alignItems: 'center', justifyContent: 'center' },
  btnPrimary: { backgroundColor: color.accent, borderColor: color.accent },
  btnDanger: { borderColor: color.accent },
  btnText: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.ink, textAlign: 'center' },
  btnPrimaryText: { color: color.accentContrast },
  btnDangerText: { color: color.accent },
  off: { opacity: 0.45 },
  box: { backgroundColor: surface.card, borderRadius: radius.md, borderWidth: 1, borderColor: color.border, padding: space[4], gap: space[3] },
  chip: { maxWidth: '100%', flexShrink: 1, borderRadius: radius.pill, borderWidth: 1, borderColor: color.border, backgroundColor: color.surfaceTint, paddingHorizontal: space[3], paddingVertical: 3 },
  chipOk: { backgroundColor: color.successSoft, borderColor: color.success },
  chipHot: { backgroundColor: color.accentSoft, borderColor: color.accent },
  chipText: { fontFamily: font.bodyMedium, fontSize: 12, lineHeight: 18, color: color.ink },
  chipOkText: { color: color.success },
  chipHotText: { color: color.accent },
  body: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: 21, color: color.ink },
  muted: { fontFamily: font.bodyRegular, fontSize: fontSize.xs, lineHeight: 19, color: color.muted },
  strong: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: 21, color: color.ink },
  h1: { fontFamily: font.displaySemiBold, fontSize: 24, lineHeight: 32, color: color.ink },
  h2: { fontFamily: font.bodyBold, fontSize: fontSize.base, lineHeight: 24, color: color.ink },
  big: { fontFamily: font.bodyBold, fontSize: fontSize.lg, lineHeight: 28, color: color.ink },
  note: { borderRadius: radius.sm, backgroundColor: color.surfaceTint, borderWidth: 1, borderColor: color.border, padding: space[3] },
  noteBad: { backgroundColor: color.accentSoft, borderColor: color.accent },
  noteBadText: { color: surface.errorText },
  noteGood: { backgroundColor: color.successSoft, borderColor: color.success },
  tile: { flexGrow: 1, flexBasis: '45%', minWidth: 140, backgroundColor: surface.card, borderRadius: radius.md, borderWidth: 1, borderColor: color.border, padding: space[3] },
  tab: { minHeight: 40, borderRadius: radius.pill, borderWidth: 1, borderColor: color.border, backgroundColor: surface.card, paddingHorizontal: space[4], justifyContent: 'center' },
  tabOn: { backgroundColor: color.ink, borderColor: color.ink },
  tabText: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, lineHeight: 20, color: color.ink },
  tabOnText: { color: surface.inverseText },
  label: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, lineHeight: 19, color: color.ink },
  input: { minHeight: 46, borderRadius: radius.sm, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, color: color.ink, paddingHorizontal: space[3], paddingVertical: space[2], fontFamily: font.bodyRegular, fontSize: fontSize.base },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  tick: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: color.muted, alignItems: 'center', justifyContent: 'center' },
  round: { borderRadius: 12 },
  tickOn: { backgroundColor: color.accent, borderColor: color.accent },
  tickMark: { color: color.accentContrast, fontSize: 13, lineHeight: 16, fontFamily: font.bodyBold },
  // The choice sheet is the app-wide dark-family FilterSheet, so its rows use those colours.
  option: { minHeight: 46, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: fastQue.border },
  optionText: { fontFamily: font.bodyMedium, fontSize: fontSize.base, lineHeight: 24, color: fastQue.text },
  optionOn: { color: fastQue.coral, fontFamily: font.bodyBold },
  sheetMuted: { fontFamily: font.bodyMedium, fontSize: 12, color: fastQue.textSecondary },
  cellOn: { backgroundColor: fastQue.coral, borderRadius: 21 },
  cellOnText: { color: '#09090c', fontFamily: font.bodyBold },
});
