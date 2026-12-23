import { useState } from 'react';
import { View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { TALENT_FILE_KINDS, type TalentFileKind, type TalentProfileDto } from '@barbercue/shared';
import { ApiError, apiUploadImage } from '../../lib/api';
import { canPickPdf, pickPdf } from '../../lib/document-picker';
import { uploadImageAsset } from '../../lib/image-upload';
import { talentError, talentSend, useTalentCopy } from '../../lib/talent';
import { base, Box, Btn, Check, confirmAction, Input, Note, Row, Select, Txt } from '../owner/kit';
import { Empty, Media } from '../owner/hire/Profile';
import { hiText } from '../../lib/hi-text';

export type ProfileAct = (job: Promise<TalentProfileDto>) => Promise<boolean>;
const KIND: Record<TalentFileKind, [string, string]> = {
  PHOTO: ['Profile photo', 'प्रोफ़ाइल फ़ोटो'], WORK: ['Work photo', 'काम की फ़ोटो'], BEFORE_AFTER: ['Before / after', 'पहले / बाद में'], VIDEO: ['Video', 'वीडियो'], CERTIFICATE: ['Certificate (private)', 'सर्टिफ़िकेट (निजी)'],
};
const isPrivate = (k: string) => k === 'PHOTO' || k === 'CERTIFICATE';
type Chosen = { name: string; send: (fields: Record<string, string>) => Promise<TalentProfileDto> };
const upload = (fields: Record<string, string>) => (f: { uri: string; name: string; type: string }) => apiUploadImage<TalentProfileDto>('talent/me/files', f, fields, 'file');

export function MyPortfolio({ p, act }: { p: TalentProfileDto; act: ProfileAct }) {
  const { t, hi } = useTalentCopy();
  const [kind, setKind] = useState<TalentFileKind>('WORK');
  const [f, setF] = useState({ caption: '', skill: '', isPublic: false, consent: false });
  const [file, setFile] = useState<Chosen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = !isPrivate(kind);
  const choose = async () => {
    setError(null);
    try {
      if (!(await ImagePicker.requestMediaLibraryPermissionsAsync()).granted) {
        setError(hi ? hiText('फ़ोन की सेटिंग में फ़ोटो की अनुमति दें।') : 'Allow photo access in your phone settings to choose a file.');
        return;
      }
      const video = kind === 'VIDEO';
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: [video ? 'videos' : 'images'], quality: 0.8 });
      const a = r.canceled ? undefined : r.assets[0];
      if (!a) return;
      const name = a.fileName ?? (video ? 'video.mp4' : 'photo.jpg');
      setFile({ name, send: (fields) => (video ? upload(fields)({ uri: a.uri, name, type: a.mimeType ?? 'video/mp4' }) : uploadImageAsset(a, 'photo.jpg', upload(fields))) });
    } catch {
      setError(hi ? hiText('फ़ाइल नहीं खुली।') : 'That file could not be opened.');
    }
  };
  const choosePdf = async () => {
    setError(null);
    try {
      const d = await pickPdf();
      if (d) setFile({ name: d.name, send: (fields) => upload(fields)(d) });
    } catch (e) {
      setError(e instanceof Error ? e.message : t('error'));
    }
  };
  const send = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    let failed: string | null = null;
    // Reasons found on the phone itself (unreadable picture, no connection) are worded there.
    const job = file.send({ kind, caption: f.caption, skill: f.skill, isPublic: String(open && f.isPublic), customerConsent: String(open && f.consent) }).catch((e: unknown) => {
      failed = e instanceof ApiError ? talentError(e) : e instanceof Error ? e.message : t('error');
      throw e;
    });
    const ok = await act(job);
    setBusy(false);
    setError(failed);
    if (ok) { setFile(null); setF({ caption: '', skill: '', isPublic: false, consent: false }); }
  };
  const patch = (id: string, body: object) => void act(talentSend(`me/files/${id}`, body, 'PATCH'));
  return (
    <View style={base.gap}>
      <Box>
        <Select label={t('upload')} value={kind} options={TALENT_FILE_KINDS.map((k) => ({ id: k, label: hiText(KIND[k][hi ? 1 : 0]) }))} onChange={(k) => { setKind(k as TalentFileKind); setFile(null); }} />
        <Row>
          <Btn label={kind === 'VIDEO' ? (hi ? hiText('वीडियो चुनें') : 'Choose a video') : hi ? hiText('फ़ोटो चुनें') : 'Choose a photo'} disabled={busy} onPress={() => void choose()} />
          {kind === 'CERTIFICATE' && canPickPdf() && <Btn label={hi ? hiText('PDF चुनें') : 'Choose a PDF'} disabled={busy} onPress={() => void choosePdf()} />}
        </Row>
        {file && <Txt kind="muted">✓ {file.name}</Txt>}
        <Input label={t('caption')} value={f.caption} max={200} onChange={(caption) => setF({ ...f, caption })} />
        <Input label={t('skills')} value={f.skill} max={60} onChange={(skill) => setF({ ...f, skill })} />
        {open && <><Check label={t('customerOk')} checked={f.consent} onChange={(consent) => setF({ ...f, consent })} /><Check label={t('showPublicly')} checked={f.isPublic} onChange={(isPublic) => setF({ ...f, isPublic })} /></>}
        {error && <Note tone="bad" text={error} />}
        <Btn kind="primary" label={busy ? t('loading') : t('upload')} disabled={!file || busy || (open && f.isPublic && !f.consent)} onPress={() => void send()} />
      </Box>
      {!p.files.length && <Empty text={t('guide1')} />}
      {p.files.map((x) => (
        <Box key={x.id}>
          <Media f={x} />
          <Txt kind="muted">{hiText(KIND[x.kind][hi ? 1 : 0])}</Txt>
          {!isPrivate(x.kind) && <Check label={t('customerOk')} checked={x.customerConsent} onChange={(on) => patch(x.id, { caption: x.caption, skill: x.skill, customerConsent: on, isPublic: on && x.isPublic })} />}
          {!isPrivate(x.kind) && x.customerConsent && <Check label={t('showPublicly')} checked={x.isPublic} onChange={(on) => patch(x.id, { caption: x.caption, skill: x.skill, customerConsent: true, isPublic: on })} />}
          <Btn kind="danger" label={t('remove')} onPress={() => confirmAction(`${t('remove')}?`, () => void act(talentSend(`me/files/${x.id}`, undefined, 'DELETE')), t('confirm'), t('back'))} />
        </Box>
      ))}
    </View>
  );
}
