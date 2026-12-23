import { Alert, Linking, StyleSheet, Text } from 'react-native';
import { Language, type VisitFeedbackDto, readsHindi } from '@barbercue/shared';
import { feedbackWhatsAppText, whatsappLink } from '../../lib/whatsapp';
import { font, fontSize } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { Button } from '../ui';
import { hiText } from '../../lib/hi-text';

/** Website parity (VisitFeedback.tsx): a finished visit's rating, or a button to ask for it on WhatsApp. */
export function VisitFeedback({ feedback, phone, customerName, language }: {
  feedback: VisitFeedbackDto | undefined;
  phone?: string | null;
  customerName?: string | null;
  language: Language;
}) {
  const styles = useThemedStyles(makeStyles);
  if (!feedback) return null;
  if (feedback.rating !== null) {
    return (
      <Text style={styles.rating} accessibilityLabel={`Rated ${feedback.rating} out of 5`}>
        {'★'.repeat(feedback.rating) + '☆'.repeat(5 - feedback.rating)}
        {feedback.comment ? ` “${feedback.comment}”` : ''}
      </Text>
    );
  }
  const { link } = feedback;
  if (!link) return null;
  return (
    <Button
      title={readsHindi(language) ? hiText('फ़ीडबैक माँगें') : 'Ask for feedback'}
      variant="outline"
      onPress={() => void Linking.openURL(whatsappLink(feedbackWhatsAppText({ customerName, link }), phone))
        .catch(() => Alert.alert('WhatsApp', 'WhatsApp could not be opened on this phone.'))}
    />
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  rating: { fontFamily: font.bodyMedium, color: color.gold, fontSize: fontSize.sm },
});
