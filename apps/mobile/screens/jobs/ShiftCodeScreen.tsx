import { useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AccountStackParamList } from '../../navigation/types';
import { askHere } from '../../lib/here';
import { talentError, talentSend, useTalentCopy } from '../../lib/talent';
import { Box, Btn, Check, Input, Note } from '../../components/owner/kit';
import { Page } from '../../components/jobs/JobUi';

/** The code the employer shows at the start and end of a shift. Nothing is sent until the button is pressed. */
export default function ShiftCodeScreen({ navigation }: NativeStackScreenProps<AccountStackParamList, 'ShiftCode'>) {
  const { t } = useTalentCopy();
  const [code, setCode] = useState('');
  const [here, setHere] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const at = here ? await askHere(6) : null;
      await talentSend('bookings/scan', { code, ...(at ?? {}) });
      navigation.popTo('JobProfile', { tab: 'instant' });
    } catch (e) {
      setMsg(talentError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Page>
      <Box>
        <Input label={t('codeLabel')} value={code} max={10} onChange={(v) => setCode(v.toUpperCase().replace(/\s/g, ''))} />
        <Check label={t('shareOnce')} checked={here} onChange={setHere} />
        {msg && <Note tone="bad" text={msg} />}
        <Btn kind="primary" label={t('confirm')} disabled={busy || code.length !== 10} onPress={() => void submit()} />
      </Box>
    </Page>
  );
}
