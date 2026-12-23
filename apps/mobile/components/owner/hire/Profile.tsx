import { useState, type ReactNode } from 'react';
import { Image, Linking, StyleSheet, Text, View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { useVideoPlayer, VideoView } from 'expo-video';
import { TALENT_CHECK_LABEL, TALENT_PROFESSIONS, type TalentCheckType, type TalentFileDto, type TalentPublicProfile } from '@barbercue/shared';
import { apiDownloadFile, getAccessToken, getApiBaseUrl } from '../../../lib/api';
import { date, experience, rupees, talentError, useTalentCopy, word } from '../../../lib/talent';
import { font, radius } from '../../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../../lib/theme-mode';
import { base, Box, Btn, Chip, Facts, Note, Row, Split, Txt, type Option } from '../kit';
import { hiText } from '../../../lib/hi-text';

/** Candidate pictures are private: only a signed-in employer who may see them gets the file. */
const privateSource = (path: string) => ({ uri: `${getApiBaseUrl()}/${path}`, headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } });
export const checkLabel = (k: string, hi = false) => hiText(TALENT_CHECK_LABEL[k as TalentCheckType]?.[hi ? 1 : 0]) ?? k;
export const professionOptions = (hi: boolean): Option[] => TALENT_PROFESSIONS.map((p) => ({ id: p[0], label: hi ? hiText(p[2]) : p[1] }));
export const wordOptions = (ids: readonly string[], hi: boolean): Option[] => ids.map((id) => ({ id, label: word(id, hi) }));
export const payOptions = (hi: boolean): Option[] => [{ id: 'MONTH', label: hi ? hiText('महीना') : 'Month' }, { id: 'DAY', label: hi ? hiText('दिन') : 'Day' }, { id: 'HOUR', label: hi ? hiText('घंटा') : 'Hour' }];
export const num = (v: string) => Number(v) || 0;
/** The website's browser checks required fields; here the labels still missing are listed instead. */
export function missing(rows: [string, boolean][], hi: boolean): string | null {
  const left = rows.filter((r) => !r[1]).map((r) => r[0]);
  return left.length ? `${hi ? hiText('यह सही से भरें') : 'Please complete'}: ${left.join(', ')}` : null;
}

export function ErrorNote({ error, retry }: { error: unknown; retry?: () => void }) {
  const { t } = useTalentCopy();
  return <View style={base.gap}><Note tone="bad" text={talentError(error, t('error'))} />{retry && <Btn label={t('retry')} onPress={retry} />}</View>;
}
export const Empty = ({ text }: { text: string }) => <Box><Txt kind="muted">{text}</Txt></Box>;
export function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (p: number) => void }) {
  const pages = Math.ceil(total / pageSize);
  if (pages <= 1) return null;
  return <Row><Btn label="‹" a11y="Previous page" disabled={page <= 1} onPress={() => onPage(page - 1)} /><Txt kind="muted">{page} / {pages}</Txt><Btn label="›" a11y="Next page" disabled={page >= pages} onPress={() => onPage(page + 1)} /></Row>;
}
export function Badges({ list }: { list: string[] }) {
  const { hi } = useTalentCopy();
  return list.length ? <Row>{list.map((b) => <Chip key={b} tone="ok" text={`✓ ${checkLabel(b, hi)}`} />)}</Row> : null;
}
export const Phone = ({ phone }: { phone: string | null | undefined }) => (phone ? <Btn label={`📞 ${phone}`} onPress={() => void Linking.openURL(`tel:${phone}`).catch(() => undefined)} /> : null);

function Avatar({ p }: { p: TalentPublicProfile }) {
  const s = useThemedStyles(makeStyles);
  const [bad, setBad] = useState(false);
  if (!p.photoPath || bad) return <View style={[s.avatar, s.letter]}><Text style={s.letterText}>{p.fullName.slice(0, 1)}</Text></View>;
  return <Image source={privateSource(p.photoPath)} onError={() => setBad(true)} style={s.avatar} accessibilityLabel={p.fullName} />;
}
export function SkillChip({ skill }: { skill: { name: string; verified: boolean } }) {
  const { t } = useTalentCopy();
  return <Chip tone={skill.verified ? 'ok' : 'plain'} text={`${skill.verified ? '✓ ' : ''}${skill.name} · ${t(skill.verified ? 'verifiedSkill' : 'selfDeclared')}`} />;
}
function Head({ p }: { p: TalentPublicProfile }) {
  const { hi, prof } = useTalentCopy();
  return <View style={head.row}><Avatar p={p} /><View style={base.grow}><Txt kind="h2">{p.fullName}</Txt><Txt kind="muted">{prof(p.category)} · {p.city} · {experience(p.experienceMonths, hi)}</Txt></View></View>;
}
export function ProCard({ p, children, onOpen }: { p: TalentPublicProfile; children?: ReactNode; onOpen?: () => void }) {
  const { t, hi } = useTalentCopy();
  return (
    <Box>
      <Head p={p} />
      {!!p.bio && <Txt kind="muted" lines={4}>{p.bio}</Txt>}
      <Row>
        {p.phoneVerified && <Chip tone="ok" text={t('phoneVerified')} />}
        {p.availability.map((a) => <Chip key={a} text={word(a, hi)} />)}
        {p.skills.slice(0, 6).map((k) => <SkillChip key={k.name} skill={k} />)}
      </Row>
      {children}
      {onOpen && <Btn label={hi ? hiText('प्रोफ़ाइल देखें') : 'View profile'} a11y={`${hi ? hiText('प्रोफ़ाइल देखें') : 'View profile'}: ${p.fullName}`} onPress={onOpen} />}
    </Box>
  );
}
export function ProfileBody({ p, compact }: { p: TalentPublicProfile; compact?: boolean }) {
  const { t, hi } = useTalentCopy();
  return (
    <View style={base.gap}>
      {!compact && <Head p={p} />}
      <Badges list={p.badges} />
      <Row>
        {p.phoneVerified && <Chip tone="ok" text={t('phoneVerified')} />}
        {p.availability.map((a) => <Chip key={a} text={word(a, hi)} />)}
        {p.languages.map((l) => <Chip key={l} text={l} />)}
      </Row>
      {p.phoneVerified && <Txt kind="muted">{t('phoneOnly')}</Txt>}
      {!!p.bio && <Txt>{p.bio}</Txt>}
      <Facts rows={[[t('salary'), p.expectedSalaryPaise ? rupees(p.expectedSalaryPaise) : null], [t('daily'), p.dailyRatePaise ? rupees(p.dailyRatePaise) : null], [t('hourly'), p.hourlyRatePaise ? rupees(p.hourlyRatePaise) : null]]} />
      {(p.skills.length > 0 || p.specializations.length > 0) && <><Txt kind="h2">{t('skills')}</Txt><Row>{p.skills.map((k) => <SkillChip key={k.name} skill={k} />)}{p.specializations.map((x) => <Chip key={`s${x}`} text={x} />)}</Row></>}
      {p.certificates.length > 0 && <><Txt kind="h2">{t('selfDeclared')}: {hi ? hiText('सर्टिफ़िकेट') : 'certificates'}</Txt><Row>{p.certificates.map((c) => <Chip key={c} text={c} />)}</Row></>}
      {p.history.length > 0 && <><Txt kind="h2">{t('history')}</Txt>{p.history.map((h) => <Box key={h.id}><Txt kind="strong">{h.title}</Txt><Txt kind="muted">{h.employerName} · {h.fromMonth} – {h.toMonth ?? '…'} · {t('selfDeclared')}</Txt>{!!h.description && <Txt>{h.description}</Txt>}</Box>)}</>}
      {p.files.length > 0 && <><Txt kind="h2">{t('portfolio')}</Txt>{p.files.map((f) => <Media key={f.id} f={f} />)}</>}
    </View>
  );
}
export function Media({ f }: { f: TalentFileDto }) {
  const s = useThemedStyles(makeStyles);
  const [play, setPlay] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alt = f.caption ?? f.skill ?? 'Portfolio';
  const pdf = async () => {
    setError(null);
    try {
      const uri = await apiDownloadFile(f.path, `${f.id}.pdf`);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: alt, UTI: 'com.adobe.pdf' });
    } catch (e) {
      setError(talentError(e));
    }
  };
  return (
    <View style={base.gap}>
      {f.mimeType.startsWith('video/') ? play ? <Video path={f.path} label={alt} /> : <Btn label={`▶ ${alt}`} onPress={() => setPlay(true)} />
        : f.mimeType === 'application/pdf' ? <Btn label={`📄 ${alt}`} onPress={() => void pdf()} />
          : <Image source={privateSource(f.path)} style={s.photo} resizeMode="cover" accessibilityLabel={alt} />}
      {!!f.caption && <Txt kind="muted">{f.caption}</Txt>}
      {error && <Note tone="bad" text={error} />}
    </View>
  );
}
function Video({ path, label }: { path: string; label: string }) {
  const s = useThemedStyles(makeStyles);
  const player = useVideoPlayer(privateSource(path));
  return <VideoView player={player} nativeControls contentFit="contain" style={s.photo} accessibilityLabel={label} />;
}
/** Title on the left, a status chip on the right. */
export const TitleChip = ({ title, chip, ok }: { title: string; chip: string; ok?: boolean }) => <Split><View style={base.grow}><Txt kind="strong">{title}</Txt></View><Chip text={chip} tone={ok ? 'ok' : 'plain'} /></Split>;
export const Timeline = ({ rows }: { rows: string[] }) => <View>{rows.map((r, i) => <Txt key={i} kind="muted">• {r}</Txt>)}</View>;
export const day = (iso: string | null | undefined) => (iso ? date(iso) : '—');

const head = StyleSheet.create({ row: { flexDirection: 'row', gap: 12, alignItems: 'center' } });
const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.surfaceTint },
  letter: { alignItems: 'center', justifyContent: 'center' },
  letterText: { fontFamily: font.bodyBold, fontSize: 22, color: color.accent },
  photo: { width: '100%', height: 220, borderRadius: radius.md, backgroundColor: color.surfaceTint },
});
