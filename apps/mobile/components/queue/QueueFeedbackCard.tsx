import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Language, QUEUE_ENTRIES_PATH, type QueueFeedbackDto, readsHindi } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { useLanguage } from '../../lib/language-context';
import { font, fontSize, radius, space } from '../../lib/theme';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../lib/theme-mode';
import { hiText } from '../../lib/hi-text';

/**
 * Feedback for a finished Live Queue visit (website parity: apps/web QueueFeedbackCard). Works for a
 * signed-in customer and for a QR guest (guestAccessToken). A Review needs a booking, so this posts to
 * the queue's own feedback endpoint. Already-given feedback shows a thank-you instead of the form.
 */
export function QueueFeedbackCard({ entryId, guestAccessToken }: { entryId: string; guestAccessToken?: string | null }) {
  const styles = useThemedStyles(makeStyles);
  const { fastQue } = useThemeTokens();
  const { language } = useLanguage();
  const hi = readsHindi(language);
  const guest = Boolean(guestAccessToken);
  const headers = guestAccessToken ? { 'X-Queue-Guest-Token': guestAccessToken } : undefined;
  const path = `${QUEUE_ENTRIES_PATH}/${entryId}/${guest ? 'guest-feedback' : 'feedback'}`;
  const [loaded, setLoaded] = useState(false);
  const [done, setDone] = useState<QueueFeedbackDto | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<QueueFeedbackDto | null>(path, { headers })
      .then((row) => { if (!cancelled) { setDone(row); setLoaded(true); } })
      .catch(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, guestAccessToken]);

  if (!loaded) return null;
  if (done) {
    return (
      <View style={styles.card} accessibilityRole="summary">
        <Text style={styles.thanks}>
          {hi ? hiText('आपकी प्रतिक्रिया के लिए धन्यवाद') : 'Thank you for your feedback'} {'★'.repeat(done.rating)}
        </Text>
      </View>
    );
  }

  async function submit() {
    if (!rating || busy) return;
    setBusy(true);
    setError(null);
    try {
      const row = await apiFetch<QueueFeedbackDto>(path, {
        method: 'POST',
        headers,
        body: JSON.stringify({ rating, ...(comment.trim() ? { comment: comment.trim() } : {}) }),
      });
      setDone(row);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setDone({ id: '', queueEntryId: entryId, rating, comment: null, createdAt: '' });
      } else {
        setError(e instanceof ApiError ? e.message : hi ? hiText('प्रतिक्रिया नहीं भेजी जा सकी। दोबारा कोशिश करें।') : 'Could not send your feedback. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card} accessibilityLabel={hi ? hiText('अपनी विज़िट को रेट करें') : 'Rate your visit'}>
      <Text style={styles.title}>{hi ? hiText('आपकी विज़िट कैसी रही?') : 'How was your visit?'}</Text>
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable
            key={n}
            onPress={() => setRating(n)}
            hitSlop={6}
            accessibilityRole="radio"
            accessibilityState={{ selected: rating === n }}
            accessibilityLabel={`${n} ${n > 1 ? 'stars' : 'star'}`}
          >
            <Text style={[styles.star, n <= rating ? styles.starOn : styles.starOff]}>{n <= rating ? '★' : '☆'}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        value={comment}
        onChangeText={setComment}
        maxLength={1000}
        multiline
        placeholder={hi ? hiText('और बताएँ (वैकल्पिक)') : 'Tell us more (optional)'}
        placeholderTextColor={fastQue.textSecondary}
        accessibilityLabel={hi ? hiText('प्रतिक्रिया टिप्पणी') : 'Feedback comment'}
        style={styles.input}
      />
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <Pressable
        accessibilityRole="button"
        disabled={!rating || busy}
        onPress={() => void submit()}
        style={[styles.send, (!rating || busy) && styles.sendOff]}
      >
        <Text style={styles.sendText}>{busy ? (hi ? hiText('भेज रहे हैं…') : 'Sending…') : hi ? hiText('प्रतिक्रिया भेजें') : 'Send feedback'}</Text>
      </Pressable>
    </View>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) => StyleSheet.create({
  card: {
    marginTop: space[3],
    padding: space[4],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: fastQue.borderStrong,
    backgroundColor: fastQue.cardStrong,
  },
  title: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, color: fastQue.text },
  thanks: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: fastQue.text },
  stars: { flexDirection: 'row', gap: 6, marginTop: space[2] },
  star: { fontSize: 32 },
  starOn: { color: '#f5a623' },
  starOff: { color: '#999999' },
  input: {
    marginTop: space[3],
    minHeight: 72,
    textAlignVertical: 'top',
    padding: space[3],
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: fastQue.borderStrong,
    color: fastQue.text,
    fontFamily: font.bodyRegular,
    fontSize: fontSize.sm,
  },
  error: { marginTop: space[2], color: '#ff6b6b', fontFamily: font.bodyRegular, fontSize: fontSize.sm },
  send: { marginTop: space[3], paddingVertical: 12, borderRadius: radius.sm, backgroundColor: '#e0217a', alignItems: 'center' },
  sendOff: { opacity: 0.5 },
  sendText: { color: '#ffffff', fontFamily: font.bodySemiBold, fontSize: fontSize.sm },
});
