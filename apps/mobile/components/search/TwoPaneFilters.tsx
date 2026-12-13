import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { font, fontSize, radius, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { PremiumButton } from '../ui';

export type FilterTab = {
  id: string;
  label: string;
  /** Shown as a dot on the tab when this filter is set. */
  active?: boolean;
  content: ReactNode;
};

/**
 * Owner (2 Dec): Filters opens a full screen with the filter TABS on the left and that tab's
 * OPTIONS on the right (the common shopping-app pattern), instead of one long panel.
 */
export function TwoPaneFilters({
  visible,
  title,
  tabs,
  onClose,
  onClear,
  onApply,
  clearLabel,
  applyLabel,
  closeLabel,
  applying,
}: {
  visible: boolean;
  title: string;
  tabs: FilterTab[];
  onClose: () => void;
  onClear: () => void;
  onApply: () => void;
  clearLabel: string;
  applyLabel: string;
  closeLabel: string;
  applying?: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  const [activeId, setActiveId] = useState(tabs[0]?.id ?? '');
  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0];

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <Text style={styles.title}>{title}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={closeLabel} hitSlop={12} style={styles.close}>
            <Text style={styles.closeGlyph}>✕</Text>
          </Pressable>
        </View>
        <View style={styles.body}>
          <ScrollView style={styles.left} contentContainerStyle={styles.leftContent} accessibilityRole="tablist">
            {tabs.map((tab) => {
              const selected = tab.id === active?.id;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => setActiveId(tab.id)}
                  style={[styles.tab, selected && styles.tabSelected]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  testID={`filter-tab-${tab.id}`}
                >
                  {selected ? <View style={styles.tabBar} /> : null}
                  <Text style={[styles.tabText, selected && styles.tabTextSelected]} numberOfLines={2}>
                    {tab.label}
                  </Text>
                  {tab.active ? <View style={styles.dot} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
          <ScrollView style={styles.right} contentContainerStyle={styles.rightContent} keyboardShouldPersistTaps="handled">
            {active?.content}
          </ScrollView>
        </View>
        <View style={styles.footer}>
          <PremiumButton title={clearLabel} variant="secondary" onPress={onClear} style={styles.footerButton} />
          <PremiumButton title={applyLabel} onPress={onApply} loading={applying} style={styles.footerButton} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

/** One selectable option row for the right pane (radio or checkbox look). */
export function FilterOption({
  label,
  selected,
  onPress,
  multi,
  disabled,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  multi?: boolean;
  disabled?: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.option, selected && styles.optionSelected, disabled && styles.optionDisabled]}
      accessibilityRole={multi ? 'checkbox' : 'radio'}
      accessibilityState={{ checked: selected, disabled }}
    >
      <View style={[multi ? styles.check : styles.radio, selected && styles.markOn]}>
        {selected ? <Text style={styles.markGlyph}>{multi ? '✓' : '●'}</Text> : null}
      </View>
      <Text style={[styles.optionText, selected && styles.optionTextSelected]}>{label}</Text>
    </Pressable>
  );
}

const makeStyles = ({ fastQue, color }: ThemeTokens) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: fastQue.background },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: space[4],
      paddingVertical: space[3],
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: fastQue.border,
    },
    title: { fontFamily: font.displaySemiBold, fontSize: fontSize.xl, color: fastQue.text },
    close: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: fastQue.card },
    closeGlyph: { fontSize: 16, color: fastQue.text },
    body: { flex: 1, flexDirection: 'row' },
    left: { width: 128, flexGrow: 0, backgroundColor: fastQue.card, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: fastQue.border },
    leftContent: { paddingVertical: space[1] },
    tab: { minHeight: 56, paddingHorizontal: space[3], paddingVertical: space[3], justifyContent: 'center', flexDirection: 'row', alignItems: 'center' },
    tabSelected: { backgroundColor: fastQue.background },
    tabBar: { position: 'absolute', left: 0, top: 10, bottom: 10, width: 3, borderRadius: 2, backgroundColor: color.accent },
    tabText: { flex: 1, fontFamily: font.bodyMedium, fontSize: fontSize.sm, color: fastQue.textMuted },
    tabTextSelected: { fontFamily: font.bodyBold, color: fastQue.text },
    dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: color.accent, marginLeft: 4 },
    right: { flex: 1 },
    rightContent: { padding: space[4], gap: space[2] },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space[3],
      minHeight: 48,
      paddingHorizontal: space[3],
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: fastQue.border,
    },
    optionSelected: { borderColor: color.accent },
    optionDisabled: { opacity: 0.45 },
    radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: fastQue.textMuted, alignItems: 'center', justifyContent: 'center' },
    check: { width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: fastQue.textMuted, alignItems: 'center', justifyContent: 'center' },
    markOn: { borderColor: color.accent },
    markGlyph: { fontSize: 10, lineHeight: 12, color: color.accent, fontFamily: font.bodyBold },
    optionText: { flex: 1, fontFamily: font.bodyMedium, fontSize: fontSize.base, color: fastQue.text },
    optionTextSelected: { fontFamily: font.bodyBold },
    footer: {
      flexDirection: 'row',
      gap: space[3],
      padding: space[4],
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: fastQue.border,
    },
    footerButton: { flex: 1 },
  });
