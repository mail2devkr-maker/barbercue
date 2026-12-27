import { useCallback, useState } from 'react';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { TIP_DISPUTE_REASON_LABEL, TIP_DISPUTE_STATUS_LABEL, TIP_STATUS_LABEL, formatTip, type TipDisputeReason, type TipOrderDto } from '@barbercue/shared';
import { Box, Btn, Input, Loading, Note, Row, Select, Split, Txt, base } from '../../components/owner/kit';
import { EmptyState, Screen } from '../../components/ui';
import { apiFetch } from '../../lib/api';
import { sendTo, shareTipFile, tipError, useTipWords } from '../../lib/tips';
import type { AccountStackParamList } from '../../navigation/types';

interface Page { totalPaise: number; items: TipOrderDto[]; nextCursor: string | null }
export interface MyDispute { id: string; allocationId: string; reason: TipDisputeReason; status: keyof typeof TIP_DISPUTE_STATUS_LABEL; answer: string | null }
export const whenText = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** Account → My Tips Given. */
export default function TipsGivenScreen() {
  const { t, w, pick } = useTipWords();
  const navigation = useNavigation<NativeStackNavigationProp<AccountStackParamList>>();
  const [page, setPage] = useState<Page | null>(null);
  const [disputes, setDisputes] = useState<MyDispute[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async (cursor?: string) => {
    try {
      const p = await apiFetch<Page>(`tips/me/orders${cursor ? `?cursor=${cursor}` : ''}`);
      setError(null);
      setPage((cur) => (cursor && cur ? { ...p, items: [...cur.items, ...p.items] } : p));
      if (!cursor) setDisputes(await apiFetch<MyDispute[]>('tips/me/disputes'));
    } catch (e) {
      setError(tipError(e, w));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a language change needs no reload
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  return (
    <Screen contentStyle={base.page} edges={['bottom']}>
      {page && <Txt kind="strong">{`${t('totalGiven')}: ${formatTip(page.totalPaise)}`}</Txt>}
      {error && <Note tone="bad" text={error} />}
      {!page && !error && <Loading />}
      {page?.items.length === 0 && <EmptyState title={t('noTipsYet')} />}
      {page?.items.map((o) => (
        <Box key={o.id}>
          <Split><Txt kind="strong">{o.salonName}</Txt><Txt kind="strong">{formatTip(o.totalPaise)}</Txt></Split>
          <Txt kind="muted">{`${whenText(o.confirmedAt ?? o.createdAt)} · ${pick(TIP_STATUS_LABEL[o.status])}`}</Txt>
          <Txt kind="muted">{[o.reference, o.invoiceNumber, o.paymentReference].filter(Boolean).join(' · ')}</Txt>
          {o.allocations.map((a) => (
            <Box key={a.id}>
              <Txt>{`${a.staffName} · ${formatTip(a.amountPaise)}`}</Txt>
              <Txt kind="muted">{a.services.join(', ')}</Txt>
              {a.refundedPaise > 0 && <Txt kind="muted">{`${pick(TIP_STATUS_LABEL.REFUNDED)}: ${formatTip(a.refundedPaise)}`}</Txt>}
              {(o.confirmedAt || o.status === 'UNVERIFIED') && <Dispute path={`tips/me/allocations/${a.id}/disputes`} current={disputes.find((d) => d.allocationId === a.id)} onDone={() => void load()} />}
            </Box>
          ))}
          <Row>
            {o.confirmedAt && <Btn label={`${t('receipt')} (PDF)`} onPress={() => void shareTipFile(`tips/me/orders/${o.id}/receipt.pdf`, `tip-receipt-${o.reference}.pdf`, 'application/pdf').catch((e) => setError(tipError(e, w)))} />}
            {(o.bookingId || o.queueEntryId) && <Btn label={o.status === 'FAILED' ? t('retry') : t('another')} onPress={() => navigation.navigate('Tip', o.bookingId ? { bookingId: o.bookingId } : { queueEntryId: o.queueEntryId! })} />}
          </Row>
        </Box>
      ))}
      {page?.nextCursor && <Btn label={w('Load more', 'और दिखाएँ')} onPress={() => void load(page.nextCursor!)} />}
    </Screen>
  );
}

/** One question about one tip, for the customer and for the staff member. */
export function Dispute({ path, current, onDone }: { path: string; current?: MyDispute; onDone: () => void }) {
  const { t, w, pick } = useTipWords();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<TipDisputeReason>('NOT_RECEIVED');
  const [details, setDetails] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await sendTo('POST', path, { reason, ...(details.trim() ? { details: details.trim() } : {}) });
      setOpen(false);
      onDone();
    } catch (e) {
      setError(tipError(e, w));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {current && <Txt kind="muted">{`${pick(TIP_DISPUTE_REASON_LABEL[current.reason])}: ${pick(TIP_DISPUTE_STATUS_LABEL[current.status])}${current.answer ? ` · ${current.answer}` : ''}`}</Txt>}
      {open ? (
        <>
          <Select label={t('problem')} value={reason} onChange={(v) => setReason(v as TipDisputeReason)} options={Object.entries(TIP_DISPUTE_REASON_LABEL).map(([id, l]) => ({ id, label: pick(l) }))} />
          <Input label={w('Details (optional)', 'विवरण (ज़रूरी नहीं)')} value={details} onChange={setDetails} multiline max={500} />
          {error && <Note tone="bad" text={error} />}
          <Row><Btn kind="primary" label={w('Send', 'भेजें')} disabled={busy} onPress={() => void send()} /><Btn label={t('cancel')} onPress={() => setOpen(false)} /></Row>
        </>
      ) : (!current || current.status === 'RESOLVED' || current.status === 'REJECTED') && <Btn label={t('problem')} onPress={() => setOpen(true)} />}
    </>
  );
}
