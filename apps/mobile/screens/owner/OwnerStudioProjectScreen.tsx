import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Clipboard, Linking, Platform, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useVideoPlayer, VideoView } from 'expo-video';
import {
  AI_STUDIO_CAPTION_GOALS, AI_STUDIO_DURATIONS, AI_STUDIO_FORMATS, AI_STUDIO_LANGUAGES, AI_STUDIO_LIMITS, AI_STUDIO_PATHS as P, AI_STUDIO_STYLES, aiStudioSettingsSchema,
  type AiStudioCaptionDto, type AiStudioCaptionGoal, type AiStudioFormat, type AiStudioLanguage, type AiStudioMediaDto, type AiStudioOverviewDto, type AiStudioProjectDto, type AiStudioRenderDto, type AiStudioSettings,
} from '@barbercue/shared';
import { apiFetch } from '../../lib/api';
import {
  addFile, change, forgetUpload, isBusy, json, moveItem, newHistory, projectPath, redo, resumeUploads, retryUpload, shareRender, studioError, studioFile, studioPath, undo, useUploads, type History, type PickedFile, type UploadState,
} from '../../lib/ai-studio';
import { newIdempotencyKey } from '../../lib/idempotency';
import { useSalon } from '../../lib/salon-context';
import { radius, space } from '../../lib/theme';
import { SafeImage, Screen } from '../../components/ui';
import { base, Box, Btn, Check, Chip, confirmAction, DateField, Expand, Field, Input, istToday, Loading, NoteHost, PageSheet, Row, Select, Split, Tabs, TopNote, Txt } from '../../components/owner/kit';
import { Colours } from '../../components/owner/studio/BrandKit';
import { pickFiles, pickProblem, splitBySize, type Source } from '../../components/owner/studio/pick';
import { GOAL_WORDS, LANGUAGE_WORDS, NOTE_WORDS, RENDER_NOTE_WORDS, STYLE_WORDS, useL, type L } from '../../components/owner/studio/words';
import type { OwnerShopStackParamList } from '../../navigation/OwnerShopStack';

type Props = NativeStackScreenProps<OwnerShopStackParamList, 'OwnerStudioProject'>;
type Say = { text: string; tone: 'good' | 'bad' | 'info' } | null;
const RATIO: Record<AiStudioFormat, number> = { '9:16': 9 / 16, '4:5': 4 / 5, '1:1': 1 };

/** One project: add photos and clips, press "Create with AI", watch, change what you like, share. */
export default function OwnerStudioProjectScreen({ route, navigation }: Props) {
  const { selectedSalonId } = useSalon();
  if (!selectedSalonId) return null;
  return <NoteHost><Project salonId={selectedSalonId} params={route.params} navigation={navigation} /></NoteHost>;
}

function Project({ salonId, params, navigation }: { salonId: string; params: Props['route']['params']; navigation: Props['navigation'] }) {
  const { hi, L } = useL();
  const focused = useIsFocused();
  const uploads = useUploads();
  const [overview, setOverview] = useState<AiStudioOverviewDto | null>(null);
  const [project, setProject] = useState<AiStudioProjectDto | null>(null);
  const [history, setHistory] = useState<History>(() => newHistory(aiStudioSettingsSchema.parse({ language: hi ? 'hi' : 'en', ...params?.settings })));
  const [say, setSay] = useState<Say>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const settings = history.now;
  const id = useRef<string | null>(params?.projectId ?? null);
  const creating = useRef<Promise<string> | null>(null);
  const alive = useRef(true);
  const saved = useRef(settings);
  const latest = useRef(settings);
  latest.current = settings;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const problem = useCallback((e: unknown) => { if (alive.current) setSay({ text: pickProblem(e, L) ?? studioError(e, hi), tone: 'bad' }); }, [L, hi]);
  const refresh = useCallback(async () => {
    if (!id.current) return null;
    const p = await apiFetch<AiStudioProjectDto>(projectPath(salonId, id.current));
    if (alive.current) setProject(p);
    return p;
  }, [salonId]);

  /** The project is made with the first file, so just looking around leaves nothing behind. */
  const ensure = () => {
    if (id.current) return Promise.resolve(id.current);
    creating.current ??= (async () => {
      const p = await apiFetch<AiStudioProjectDto>(studioPath(salonId, P.projects), json('POST', { settings: latest.current }));
      saved.current = latest.current;
      id.current = p.id;
      if (params?.plannedFor) await apiFetch(projectPath(salonId, p.id), json('PATCH', { plannedFor: params.plannedFor }));
      if (alive.current) { setProject({ ...p, plannedFor: params?.plannedFor ?? null }); navigation.setParams({ projectId: p.id, files: undefined }); }
      return p.id;
    })().finally(() => { creating.current = null; });
    return creating.current;
  };
  const add = async (files: PickedFile[]) => {
    const { ok, tooBig } = splitBySize(files);
    setSay(tooBig.length ? { tone: 'bad', text: L(`${tooBig.length} file(s) are too large. Photos can be up to ${AI_STUDIO_LIMITS.maxPhotoBytes / 1048576} MB and videos up to ${AI_STUDIO_LIMITS.maxVideoBytes / 1048576} MB.`, `${tooBig.length} फ़ाइल बहुत बड़ी है। फ़ोटो ${AI_STUDIO_LIMITS.maxPhotoBytes / 1048576} MB और वीडियो ${AI_STUDIO_LIMITS.maxVideoBytes / 1048576} MB तक हो सकते हैं।`) } : null);
    if (!ok.length) return;
    setBusy(true);
    try {
      const projectId = await ensure();
      for (const f of ok) await addFile(salonId, projectId, f);
      setConsent(false); // New people may be in the new pictures.
    } catch (e) { problem(e); } finally { if (alive.current) setBusy(false); await refresh().catch(() => undefined); }
  };

  const first = useRef(true);
  useEffect(() => {
    if (!first.current) return;
    first.current = false;
    apiFetch<AiStudioOverviewDto>(studioPath(salonId)).then((o) => { if (alive.current) setOverview(o); }).catch(problem);
    if (id.current) {
      refresh().then((p) => { if (!p) return; saved.current = p.settings; setHistory(newHistory(p.settings)); void resumeUploads(salonId, p); }).catch(problem);
    } else if (params?.files?.length) void add(params.files);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the screen opens
  }, []);

  // Progress: asked for only while something is going on and the owner is looking.
  const working = isBusy(project);
  useEffect(() => {
    if (!working || !focused) return undefined;
    const t = setInterval(() => { if (AppState.currentState === 'active' || Platform.OS === 'web') void refresh().catch(() => undefined); }, 2500);
    return () => clearInterval(t);
  }, [working, focused, refresh]);
  // An upload has just ended: ask once, so "getting ready" appears.
  const active = (project?.media ?? []).filter((m) => { const u = uploads.get(m.id); return u && (u.problem === 'NONE' || u.problem === 'WAITING'); }).length;
  const before = useRef(0);
  useEffect(() => { if (active < before.current) void refresh().catch(() => undefined); before.current = active; }, [active, refresh]);

  // ---------- Choices are saved a moment after the last change ----------
  const save = useCallback(async () => {
    if (!id.current || saved.current === latest.current) return;
    const sending = latest.current;
    await apiFetch(projectPath(salonId, id.current), json('PATCH', { settings: sending }));
    saved.current = sending;
  }, [salonId]);
  useEffect(() => {
    if (saved.current === settings) return undefined;
    const t = setTimeout(() => void save().catch(problem), 900);
    return () => clearTimeout(t);
  }, [settings, save, problem]);
  useEffect(() => () => { void save().catch(() => undefined); }, [save]);
  const set = (patch: Partial<AiStudioSettings>) => setHistory((h) => change(h, patch));

  const run = async (fn: () => Promise<unknown>, after = true) => {
    if (busy) return;
    setBusy(true); setSay(null);
    try { await fn(); if (after) await refresh(); } catch (e) { problem(e); } finally { if (alive.current) setBusy(false); }
  };
  const patch = (body: object) => run(() => apiFetch(projectPath(salonId, id.current!), json('PATCH', body)));
  const choose = (from: Source, role: 'NONE' | 'BEFORE' | 'AFTER' = 'NONE') => void (async () => {
    try {
      const room = AI_STUDIO_LIMITS.maxMediaPerProject - (project?.media.length ?? 0);
      if (room <= 0) { setSay({ tone: 'bad', text: L(`You can use up to ${AI_STUDIO_LIMITS.maxMediaPerProject} photos and videos.`, `${AI_STUDIO_LIMITS.maxMediaPerProject} फ़ोटो और वीडियो तक जोड़ सकते हैं।`) }); return; }
      const files = await pickFiles(from, from === 'library' ? room : 1, role);
      if (files.length) await add(files);
    } catch (e) { problem(e); }
  })();

  const media = project?.media ?? [];
  const latestRender = project?.renders[0] ?? null;
  const making = latestRender && (latestRender.status === 'QUEUED' || latestRender.status === 'RUNNING') ? latestRender : null;
  const result = project?.renders.find((r) => r.status === 'SUCCEEDED' && r.coverUrl) ?? null;
  const waiting = media.some((m) => ['UPLOADING', 'QUEUED', 'PROCESSING'].includes(m.status));
  const ready = media.some((m) => m.status === 'READY');
  const create = (another = false) => void run(async () => {
    if (another) { const n = change(history, { variation: (settings.variation + 1) % 1000 }); setHistory(n); latest.current = n.now; }
    await save();
    const r = await apiFetch<AiStudioRenderDto>(projectPath(salonId, id.current!, P.renders), json('POST', { requestKey: newIdempotencyKey(), consent: true }));
    setProject((p) => (p ? { ...p, renders: [r, ...p.renders.filter((x) => x.id !== r.id)] } : p));
  });
  const replace = (m: AiStudioMediaDto) => void (async () => {
    try {
      const [f] = await pickFiles('library', 1, m.role);
      if (!f || splitBySize([f]).tooBig.length) { if (f) await add([f]); return; }
      const order = media.map((x) => x.id);
      setPicked(null);
      await run(async () => {
        const fresh = await addFile(salonId, id.current!, f);
        await apiFetch(projectPath(salonId, id.current!, P.media + `/${m.id}`), json('DELETE'));
        forgetUpload(m.id);
        await apiFetch(projectPath(salonId, id.current!), json('PATCH', { mediaOrder: order.map((x) => (x === m.id ? fresh.id : x)) }));
      });
    } catch (e) { problem(e); }
  })();

  const isPost = settings.kind === 'POST';
  const pair = settings.style === 'TRANSFORMATION';
  const canCreate = ready && !waiting && consent && !busy && overview?.ready !== false && (overview?.credits.totalLeft ?? 1) > 0;
  const why = !media.length ? L('Add at least one photo or video first.', 'पहले कम से कम एक फ़ोटो या वीडियो जोड़ें।')
    : waiting ? L('Your photos and videos are getting ready…', 'आपके फ़ोटो और वीडियो तैयार हो रहे हैं…')
      : overview && !overview.ready ? L('Videos cannot be made right now. Your project is saved.', 'अभी वीडियो नहीं बन सकते। आपका प्रोजेक्ट सेव है।')
        : overview && overview.credits.totalLeft < 1 ? L('You have used all your credits for this month.', 'इस महीने के सारे क्रेडिट इस्तेमाल हो गए।')
          : !consent ? L('Tick the box above to continue.', 'आगे बढ़ने के लिए ऊपर का बॉक्स चुनें।') : null;
  const selected = media.find((m) => m.id === picked) ?? null;

  if (params?.projectId && !project) return <Screen edges={['bottom']} contentStyle={base.page}><TopNote text={say?.text} tone={say?.tone} />{!say && <Loading />}</Screen>;
  return (
    <Screen scroll topKey={making?.id} edges={['bottom']} contentStyle={base.page}>
      <TopNote text={say?.text} tone={say?.tone} />
      {making && (
        <Box>
          <Txt kind="h2">{making.status === 'QUEUED' ? L('Waiting for its turn…', 'बारी का इंतज़ार…') : isPost ? L('Making your post…', 'पोस्ट बन रही है…') : L('Making your video…', 'वीडियो बन रहा है…')}</Txt>
          <View style={s.track} accessibilityRole="progressbar" accessibilityValue={{ now: making.progress, min: 0, max: 100 }}><View style={[s.fill, { width: `${Math.max(3, making.progress)}%` }]} /></View>
          <Split><Txt kind="muted">{making.progress}%</Txt><Btn label={L('Cancel', 'रद्द करें')} disabled={busy} onPress={() => void run(() => apiFetch(projectPath(salonId, project!.id, `${P.renders}/${making.id}/${P.cancel}`), json('POST')))} /></Split>
          <Txt kind="muted">{L('You can leave this page. We will send you a notification when it is ready.', 'आप यह पेज छोड़ सकते हैं। तैयार होने पर सूचना मिलेगी।')}</Txt>
        </Box>
      )}
      {!making && latestRender?.status === 'FAILED' && <TopNote tone="bad" text={latestRender.errorMessage ?? L('This could not be made. No credit was used.', 'यह नहीं बन सका। कोई क्रेडिट नहीं लगा।')} />}
      {!making && result && <Result key={result.id} r={result} format={settings.format} L={L} busy={busy} caption={project?.caption ?? null}
        onAnother={() => create(true)} canCreate={canCreate}
        onSay={setSay} onShared={() => void apiFetch(projectPath(salonId, project!.id, P.shared), json('POST')).catch(() => undefined)} onProblem={problem} />}

      <Box>
        <Split><Txt kind="h2">{L('Photos & videos', 'फ़ोटो और वीडियो')}</Txt><Txt kind="muted">{media.length}/{AI_STUDIO_LIMITS.maxMediaPerProject}</Txt></Split>
        {pair && <Txt kind="muted">{L('Add one photo from before and one from after. Tap a photo to change which it is.', 'एक पहले का और एक बाद का फ़ोटो जोड़ें। बदलने के लिए फ़ोटो पर टैप करें।')}</Txt>}
        {!!media.length && <View style={s.grid}>{media.map((m, i) => <Thumb key={m.id} m={m} n={i + 1} up={uploads.get(m.id)} L={L} onPress={() => setPicked(m.id)} />)}</View>}
        {pair && <Row><Btn label={L('+ Before', '+ पहले')} disabled={busy} onPress={() => choose('library', 'BEFORE')} /><Btn label={L('+ After', '+ बाद में')} disabled={busy} onPress={() => choose('library', 'AFTER')} /></Row>}
        <Row>
          <Btn kind={media.length ? 'ghost' : 'primary'} label={L('🖼️ Choose from phone', '🖼️ फ़ोन से चुनें')} disabled={busy} onPress={() => choose('library')} />
          <Btn label={L('📷 Take photo', '📷 फ़ोटो लें')} disabled={busy} onPress={() => choose('photo')} />
          <Btn label={L('🎥 Record video', '🎥 वीडियो रिकॉर्ड करें')} disabled={busy} onPress={() => choose('video')} />
        </Row>
        <Txt kind="muted">{L(`Photos up to ${AI_STUDIO_LIMITS.maxPhotoBytes / 1048576} MB, videos up to ${AI_STUDIO_LIMITS.maxVideoBytes / 1048576} MB. Hold the phone upright for the best result.`, `फ़ोटो ${AI_STUDIO_LIMITS.maxPhotoBytes / 1048576} MB, वीडियो ${AI_STUDIO_LIMITS.maxVideoBytes / 1048576} MB तक। अच्छे नतीजे के लिए फ़ोन सीधा रखें।`)}</Txt>
      </Box>

      <Box>
        <Txt kind="h2">{L('Look', 'अंदाज़')}</Txt>
        <Tabs label={L('Kind', 'प्रकार')} value={settings.kind} onChange={(kind) => set({ kind })} tabs={[{ id: 'REEL', label: L('Video reel', 'वीडियो रील') }, { id: 'POST', label: L('Picture post', 'फ़ोटो पोस्ट') }]} />
        <Tabs label={L('Style', 'स्टाइल')} value={settings.style} onChange={(style) => set({ style })} tabs={AI_STUDIO_STYLES.map((x) => ({ id: x, label: L(...STYLE_WORDS[x]) }))} />
        <Select label={L('Template', 'टेम्पलेट')} value={settings.templateId ?? ''} onChange={(t) => set({ templateId: t || null })} options={[{ id: '', label: L('Let FastQue choose', 'FastQue चुने') }, ...(overview?.templates ?? []).map((t) => ({ id: t.id, label: L(t.name, t.nameHi) }))]} />
        {!isPost && <Tabs label={L('Length', 'लंबाई')} value={String(settings.durationSec ?? 'auto')} onChange={(v) => set({ durationSec: v === 'auto' ? null : (Number(v) as AiStudioSettings['durationSec']) })} tabs={[{ id: 'auto', label: L('Auto length', 'अपने आप') }, ...AI_STUDIO_DURATIONS.map((d) => ({ id: String(d), label: L(`${d} sec`, `${d} सेकंड`) }))]} />}
        <Tabs label={L('Shape', 'आकार')} value={settings.format} onChange={(format) => set({ format })} tabs={AI_STUDIO_FORMATS.map((f) => ({ id: f, label: `${f} ${f === '9:16' ? L('Reel', 'रील') : f === '4:5' ? L('Feed', 'फ़ीड') : L('Square', 'चौकोर')}` }))} />
        <Tabs label={L('Language of the words', 'शब्दों की भाषा')} value={settings.language} onChange={(language) => set({ language })} tabs={AI_STUDIO_LANGUAGES.map((l) => ({ id: l, label: LANGUAGE_WORDS[l] }))} />
      </Box>

      <Expand label={L('Text, offer, music and more', 'शब्द, ऑफ़र, संगीत और बाकी')}>
        <Row><Btn label={L('↶ Undo', '↶ वापस')} disabled={!history.past.length} onPress={() => setHistory(undo)} /><Btn label={L('↷ Redo', '↷ फिर से')} disabled={!history.next.length} onPress={() => setHistory(redo)} /></Row>
        <Details settings={settings} set={set} overview={overview} L={L} isPost={isPost} />
      </Expand>

      <Box>
        <Check checked={consent} onChange={setConsent} label={L('Everyone shown has agreed to be in my salon’s marketing.', 'इसमें दिखने वाले सभी लोगों ने मेरे सैलून के प्रचार में आने की सहमति दी है।')} />
        <Btn kind="primary" label={result ? (isPost ? L('✨ Update post', '✨ पोस्ट फिर बनाएँ') : L('✨ Update video', '✨ वीडियो फिर बनाएँ')) : L('✨ Create with AI', '✨ AI से बनाएँ')} disabled={!canCreate || !!making} onPress={() => create()} />
        {why && !making && <Txt kind="muted">{why}</Txt>}
        {overview && <Txt kind="muted">{L(`Uses 1 credit. You have ${overview.credits.totalLeft}.`, `1 क्रेडिट लगेगा। आपके पास ${overview.credits.totalLeft} हैं।`)}</Txt>}
      </Box>

      {project && <Caption key={`c${project.id}`} salonId={salonId} project={project} language={settings.language} L={L} onSay={setSay} onProblem={problem} onSaved={(caption) => setProject((p) => (p ? { ...p, caption } : p))} />}
      {project && (
        <Box>
          <Title start={project.title} L={L} onSave={(title) => void patch({ title })} />
          <DateField label={L('Planned day', 'पोस्ट करने की तारीख')} optional min={istToday()} value={project.plannedFor ?? ''} onChange={(d) => void patch({ plannedFor: d || null })} />
          <Btn kind="danger" label={L('Delete project', 'प्रोजेक्ट हटाएँ')} disabled={busy} onPress={() => confirmAction(L('Delete this project with its photos and videos? This cannot be undone.', 'इस प्रोजेक्ट को फ़ोटो और वीडियो के साथ हटाएँ? यह वापस नहीं आएगा।'), () => void run(async () => { media.forEach((m) => forgetUpload(m.id)); await apiFetch(projectPath(salonId, project.id), json('DELETE')); saved.current = latest.current; navigation.goBack(); }, false), L('Delete', 'हटाएँ'), L('Keep', 'रखें'))} />
        </Box>
      )}

      <PageSheet visible={!!selected} title={selected ? L(`Number ${media.indexOf(selected) + 1}`, `नंबर ${media.indexOf(selected) + 1}`) : ''} onClose={() => setPicked(null)}>
        {selected && project && <MediaEditor m={selected} L={L} busy={busy} index={media.indexOf(selected)} count={media.length} up={uploads.get(selected.id)}
          onMove={(by) => void patch({ mediaOrder: moveItem(media.map((x) => x.id), selected.id, by) })}
          onChange={(body) => void run(() => apiFetch(projectPath(salonId, project.id, `${P.media}/${selected.id}`), json('PATCH', body)))}
          onRetry={() => void retryUpload(salonId, project.id, selected)}
          onReplace={() => replace(selected)}
          onRemove={() => { setPicked(null); void run(async () => { forgetUpload(selected.id); await apiFetch(projectPath(salonId, project.id, `${P.media}/${selected.id}`), json('DELETE')); }); }} />}
      </PageSheet>
    </Screen>
  );
}

function statusOf(m: AiStudioMediaDto, up: UploadState | undefined, L: L): { text: string; bad?: boolean } | null {
  if (m.status === 'UPLOADING') {
    if (up?.problem === 'GONE') return { text: L('Add it again', 'फिर से जोड़ें'), bad: true };
    if (up?.problem === 'FAILED') return { text: L('Not uploaded', 'अपलोड नहीं हुआ'), bad: true };
    if (up?.problem === 'WAITING') return { text: L('Waiting for internet', 'इंटरनेट का इंतज़ार') };
    return { text: `${Math.floor(((up?.sent ?? m.receivedBytes) / m.sizeBytes) * 100)}%` };
  }
  if (m.status === 'QUEUED' || m.status === 'PROCESSING') return { text: L('Getting ready…', 'तैयार हो रहा है…') };
  if (m.status === 'FAILED') return { text: L('Cannot be used', 'नहीं चलेगा'), bad: true };
  return m.notes[0] && !m.pinned ? { text: L(...NOTE_WORDS[m.notes[0]]), bad: true } : null;
}

function Thumb({ m, n, up, L, onPress }: { m: AiStudioMediaDto; n: number; up?: UploadState; L: L; onPress: () => void }) {
  const status = statusOf(m, up, L);
  const kind = m.kind === 'VIDEO' ? L('Video', 'वीडियो') : L('Photo', 'फ़ोटो');
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${kind} ${n}${status ? `, ${status.text}` : ''}`} style={s.cell}>
      <SafeImage url={studioFile(m.thumbUrl)} alt={`${kind} ${n}`} style={s.thumb} />
      <Row style={s.tags}>
        <Chip text={`${n}${m.kind === 'VIDEO' ? ' ▶' : ''}`} />
        {m.role !== 'NONE' && <Chip tone="ok" text={m.role === 'BEFORE' ? L('Before', 'पहले') : L('After', 'बाद में')} />}
      </Row>
      {status && <Chip tone={status.bad ? 'hot' : 'plain'} text={status.text} />}
    </Pressable>
  );
}

function MediaEditor({ m, L, busy, index, count, up, onMove, onChange, onRetry, onReplace, onRemove }: { m: AiStudioMediaDto; L: L; busy: boolean; index: number; count: number; up?: UploadState; onMove: (by: -1 | 1) => void; onChange: (b: object) => void; onRetry: () => void; onReplace: () => void; onRemove: () => void }) {
  const [box, setBox] = useState({ w: 1, h: 1 });
  const ratio = m.width && m.height ? m.width / m.height : 3 / 4;
  const status = statusOf(m, up, L);
  const focus = (e: GestureResponderEvent) => {
    const { locationX, locationY } = e.nativeEvent;
    onChange({ focus: { x: Math.min(1, Math.max(0, locationX / box.w)), y: Math.min(1, Math.max(0, locationY / box.h)) } });
  };
  return (
    <>
      {status && <Txt kind="strong">{status.text}</Txt>}
      {m.errorMessage && <Txt>{m.errorMessage}</Txt>}
      {m.thumbUrl && (
        <Field label={L('Tap the part that must stay in the picture', 'जो हिस्सा दिखना ज़रूरी है उस पर टैप करें')}>
          <Pressable onPress={focus} disabled={busy} accessibilityRole="imagebutton" accessibilityLabel={L('Choose the middle of the picture', 'तस्वीर का बीच चुनें')} style={[s.big, { aspectRatio: ratio }]} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
            <View pointerEvents="none" style={StyleSheet.absoluteFill}><SafeImage url={studioFile(m.thumbUrl)} alt={m.name} style={StyleSheet.absoluteFill} />
              {m.focus && <View style={[s.dot, { left: m.focus.x * box.w - 14, top: m.focus.y * box.h - 14 }]} />}</View>
          </Pressable>
          {m.focus && <Btn label={L('Choose automatically', 'अपने आप चुनें')} disabled={busy} onPress={() => onChange({ focus: null })} />}
        </Field>
      )}
      <Field label={L('Order', 'क्रम')}><Row><Btn label={L('◀ Earlier', '◀ पहले')} disabled={busy || index === 0} onPress={() => onMove(-1)} /><Btn label={L('Later ▶', 'बाद में ▶')} disabled={busy || index === count - 1} onPress={() => onMove(1)} /></Row></Field>
      <Field label={L('Before or after?', 'पहले का या बाद का?')}><Tabs label={L('Before or after?', 'पहले का या बाद का?')} value={m.role} onChange={(role) => onChange({ role })} tabs={[{ id: 'NONE', label: L('Neither', 'कोई नहीं') }, { id: 'BEFORE', label: L('Before', 'पहले') }, { id: 'AFTER', label: L('After', 'बाद में') }]} /></Field>
      {(m.notes.length > 0 || m.pinned) && <Check label={L('Use it anyway', 'फिर भी इस्तेमाल करें')} checked={m.pinned} onChange={(pinned) => onChange({ pinned })} />}
      <Row>
        {up?.problem === 'FAILED' && <Btn kind="primary" label={L('Try again', 'फिर कोशिश करें')} onPress={onRetry} />}
        <Btn label={L('Replace', 'बदलें')} disabled={busy} onPress={onReplace} /><Btn kind="danger" label={L('Remove', 'हटाएँ')} disabled={busy} onPress={onRemove} />
      </Row>
    </>
  );
}

function Details({ settings, set, overview, L, isPost }: { settings: AiStudioSettings; set: (p: Partial<AiStudioSettings>) => void; overview: AiStudioOverviewDto | null; L: L; isPost: boolean }) {
  const own = L('Leave empty to use the template’s words', 'खाली छोड़ें तो टेम्पलेट के शब्द आएँगे');
  return (
    <>
      <Box>
        <Input label={L('Title', 'शीर्षक')} value={settings.title} onChange={(title) => set({ title })} max={60} hint={own} />
        <Input label={L('Second line', 'दूसरी लाइन')} value={settings.subtitle} onChange={(subtitle) => set({ subtitle })} max={80} />
        <Select label={L('Service', 'सेवा')} value={settings.serviceId ?? ''} onChange={(x) => set({ serviceId: x || null })} options={[{ id: '', label: L('None', 'कोई नहीं') }, ...(overview?.services ?? []).map((x) => ({ id: x.id, label: x.name }))]} />
        <Input label={L('Offer', 'ऑफ़र')} value={settings.offerText} onChange={(offerText) => set({ offerText })} max={60} hint={L('Shown exactly as you type it. Leave empty for no offer.', 'जैसा लिखेंगे वैसा ही दिखेगा। ऑफ़र न हो तो खाली छोड़ें।')} />
        {!!overview?.offers.length && <Row>{overview.offers.map((o) => <Btn key={o.id} label={o.text} onPress={() => set({ offerText: o.text })} />)}</Row>}
        <Input label={L('Closing words', 'आख़िरी शब्द')} value={settings.cta} onChange={(cta) => set({ cta })} max={40} placeholder={L('Book your visit', 'अपना समय बुक करें')} />
      </Box>
      {!isPost && (
        <Box>
          <Select label={L('Music', 'संगीत')} value={settings.musicId} onChange={(musicId) => set({ musicId })} options={[{ id: 'AUTO', label: L('Match the style', 'स्टाइल के हिसाब से') }, { id: 'NONE', label: L('No music', 'संगीत नहीं') }, ...(overview?.tracks ?? []).map((t) => ({ id: t.id, label: `${t.name} · ${t.mood}` }))]} />
          {settings.musicId !== 'NONE' && <Field label={L(`Music volume: ${settings.musicVolume}%`, `संगीत की आवाज़: ${settings.musicVolume}%`)}><Row><Btn label="−" a11y={L('Quieter', 'धीमा')} disabled={settings.musicVolume <= 10} onPress={() => set({ musicVolume: Math.max(10, settings.musicVolume - 10) })} /><Btn label="+" a11y={L('Louder', 'तेज़')} disabled={settings.musicVolume >= 100} onPress={() => set({ musicVolume: Math.min(100, settings.musicVolume + 10) })} /></Row></Field>}
          <Check label={L('Keep the sound of my videos', 'मेरे वीडियो की आवाज़ रखें')} checked={settings.keepAudio} onChange={(keepAudio) => set({ keepAudio })} />
          <Txt kind="muted">{L('This music was made for FastQue, so you may use it in your posts.', 'यह संगीत FastQue के लिए बनाया गया है, इसलिए आप इसे अपनी पोस्ट में इस्तेमाल कर सकते हैं।')}</Txt>
        </Box>
      )}
      <Box>
        <Colours label={L('Colour', 'रंग')} value={settings.accentColor} onChange={(accentColor) => set({ accentColor })} auto={L('Automatic', 'अपने आप')} />
        <Check label={L('Show my logo', 'मेरा लोगो दिखाएँ')} checked={settings.showLogo} onChange={(showLogo) => set({ showLogo })} />
        <Check label={L('Show phone and address', 'फ़ोन और पता दिखाएँ')} checked={settings.showContact} onChange={(showContact) => set({ showContact })} />
        <Check label={L('Show a booking QR code', 'बुकिंग का QR कोड दिखाएँ')} checked={settings.showQr} onChange={(showQr) => set({ showQr })} />
        <Check label={L('Show “Booked with FastQue”', 'FastQue का नाम दिखाएँ')} checked={settings.showFastQue} onChange={(showFastQue) => set({ showFastQue })} />
        <Check label={L('Smaller file (720p)', 'छोटी फ़ाइल (720p)')} checked={settings.quality === '720p'} onChange={(small) => set({ quality: small ? '720p' : '1080p' })} />
      </Box>
    </>
  );
}

function Player({ uri, ratio, label }: { uri: string; ratio: number; label: string }) {
  const player = useVideoPlayer(uri);
  return <VideoView player={player} nativeControls contentFit="contain" style={[s.video, { aspectRatio: ratio }]} accessibilityLabel={label} />;
}

function Result({ r, format, L, busy, caption, canCreate, onAnother, onSay, onShared, onProblem }: { r: AiStudioRenderDto; format: AiStudioFormat; L: L; busy: boolean; caption: string | null; canCreate: boolean; onAnother: () => void; onSay: (s: Say) => void; onShared: () => void; onProblem: (e: unknown) => void }) {
  const [sharing, setSharing] = useState(false);
  // Links change every hour; the one this player started with stays, so the video does not jump back.
  const [video] = useState(() => studioFile(r.videoUrl));
  const ratio = r.width && r.height ? r.width / r.height : RATIO[format];
  const post = r.kind === 'POST';
  const open = (path: string | null) => { const u = studioFile(path); if (u) void Linking.openURL(u).catch(onProblem); };
  const share = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      if (caption) Clipboard.setString(caption);
      if (await shareRender(r)) { onShared(); if (caption) onSay({ tone: 'good', text: L('Your caption is copied. Paste it into your post.', 'आपका कैप्शन कॉपी हो गया है। उसे पोस्ट में पेस्ट करें।') }); } else open(r.downloadUrl);
    } catch (e) { onProblem(e); } finally { setSharing(false); }
  };
  return (
    <Box>
      <Txt kind="h2">{post ? L('Your post is ready', 'आपकी पोस्ट तैयार है') : L('Your video is ready', 'आपका वीडियो तैयार है')}</Txt>
      {video ? <Player uri={video} ratio={ratio} label={L('Your finished video', 'आपका तैयार वीडियो')} /> : <SafeImage url={studioFile(r.coverUrl)} alt={L('Your finished post', 'आपकी तैयार पोस्ट')} style={[s.video, { aspectRatio: ratio }]} />}
      {r.notes.map((n) => RENDER_NOTE_WORDS[n] && <Txt key={n} kind="muted">{L(...RENDER_NOTE_WORDS[n])}</Txt>)}
      <Btn kind="primary" label={sharing ? L('Preparing…', 'तैयार हो रहा है…') : L('Share to Instagram, Facebook, WhatsApp…', 'Instagram, Facebook, WhatsApp पर शेयर करें…')} disabled={sharing} onPress={() => void share()} />
      <Row>
        <Btn label={L('Save to phone', 'फ़ोन में सेव करें')} onPress={() => open(r.downloadUrl)} />
        {!post && <Btn label={L('Cover picture', 'कवर फ़ोटो')} onPress={() => open(r.coverUrl)} />}
        <Btn label={L('Make another version', 'दूसरा रूप बनाएँ')} disabled={busy || !canCreate} onPress={onAnother} />
      </Row>
      <Txt kind="muted">{L('Watch it before you share. You decide what is posted; FastQue never posts for you.', 'शेयर करने से पहले देख लें। क्या पोस्ट हो यह आप तय करते हैं; FastQue अपने आप पोस्ट नहीं करता।')}</Txt>
    </Box>
  );
}

function Caption({ salonId, project, language, L, onSay, onProblem, onSaved }: { salonId: string; project: AiStudioProjectDto; language: AiStudioLanguage; L: L; onSay: (s: Say) => void; onProblem: (e: unknown) => void; onSaved: (c: string) => void }) {
  const [text, setText] = useState(project.caption ?? '');
  const [goal, setGoal] = useState<AiStudioCaptionGoal>(project.settings.style === 'TRANSFORMATION' ? 'TRANSFORMATION' : 'SHOWCASE');
  const [n, setN] = useState(0);
  const [busy, setBusy] = useState(false);
  const save = async (value: string) => { if (value === (project.caption ?? '')) return; await apiFetch(projectPath(salonId, project.id), json('PATCH', { caption: value })); onSaved(value); };
  const write = async () => {
    setBusy(true);
    try {
      const c = await apiFetch<AiStudioCaptionDto>(projectPath(salonId, project.id, P.captions), json('POST', { goal, language, variation: n }));
      const value = `${c.caption}\n\n${c.hashtags.join(' ')}`;
      setText(value); setN(n + 1);
      await save(value);
    } catch (e) { onProblem(e); } finally { setBusy(false); }
  };
  return (
    <Box>
      <Txt kind="h2">{L('Caption & hashtags', 'कैप्शन और हैशटैग')}</Txt>
      <Tabs label={L('Caption about', 'कैप्शन किस बारे में')} value={goal} onChange={(g) => { setGoal(g); setN(0); }} tabs={AI_STUDIO_CAPTION_GOALS.map((g) => ({ id: g, label: L(...GOAL_WORDS[g]) }))} />
      <Btn label={busy ? L('Writing…', 'लिखा जा रहा है…') : text ? L('Write another one', 'दूसरा लिखें') : L('Write a caption', 'कैप्शन लिखें')} disabled={busy} onPress={() => void write()} />
      {!!text && <Input multiline label={L('Your caption (you can change it)', 'आपका कैप्शन (आप बदल सकते हैं)')} value={text} onChange={setText} max={2200} onBlur={() => void save(text).catch(onProblem)} />}
      {!!text && <Row><Btn label={L('Copy caption', 'कैप्शन कॉपी करें')} onPress={() => { Clipboard.setString(text); void save(text).catch(onProblem); onSay({ tone: 'good', text: L('Caption copied.', 'कैप्शन कॉपी हो गया।') }); }} /></Row>}
    </Box>
  );
}

function Title({ start, L, onSave }: { start: string; L: L; onSave: (t: string) => void }) {
  const [v, setV] = useState(start);
  return <Input label={L('Project name (only you see it)', 'प्रोजेक्ट का नाम (सिर्फ़ आपको दिखता है)')} value={v} onChange={setV} max={80} onBlur={() => { if (v.trim() !== start) onSave(v.trim()); }} />;
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  cell: { width: '31%', gap: space[1] },
  thumb: { width: '100%', aspectRatio: 3 / 4, borderRadius: radius.sm },
  tags: { gap: space[1] },
  big: { width: '100%', maxHeight: 460, alignSelf: 'center', borderRadius: radius.md, overflow: 'hidden' },
  dot: { position: 'absolute', width: 28, height: 28, borderRadius: 14, borderWidth: 3, borderColor: '#fff', backgroundColor: '#E62E2E99' },
  video: { width: '100%', maxHeight: 560, alignSelf: 'center', borderRadius: radius.md, backgroundColor: '#000', overflow: 'hidden' },
  track: { height: 10, borderRadius: 5, backgroundColor: '#8883', overflow: 'hidden' },
  fill: { height: 10, borderRadius: 5, backgroundColor: '#E62E2E' },
});
