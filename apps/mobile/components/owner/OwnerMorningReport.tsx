import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { DASHBOARD_PATHS, cardTasks, formatZonedDateTime, morningLines, morningTaskText } from '@barbercue/shared';
import type { Language, MorningReportDto, MorningTask } from '@barbercue/shared';
import { apiFetch } from '../../lib/api';
import { font, fontSize, lineHeightFor, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { PremiumButton, PremiumCard } from '../ui';

/** Yesterday, today and up to three things to do, each one tap away. The same numbers come as a message at 8. */
export function OwnerMorningReport({ salonId, language, onTask }: { salonId: string; language: Language; onTask: (task: MorningTask) => void }) {
  const styles = useThemedStyles(makeStyles);
  const [report, setReport] = useState<MorningReportDto | null>(null);

  useFocusEffect(
    useCallback(() => {
      let left = false;
      apiFetch<MorningReportDto>(`${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.morningReport}`)
        .then((r) => { if (!left) setReport(r); })
        .catch(() => { if (!left) setReport(null); }); // older server, or offline: no card
      return () => { left = true; };
    }, [salonId]),
  );

  if (!report) return null;
  const { firstAt, timezone } = report.today;
  const lines = morningLines(language, report, firstAt ? formatZonedDateTime(firstAt, timezone, 'en-IN', { hour: 'numeric', minute: '2-digit' }) : null);
  return (
    <PremiumCard style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">{lines.title}</Text>
      <Text style={styles.line}>{lines.today}</Text>
      <Text style={styles.line}>{lines.yesterday}</Text>
      <View style={styles.tasks}>
        {cardTasks(report).map((t) => (
          <PremiumButton key={t.task} title={morningTaskText(language, t)} variant="secondary" onPress={() => onTask(t.task)} />
        ))}
      </View>
    </PremiumCard>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) => StyleSheet.create({
  card: { marginBottom: space[4] },
  title: { fontFamily: font.displaySemiBold, fontSize: fontSize.lg, lineHeight: lineHeightFor(fontSize.lg), color: fastQue.text, marginBottom: 2 },
  line: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary },
  tasks: { gap: space[2], marginTop: space[3] },
});
