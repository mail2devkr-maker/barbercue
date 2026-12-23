import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { DASHBOARD_PATHS, type OwnerAssistantQueryDto } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import {
  QUESTION_LIMITS, QUICK_QUESTIONS, describeFailure, formatFigure, metricLabel, parseAnswer, validateQuestion,
} from '../../lib/owner-insights';
import { font, fontSize, radius, space } from '../../lib/theme';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../lib/theme-mode';
import { Button, Card, InlineError } from '../ui';

/** Website parity (OwnerAssistant.tsx): fixed, read-only questions answered from the shop's own numbers. */
export function QuickInsightsPanel({ salonId }: { salonId: string }) {
  const styles = useThemedStyles(makeStyles);
  const { color } = useThemeTokens();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<OwnerAssistantQueryDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false); // a double tap must not ask twice

  const ask = async (question: string) => {
    if (inFlight.current) return;
    const problem = validateQuestion(question);
    setError(problem);
    if (problem) return;
    inFlight.current = true;
    setBusy(true);
    setAnswer(null); // never leave an old number beside a new question
    try {
      const parsed = parseAnswer(await apiFetch<unknown>(
        `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/assistant/query`,
        { method: 'POST', body: JSON.stringify({ question: question.trim() }) },
      ));
      if (parsed) setAnswer(parsed);
      else setError(describeFailure(undefined, undefined).message);
    } catch (err) {
      setError((err instanceof ApiError ? describeFailure(err.status, err.code, err.details) : describeFailure(undefined, undefined)).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      <Card style={styles.card}>
        <Text style={styles.title}>Ask about your shop</Text>
        <Text style={styles.muted}>Answers come from your shop&apos;s own recorded numbers. Nothing here changes anything.</Text>
        <View style={styles.chips}>
          {QUICK_QUESTIONS.map((q) => (
            <Pressable key={q.intent} accessibilityRole="button" disabled={busy} style={styles.chip} onPress={() => { setText(q.question); void ask(q.question); }}>
              <Text style={styles.chipText}>{q.label}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          accessibilityLabel="Your question"
          style={styles.input}
          value={text}
          maxLength={QUESTION_LIMITS.max}
          placeholder="For example: How many appointments today"
          placeholderTextColor={color.muted}
          onChangeText={setText}
        />
        <Button title="Ask" onPress={() => void ask(text)} loading={busy} />
      </Card>
      {error && <InlineError message={error} />}
      {answer && (
        <Card style={styles.card}>
          <Text style={styles.title}>{answer.answer}</Text>
          {answer.figures.map((f) => (
            <View key={f.metric} style={styles.row}>
              <Text style={styles.rowText}>{`${metricLabel(f.metric)}${f.estimated ? ' (estimate)' : ''}`}</Text>
              <Text style={styles.rowText}>{formatFigure(f)}</Text>
            </View>
          ))}
          <Text style={styles.muted}>{`For ${answer.localDate} (${answer.timezone}). An estimate is the listed price of completed services. It is not money collected.`}</Text>
        </Card>
      )}
    </>
  );
}

const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  card: { marginBottom: space[3], gap: space[2] },
  title: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, color: color.ink },
  muted: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: color.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { borderWidth: 1, borderColor: color.border, borderRadius: radius.lg, paddingHorizontal: space[3], paddingVertical: space[2] },
  chipText: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, color: color.ink },
  input: { minHeight: 48, borderWidth: 1, borderColor: color.border, borderRadius: radius.sm, paddingHorizontal: space[3], color: color.ink, backgroundColor: surface.card },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space[3] },
  rowText: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, color: color.ink },
});
