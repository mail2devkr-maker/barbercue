import React, { useCallback, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { DASHBOARD_PATHS, cardTasks, formatZonedDateTime, morningLines, morningTaskText } from '@barbercue/shared';
import type { Language, MorningReportDto, MorningTask } from '@barbercue/shared';
import { apiFetch } from '../../lib/api';
import { font, fontSize, lineHeightFor } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { CardTitle, DashCard, LinkRow, type OwnerIconName } from './dashboard/parts';

const ICON: Record<MorningTask, OwnerIconName> = {
  visit_checks: 'calendar', location: 'pin', unpaid: 'receipt', win_back: 'returning', photos: 'shop', offer: 'bulb', share: 'open',
};

/** Yesterday, today and up to three things to do, each one tap away. The same numbers come as a message at 8. Unpaid bills stand under "Needs attention". */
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
  const tasks = cardTasks(report, ['unpaid']);
  const lines = morningLines(language, report, firstAt ? formatZonedDateTime(firstAt, timezone, 'en-IN', { hour: 'numeric', minute: '2-digit' }) : null);
  return (
    <DashCard>
      <CardTitle icon="shop" title={lines.title} />
      <Text style={styles.line}>{lines.today}</Text>
      <Text style={styles.line}>{lines.yesterday}</Text>
      {tasks.map((t, i) => (
        <LinkRow key={t.task} icon={ICON[t.task]} title={morningTaskText(language, t)} last={i === tasks.length - 1} onPress={() => onTask(t.task)} />
      ))}
    </DashCard>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) => StyleSheet.create({
  line: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.textSecondary },
});
