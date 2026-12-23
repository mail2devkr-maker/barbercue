import { useState } from 'react';
import type { TalentFieldInvite } from '@barbercue/shared';
import { date, experience, talentError, talentSend, useTalentCopy, useTalentLoad } from '../../lib/talent';
import { Box, Btn, Check, Facts, Note, Row, Txt } from '../owner/kit';
import { hiText } from '../../lib/hi-text';

const FIELDS: Record<string, [string, string]> = {
  fullName: ['Name', 'नाम'], city: ['City', 'शहर'], category: ['Profession', 'पेशा'], experienceMonths: ['Experience', 'अनुभव'], skills: ['Skills', 'कौशल'], note: ['Note', 'नोट'],
};
/** Details a FastQue executive entered for this person, waiting for their own yes or no. */
export function FieldInvites({ onPrefill }: { onPrefill: (p: Record<string, unknown>) => void }) {
  const { t, hi, prof } = useTalentCopy();
  const { data, reload } = useTalentLoad<TalentFieldInvite[]>('me/field-invites');
  const [consent, setConsent] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const show = (k: string, v: unknown): string => (k === 'category' ? prof(String(v)) : k === 'experienceMonths' ? experience(Number(v), hi) : Array.isArray(v) ? v.join(', ') : v === null || v === undefined ? '' : String(v));
  const fail = (e: unknown) => setMsg(talentError(e));
  return (
    <>
      {(data ?? []).filter((x) => x.kind === 'PROFESSIONAL').map((i) => (
        <Box key={i.id}>
          <Txt kind="h2">{t('fieldInvite')}</Txt>
          <Txt kind="muted">{i.executiveName} · {date(i.createdAt)}</Txt>
          <Facts rows={Object.entries(i.payload).filter(([k]) => FIELDS[k]).map(([k, v]): [string, string] => [hiText(FIELDS[k][hi ? 1 : 0]), show(k, v)])} />
          <Check label={t('fieldConsent')} checked={consent} onChange={setConsent} />
          {msg && <Note tone="bad" text={msg} />}
          <Row>
            <Btn kind="primary" label={t('useDetails')} disabled={!consent} onPress={() => void talentSend<{ prefill?: Record<string, unknown> }>(`me/field-invites/${i.id}/confirm`, { consent: true }).then((r) => { if (r.prefill) onPrefill(r.prefill); reload(); }).catch(fail)} />
            <Btn label={t('notMe')} onPress={() => void talentSend(`me/field-invites/${i.id}/decline`).then(reload).catch(fail)} />
          </Row>
        </Box>
      ))}
    </>
  );
}
