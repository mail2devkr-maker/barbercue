import { useRealInsets } from './TopBrandBar';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { font, fontSize, radius, space } from '../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../lib/theme-mode';
import { Icon3D, type Icon3DTone } from './dashboard/Icon3D';

export interface AppMenuItem {
  key: string;
  label: string;
  onPress: () => void;
  /** Optional 3D icon: a 3D art image or a glyph/emoji on a raised, glossy tile. */
  icon?: { glyph?: string; art?: ImageSourcePropType; tone?: Icon3DTone };
}

export interface AppMenuSection {
  title: string;
  items: AppMenuItem[];
  /** With a collapsible sheet: whether this section starts expanded (default: only the first). */
  defaultOpen?: boolean;
}

/**
 * The "☰ Menu" sheet (owner request: every page one tap away, like a shopping app's menu tab).
 * Pure React Native (Modal + ScrollView), so it ships over the air with no native dependency.
 * Each item closes the sheet first, then navigates.
 */
export function AppMenuSheet({
  visible,
  onClose,
  title,
  sections,
  collapsible = false,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  sections: AppMenuSection[];
  /** Section headings become tap-to-expand toggles (customer menu, owner request 6 Dec). */
  collapsible?: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  // Only toggled sections are stored; anything untouched (also after a language switch renames the
  // titles) falls back to its default: `defaultOpen`, else open only for the first section.
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const isOpen = (title: string) => {
    if (!collapsible) return true;
    if (title in open) return open[title];
    const index = sections.findIndex((sec) => sec.title === title);
    return sections[index]?.defaultOpen ?? index === 0;
  };
  const insets = useRealInsets();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close menu" />
        <View style={[styles.sheet, { paddingTop: insets.top + space[3], paddingBottom: insets.bottom + space[3] }]}>
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close menu" style={styles.close}>
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.list}>
            {sections
              .filter((s) => s.items.length > 0)
              .map((section) => (
                <View key={section.title} style={styles.section}>
                  {collapsible ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: isOpen(section.title) }}
                      onPress={() => setOpen((prev) => ({ ...prev, [section.title]: !isOpen(section.title) }))}
                      style={styles.sectionToggle}
                    >
                      <Text style={[styles.sectionTitle, styles.sectionTitleToggle]}>{section.title}</Text>
                      <Text style={styles.sectionCount}>{section.items.length}</Text>
                      <Text style={styles.toggleChevron}>{isOpen(section.title) ? '▾' : '▸'}</Text>
                    </Pressable>
                  ) : (
                    <Text style={styles.sectionTitle}>{section.title}</Text>
                  )}
                  {isOpen(section.title) && section.items.map((item) => (
                    <Pressable
                      key={item.key}
                      accessibilityRole="button"
                      style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
                      onPress={() => {
                        onClose();
                        item.onPress();
                      }}
                    >
                      {item.icon && <Icon3D {...item.icon} size={32} style={styles.itemIcon} />}
                      <Text style={styles.itemText}>{item.label}</Text>
                      <Text style={styles.chevron}>›</Text>
                    </Pressable>
                  ))}
                </View>
              ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', flexDirection: 'row' },
    sheet: { width: '84%', maxWidth: 380, backgroundColor: fastQue.background, borderRightWidth: 1, borderRightColor: fastQue.border },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space[4], paddingBottom: space[3], borderBottomWidth: 1, borderBottomColor: fastQue.border },
    title: { fontFamily: font.displaySemiBold, fontSize: fontSize.lg, color: fastQue.text },
    close: { padding: space[1] },
    closeText: { fontSize: fontSize.lg, color: fastQue.textSecondary },
    list: { paddingHorizontal: space[3], paddingBottom: space[5] },
    section: { marginTop: space[4] },
    sectionTitle: { fontFamily: font.bodyBold, fontSize: fontSize.xs, letterSpacing: 1.1, textTransform: 'uppercase', color: fastQue.textMuted, marginBottom: space[1], paddingHorizontal: space[2] },
    item: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space[3], paddingHorizontal: space[2], borderRadius: radius.md, minHeight: 48 },
    itemPressed: { backgroundColor: fastQue.card },
    itemText: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, color: fastQue.text, flex: 1 },
    sectionToggle: { flexDirection: 'row', alignItems: 'center', paddingVertical: space[2], paddingHorizontal: space[2], borderRadius: radius.md, backgroundColor: fastQue.card, minHeight: 44 },
    sectionTitleToggle: { flex: 1, marginBottom: 0, paddingHorizontal: 0 },
    sectionCount: { fontFamily: font.bodySemiBold, fontSize: fontSize.xs, color: fastQue.textMuted, marginRight: space[2] },
    toggleChevron: { fontSize: fontSize.base, color: fastQue.pink },
    itemIcon: { marginRight: space[3] },
    chevron: { fontSize: fontSize.lg, color: fastQue.textMuted, marginLeft: space[2] },
  });
