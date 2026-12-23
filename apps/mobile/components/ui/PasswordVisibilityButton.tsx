import { Pressable, StyleSheet, Text } from 'react-native';
import { Language, readsHindi } from '@barbercue/shared';
import { useLanguage } from '../../lib/language-context';
import { fastQue, font, fontSize, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { hiText } from '../../lib/hi-text';

/**
 * Owner request (16 Nov): let people see the password they are typing. A small Show / Hide button
 * that sits inside the right end of a password field; the field passes `visible` into
 * `secureTextEntry={!visible}` and adds `PASSWORD_FIELD_PADDING` so the text never runs under it.
 * Place it inside a `position: 'relative'` wrapper around the input.
 */
export const PASSWORD_FIELD_PADDING = 76;

export function PasswordVisibilityButton({ visible, onToggle }: { visible: boolean; onToggle: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const { language } = useLanguage();
  const hi = readsHindi(language);
  const label = visible ? (hi ? hiText('छिपाएँ') : 'Hide') : (hi ? hiText('दिखाएँ') : 'Show');
  return (
    <Pressable
      onPress={onToggle}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={visible ? (hi ? hiText('पासवर्ड छिपाएँ') : 'Hide password') : (hi ? hiText('पासवर्ड दिखाएँ') : 'Show password')}
      accessibilityState={{ checked: visible }}
      style={styles.button}
    >
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) => StyleSheet.create({
  button: { position: 'absolute', right: space[2], top: 0, bottom: 0, justifyContent: 'center', paddingHorizontal: space[2] },
  text: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: fastQue.pink },
});
