import { Pressable, StyleSheet, Text, View } from 'react-native';
import { font, fontSize, lineHeightFor, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { useSay } from './dashboard/parts';

/**
 * "Staff name" for Add walk-in and New booking: "Any qualified staff" first, then one name per row.
 * `filtered` = the names are only those who do the chosen services. `dropped` = someone picked earlier who does not.
 */
export function StaffPicker({ staff, value, onChange, filtered, dropped }: { staff: readonly { id: string; displayName: string }[]; value: string; onChange: (id: string) => void; filtered: boolean; dropped: string | null }) {
  const styles = useThemedStyles(makeStyles);
  const { say } = useSay();
  return (
    <View>
      <View accessibilityRole="radiogroup" accessibilityLabel={say('Staff name (optional)', 'स्टाफ़ का नाम (वैकल्पिक)')}>
        {[{ id: '', displayName: say('Any qualified staff', 'कोई भी योग्य स्टाफ़') }, ...staff].map((item) => {
          const on = item.id === value;
          return (
            <Pressable key={item.id || 'any'} accessibilityRole="radio" accessibilityLabel={item.displayName} accessibilityState={{ checked: on }} onPress={() => onChange(item.id)} style={styles.row}>
              <View style={[styles.ring, on && styles.ringOn]}>{on ? <View style={styles.dot} /> : null}</View>
              <Text style={[styles.name, on && styles.nameOn]}>{item.displayName}</Text>
            </Pressable>
          );
        })}
      </View>
      {dropped ? <Text style={styles.note}>{say(`${dropped} does not do the chosen service, so “Any qualified staff” is selected.`, `${dropped} चुनी हुई सेवा नहीं करते, इसलिए “कोई भी योग्य स्टाफ़” चुना गया।`)}</Text> : null}
      <Text style={styles.note}>
        {!filtered ? say('After you choose a service, only staff who do it are shown.', 'सेवा चुनने पर सिर्फ़ उसे करने वाला स्टाफ़ दिखेगा।')
          : staff.length === 0 ? say('No active staff member does the chosen service.', 'कोई चालू स्टाफ़ चुनी हुई सेवा नहीं करता।')
          : say('Showing only staff who do the chosen service.', 'सिर्फ़ चुनी हुई सेवा करने वाला स्टाफ़ दिख रहा है।')}
      </Text>
    </View>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) => StyleSheet.create({
  row: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: space[3], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: fastQue.border },
  ring: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: fastQue.textMuted, alignItems: 'center', justifyContent: 'center' },
  ringOn: { borderColor: fastQue.pink },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: fastQue.pink },
  name: { flex: 1, fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
  nameOn: { fontFamily: font.bodyBold },
  note: { marginTop: space[2], fontFamily: font.bodyRegular, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.textMuted },
});
