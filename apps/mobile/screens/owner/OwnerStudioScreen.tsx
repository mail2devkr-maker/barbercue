import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AiStudioOverviewDto, AiStudioProjectSummaryDto, AiStudioSettings } from '@barbercue/shared';
import { AI_STUDIO_LIMITS, AI_STUDIO_PATHS } from '@barbercue/shared';
import { apiFetch } from '../../lib/api';
import { json, projectPath, studioError, studioFile, studioPath } from '../../lib/ai-studio';
import { useSalon } from '../../lib/salon-context';
import { radius, space } from '../../lib/theme';
import { EmptyState, SafeImage, Screen } from '../../components/ui';
import { base, Box, Btn, Chip, confirmAction, dayText, Loading, NoteHost, Row, Split, Tabs, TopNote, Txt } from '../../components/owner/kit';
import { BrandKit } from '../../components/owner/studio/BrandKit';
import { pickFiles, pickProblem, type Source } from '../../components/owner/studio/pick';
import { useL, type L } from '../../components/owner/studio/words';
import type { PickedFile } from '../../lib/ai-studio';
import type { OwnerShopStackParamList } from '../../navigation/OwnerShopStack';

type Props = NativeStackScreenProps<OwnerShopStackParamList, 'OwnerStudio'>;
type Tab = 'create' | 'mine' | 'calendar' | 'brand';

/** AI Marketing Studio: everything starts here. The editing itself happens on OwnerStudioProjectScreen. */
export default function OwnerStudioScreen({ navigation }: Props) {
  const { selectedSalonId } = useSalon();
  const { L } = useL();
  if (!selectedSalonId) return <Screen edges={['bottom']} contentStyle={base.page}><EmptyState title={L('Select a shop', 'दुकान चुनें')} /></Screen>;
  return <NoteHost><Studio key={selectedSalonId} salonId={selectedSalonId} navigation={navigation} /></NoteHost>;
}

function Studio({ salonId, navigation }: { salonId: string; navigation: Props['navigation'] }) {
  const { hi, L } = useL();
  const [tab, setTab] = useState<Tab>('create');
  const [data, setData] = useState<AiStudioOverviewDto | null>(null);
  const [mine, setMine] = useState<AiStudioProjectSummaryDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const picking = useRef(false);

  const load = useCallback(async () => {
    try {
      const o = await apiFetch<AiStudioOverviewDto>(studioPath(salonId));
      setData(o);
      if (o.enabled) setMine(await apiFetch<AiStudioProjectSummaryDto[]>(studioPath(salonId, AI_STUDIO_PATHS.projects)));
      setError(null);
    } catch (e) { setError(studioError(e, hi)); }
  }, [salonId, hi]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const open = (settings?: Partial<AiStudioSettings>, files?: PickedFile[], plannedFor?: string) => navigation.navigate('OwnerStudioProject', { settings, files, plannedFor });
  /** Choosing comes first, so changing your mind leaves no empty project behind. */
  const start = async (from: Source, settings?: Partial<AiStudioSettings>) => {
    if (picking.current) return;
    picking.current = true;
    setError(null);
    try {
      const files = await pickFiles(from, from === 'library' ? AI_STUDIO_LIMITS.maxMediaPerProject : 1);
      if (files.length) open(settings, files);
    } catch (e) { setError(pickProblem(e, L) ?? studioError(e, hi)); } finally { picking.current = false; }
  };
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); await load(); } catch (e) { setError(studioError(e, hi)); } };

  const off = data && !data.enabled;
  return (
    <Screen scroll edges={['bottom']} contentStyle={base.page} topKey={tab} refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }}>
      <TopNote text={error} tone="bad" />
      {!data && !error && <Loading />}
      {off && <EmptyState title={L('AI Marketing Studio is not switched on for your shop yet.', 'AI मार्केटिंग स्टूडियो अभी आपकी दुकान के लिए चालू नहीं है।')} />}
      {data?.enabled && (
        <>
          <Tabs<Tab> label={L('Studio sections', 'स्टूडियो के हिस्से')} value={tab} onChange={setTab} tabs={[
            { id: 'create', label: L('Create', 'बनाएँ') }, { id: 'mine', label: L('My Creations', 'मेरे वीडियो'), count: mine?.length }, { id: 'calendar', label: L('Content Calendar', 'कैलेंडर') }, { id: 'brand', label: L('Brand Kit', 'ब्रांड किट') },
          ]} />
          {tab === 'create' && <Create data={data} L={L} hi={hi} open={open} start={(f, s) => void start(f, s)} />}
          {tab === 'mine' && (mine === null ? <Loading /> : (
            <Creations items={mine} L={L} hi={hi}
              onOpen={(p) => navigation.navigate('OwnerStudioProject', { projectId: p.id })}
              onFavorite={(p) => void act(() => apiFetch(projectPath(salonId, p.id), json('PATCH', { isFavorite: !p.isFavorite })))}
              onCopy={(p) => void act(() => apiFetch(projectPath(salonId, p.id, AI_STUDIO_PATHS.duplicate), json('POST')))}
              onDelete={(p) => confirmAction(L('Delete this project with its photos and videos? This cannot be undone.', 'इस प्रोजेक्ट को फ़ोटो और वीडियो के साथ हटाएँ? यह वापस नहीं आएगा।'), () => void act(() => apiFetch(projectPath(salonId, p.id), json('DELETE'))), L('Delete', 'हटाएँ'), L('Keep', 'रखें'))}
            />
          ))}
          {tab === 'calendar' && <Calendar data={data} mine={mine ?? []} L={L} hi={hi} onOpen={(id) => navigation.navigate('OwnerStudioProject', { projectId: id })} onIdea={(templateId, date) => open({ templateId }, undefined, date)} />}
          {tab === 'brand' && <BrandKit salonId={salonId} brand={data.brand} onChange={(brand) => setData({ ...data, brand })} />}
        </>
      )}
    </Screen>
  );
}

function Tile({ icon, title, text, onPress, wide }: { icon: string; title: string; text: string; onPress: () => void; wide?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title} style={[s.tile, wide && s.wide]}>
      <Box style={s.fill}><Text style={s.icon}>{icon}</Text><Txt kind="strong">{title}</Txt><Txt kind="muted">{text}</Txt></Box>
    </Pressable>
  );
}

function Create({ data, L, hi, open, start }: { data: AiStudioOverviewDto; L: L; hi: boolean; open: (s?: Partial<AiStudioSettings>) => void; start: (f: Source, s?: Partial<AiStudioSettings>) => void }) {
  const [all, setAll] = useState(false);
  const { credits } = data;
  return (
    <>
      {!data.ready && <TopNote tone="info" text={L('Videos cannot be made right now. You can still add photos and prepare your project.', 'अभी वीडियो नहीं बन सकते। आप फ़ोटो जोड़कर तैयारी कर सकते हैं।')} />}
      <Box>
        <Txt kind="h1">{L('Turn your work into a reel', 'अपने काम का रील बनाएँ')}</Txt>
        <Txt>{L('Add photos or clips. FastQue picks the best parts, adds music and your salon’s name, and gives you a video to share.', 'फ़ोटो या वीडियो जोड़ें। FastQue सबसे अच्छे हिस्से चुनकर, संगीत और आपके सैलून का नाम लगाकर वीडियो तैयार करता है।')}</Txt>
        <Btn kind="primary" label={L('✨ Create AI Reel', '✨ AI रील बनाएँ')} onPress={() => open()} />
        <Txt kind="muted">{L(`${credits.totalLeft} credits left. ${credits.freeMonthly} free every month. One finished video or post uses one.`, `${credits.totalLeft} क्रेडिट बचे हैं। हर महीने ${credits.freeMonthly} मुफ़्त। एक तैयार वीडियो या पोस्ट पर एक क्रेडिट लगता है।`)}</Txt>
      </Box>
      <View style={s.grid}>
        <Tile icon="🎥" title={L('Record Video', 'वीडियो रिकॉर्ड करें')} text={L('Film a haircut now', 'अभी काम का वीडियो बनाएँ')} onPress={() => start('video')} />
        <Tile icon="📷" title={L('Take Photos', 'फ़ोटो लें')} text={L('Use your camera', 'कैमरे से')} onPress={() => start('photo')} />
        <Tile icon="🖼️" title={L('Upload Photos & Videos', 'फ़ोटो और वीडियो चुनें')} text={L('From your phone', 'अपने फ़ोन से')} onPress={() => start('library')} />
        <Tile icon="🌓" title={L('Before & After', 'पहले और बाद')} text={L('Show the change', 'बदलाव दिखाएँ')} onPress={() => open({ style: 'TRANSFORMATION' })} />
        <Tile wide icon="📣" title={L('Create Promotional Post', 'प्रचार पोस्ट बनाएँ')} text={L('One picture with your offer or news', 'आपके ऑफ़र या खबर की एक तस्वीर')} onPress={() => open({ kind: 'POST', format: '4:5', style: 'PROMOTIONAL' })} />
      </View>
      <Txt kind="h2">{L('Ready-Made Templates', 'तैयार टेम्पलेट')}</Txt>
      <View style={s.grid}>
        {(all ? data.templates : data.templates.slice(0, 6)).map((t) => (
          <Pressable key={t.id} onPress={() => open({ templateId: t.id })} accessibilityRole="button" accessibilityLabel={hi ? t.nameHi : t.name} style={[s.template, { backgroundColor: t.background, borderColor: t.accent }]}>
            <View style={[s.bar, { backgroundColor: t.accent }]} />
            {/* Dark or light words, whichever can be read on the template's own colour. */}
            <Text style={[s.templateText, { color: isLight(t.background) ? '#141414' : '#FFFFFF' }]}>{hi ? L('', t.nameHi) : t.name}</Text>
          </Pressable>
        ))}
      </View>
      {data.templates.length > 6 && <Btn label={all ? L('Show fewer', 'कम दिखाएँ') : L(`Show all ${data.templates.length}`, `सभी ${data.templates.length} देखें`)} onPress={() => setAll(!all)} />}
    </>
  );
}
export function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150;
}

function Creations({ items, L, hi, onOpen, onFavorite, onCopy, onDelete }: { items: AiStudioProjectSummaryDto[]; L: L; hi: boolean; onOpen: (p: AiStudioProjectSummaryDto) => void; onFavorite: (p: AiStudioProjectSummaryDto) => void; onCopy: (p: AiStudioProjectSummaryDto) => void; onDelete: (p: AiStudioProjectSummaryDto) => void }) {
  const [only, setOnly] = useState<'all' | 'done' | 'draft' | 'fav'>('all');
  const shown = items.filter((p) => only === 'all' || (only === 'fav' ? p.isFavorite : (p.latestRender?.status === 'SUCCEEDED') === (only === 'done')));
  return (
    <>
      <Tabs label={L('Show', 'दिखाएँ')} value={only} onChange={setOnly} tabs={[{ id: 'all', label: L('All', 'सभी') }, { id: 'done', label: L('Finished', 'तैयार') }, { id: 'draft', label: L('Drafts', 'अधूरे') }, { id: 'fav', label: L('★ Saved', '★ पसंदीदा') }]} />
      {!shown.length && <Txt kind="muted">{L('Nothing here yet.', 'यहाँ अभी कुछ नहीं है।')}</Txt>}
      {shown.map((p) => {
        const r = p.latestRender;
        const status = r?.status === 'SUCCEEDED' ? L('Finished', 'तैयार') : r?.status === 'QUEUED' || r?.status === 'RUNNING' ? L('Being made', 'बन रहा है') : L('Draft', 'अधूरा');
        const name = p.title || L('Untitled', 'बिना नाम');
        return (
          <Box key={p.id}>
            <Pressable onPress={() => onOpen(p)} accessibilityRole="button" accessibilityLabel={L(`Open ${name}`, `${name} खोलें`)} style={s.item}>
              <SafeImage url={studioFile(r?.coverUrl ?? p.thumbUrl)} alt={name} style={s.thumb} />
              <View style={[base.grow, s.gap]}>
                <Txt kind="strong" lines={2}>{name}</Txt>
                <Row><Chip text={status} tone={r?.status === 'SUCCEEDED' ? 'ok' : 'plain'} />{p.sharedAt && <Chip text={L('Shared', 'शेयर किया')} />}</Row>
                <Txt kind="muted">{dayText(p.updatedAt.slice(0, 10), hi)}{p.plannedFor ? ` · ${L('planned for', 'तारीख')} ${dayText(p.plannedFor, hi)}` : ''}</Txt>
              </View>
            </Pressable>
            <Row>
              <Btn label={p.isFavorite ? L('★ Saved', '★ पसंदीदा') : L('☆ Save', '☆ पसंद करें')} a11y={L(`Save ${name}`, `${name} पसंद करें`)} onPress={() => onFavorite(p)} />
              <Btn label={L('Copy', 'कॉपी')} a11y={L(`Copy ${name}`, `${name} कॉपी करें`)} onPress={() => onCopy(p)} />
              <Btn label={L('Delete', 'हटाएँ')} a11y={L(`Delete ${name}`, `${name} हटाएँ`)} kind="danger" onPress={() => onDelete(p)} />
            </Row>
          </Box>
        );
      })}
    </>
  );
}

function Calendar({ data, mine, L, hi, onOpen, onIdea }: { data: AiStudioOverviewDto; mine: AiStudioProjectSummaryDto[]; L: L; hi: boolean; onOpen: (id: string) => void; onIdea: (templateId: string, date: string) => void }) {
  const planned = mine.filter((p) => p.plannedFor).sort((a, b) => a.plannedFor!.localeCompare(b.plannedFor!));
  return (
    <>
      <Txt kind="muted">{L('FastQue does not post for you. On the day, open the project and share it from your phone.', 'FastQue अपने आप पोस्ट नहीं करता। उस दिन प्रोजेक्ट खोलकर अपने फ़ोन से शेयर करें।')}</Txt>
      <Txt kind="h2">{L('Planned', 'तय किए हुए')}</Txt>
      {!planned.length && <Txt kind="muted">{L('Nothing planned yet. Choose a day inside a project, or start from an idea below.', 'अभी कुछ तय नहीं है। प्रोजेक्ट में तारीख चुनें या नीचे से कोई सुझाव लें।')}</Txt>}
      {planned.map((p) => <Box key={p.id}><Split><View style={base.grow}><Txt kind="strong">{p.title || L('Untitled', 'बिना नाम')}</Txt><Txt kind="muted">{dayText(p.plannedFor!, hi)}{p.sharedAt ? ` · ${L('Shared', 'शेयर किया')}` : ''}</Txt></View><Btn label={L('Open', 'खोलें')} onPress={() => onOpen(p.id)} /></Split></Box>)}
      <Txt kind="h2">{L('Ideas for the next weeks', 'अगले हफ़्तों के सुझाव')}</Txt>
      {data.ideas.map((i) => <Box key={i.id}><Split><View style={base.grow}><Txt kind="strong">{L(i.title, i.titleHi)}</Txt><Txt kind="muted">{dayText(i.date, hi)}</Txt></View><Btn label={L('Create', 'बनाएँ')} a11y={L(`Create for ${i.title}`, `${i.titleHi} के लिए बनाएँ`)} onPress={() => onIdea(i.templateId, i.date)} /></Split></Box>)}
    </>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  tile: { flexGrow: 1, flexBasis: '45%' },
  wide: { flexBasis: '100%' },
  fill: { flex: 1, gap: space[1] },
  icon: { fontSize: 26, lineHeight: 34 },
  template: { flexGrow: 1, flexBasis: '45%', minHeight: 84, borderRadius: radius.md, borderWidth: 1, padding: space[3], justifyContent: 'space-between' },
  bar: { width: 28, height: 5, borderRadius: 3 },
  templateText: { fontWeight: '700', fontSize: 15, lineHeight: 21 },
  item: { flexDirection: 'row', gap: space[3] },
  thumb: { width: 76, height: 110, borderRadius: radius.sm },
  gap: { gap: space[1] },
});
