import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { formatTip, type TipVisitDto } from '@barbercue/shared';
import { apiFetch } from '../../lib/api';
import { openCustomerScreen } from '../../lib/open-customer-screen';
import { tipsOn, useTipWords, type TipSource } from '../../lib/tips';
import { Box, Btn, Txt } from '../owner/kit';

/** "Tip Your Stylist" on a finished visit or its invoice. Draws nothing unless a tip is possible or was given. */
export function TipEntry({ source }: { source: TipSource }) {
  const { t } = useTipWords();
  const [visit, setVisit] = useState<TipVisitDto | null>(null);
  const q = new URLSearchParams(source as Record<string, string>).toString();
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void tipsOn().then((on) => (on ? apiFetch<TipVisitDto>(`tips/me/visit?${q}`) : null)).then((v) => alive && setVisit(v), () => undefined);
      return () => {
        alive = false;
      };
    }, [q]),
  );
  if (!visit) return null;
  const tipped = visit.people.reduce((a, p) => a + p.alreadyTippedPaise, 0);
  const ready = visit.people.filter((p) => p.canReceive);
  if (!tipped && (!ready.length || visit.unavailableReason)) return null;
  return (
    <Box>
      {tipped > 0 ? <Txt kind="muted">{`${t('alreadyTipped')}: ${formatTip(tipped)}`}</Txt> : <Txt>{t('invite')}</Txt>}
      {ready.length > 0 && !visit.unavailableReason && (
        <>
          <Txt kind="muted">{ready.map((p) => p.name).join(', ')}</Txt>
          <Btn kind="primary" label={t('tipStylist')} onPress={() => openCustomerScreen('Tip', source)} />
        </>
      )}
    </Box>
  );
}
