import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CONNECT_LANGUAGES, CONNECT_TEMPLATES, RECRUIT_STARTERS, type ConnectMessageDto } from '@barbercue/shared';
import type { OwnerShopStackParamList } from '../../navigation/OwnerShopStack';
import { ApiError, apiUploadImage, NativeUploadError } from '../../lib/api';
import { connectApi, connectErrorText, dayLabel, useConversation, whenLabel, type ConnectDetail, type Pending } from '../../lib/connect';
import { recruitApi } from '../../lib/connect-recruitment';
import { canPickPdf, pickPdf } from '../../lib/document-picker';
import { ImageUploadPreparationError, uploadImageAsset } from '../../lib/image-upload';
import { useOnlineStatus } from '../../lib/network-status';
import { useOptionalSalon } from '../../lib/salon-context';
import { font, fontSize, radius, space } from '../../lib/theme';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../lib/theme-mode';
import { Screen } from '../../components/ui';
import { FilterSheet } from '../../components/ui/FilterSheet';
import { AskReason, base, Btn, Chip, confirmAction, Expand, Input, Loading, Note, PageSheet, Row, Select, Split, Txt } from '../../components/owner/kit';
import { BookingCard, lower, MessageBubble, type ActionDto, type LocationDto, type QuoteDto, type Run, type Side } from '../../components/owner/connect/MessageBubble';
import { ContextPanel } from '../../components/owner/connect/ContextPanel';
import { RecruitCardMessage, RecruitHeader, RecruitPanel, useRecruitData } from '../../components/owner/connect/RecruitCards';

const EMOJI = ['🙂', '👍', '🙏', '😊', '😂', '❤️', '✂️', '💈', '⏰', '📍'];
const REASONS = ['SPAM', 'ABUSE', 'HARASSMENT', 'FRAUD', 'INAPPROPRIATE', 'OTHER'].map((id) => ({ id, label: id[0] + id.slice(1).toLowerCase() }));
const LANGS = CONNECT_LANGUAGES.map((l) => ({ id: l.code as string, label: l.label }));
type Complaint = { id: string; ticketNumber: number | null; status: string; resolutionDueAt: string | null };
type Item = { key: string } & ({ day: string } | { m: ConnectMessageDto } | { p: Pending });
type Props = NativeStackScreenProps<OwnerShopStackParamList, 'OwnerConnectChat'>;

/** iOS cannot open the camera, the photo list or an alert while a sheet is still closing. */
const sheetClosed = () => new Promise<void>((r) => setTimeout(r, 400));
const uploadError = (e: unknown) => (e instanceof ImageUploadPreparationError || e instanceof NativeUploadError ? e.message : connectErrorText(e));

/** One customer or job chat for the shop owner. The server decides who may read, send, block or assign. */
export default function OwnerConnectChatScreen({ route, navigation }: Props) {
  return <Chat key={route.params.conversationId} id={route.params.conversationId} side="SALON" navigation={navigation} />;
}

/** The conversation itself, used by the shop (SALON) and by its customer or job applicant (CUSTOMER). */
export function Chat({ id, side, navigation, onJob }: { id: string; side: Side; navigation: { setOptions: (o: { title?: string }) => void; goBack: () => void }; onJob?: (jobId: string) => void }) {
  const s = useThemedStyles(makeStyles);
  const { color } = useThemeTokens();
  const online = useOnlineStatus();
  const c = useConversation(id);
  const { refresh, send } = c;
  const d = c.detail;
  const path = `conversations/${id}`;
  const [text, setText] = useState('');
  const [suggested, setSuggested] = useState(false);
  const [replyTo, setReplyTo] = useState<ConnectMessageDto | null>(null);
  const [editing, setEditing] = useState<ConnectMessageDto | null>(null);
  const [banner, setBanner] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<null | 'options' | 'details' | 'attach'>(null);
  const [emoji, setEmoji] = useState(false);
  const [actions, setActions] = useState<ActionDto[]>([]);
  const [quotes, setQuotes] = useState<QuoteDto[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [places, setPlaces] = useState<LocationDto[]>([]);
  const [saved, setSaved] = useState<{ id: string; title: string; body: string }[]>([]);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [lang, setLang] = useState('en');
  const customer = side === 'CUSTOMER';
  const shop = useOptionalSalon();
  const selectedSalonId = customer ? null : shop?.selectedSalonId;

  const lastSeq = c.messages.length ? c.messages[c.messages.length - 1].seq : 0;
  const isRecruit = d?.kind === 'RECRUITMENT';
  const recruit = useRecruitData(id, !!isRecruit, lastSeq);
  const reloadRecruit = recruit.reload;
  const title = customer && d ? d.card?.salonName ?? d.title ?? 'Salon' : d?.title;
  useEffect(() => { if (title) navigation.setOptions({ title }); }, [navigation, title]);
  useEffect(() => {
    if (!selectedSalonId) return;
    let alive = true;
    void connectApi<typeof saved>(`salons/${selectedSalonId}/saved-replies`).then((r) => { if (alive) setSaved(r); }).catch(() => undefined);
    return () => { alive = false; };
  }, [selectedSalonId]);
  // Cards come from their own authorised endpoints and are read again whenever the chat changes.
  useEffect(() => {
    if (!d || d.kind === 'RECRUITMENT') return;
    let alive = true;
    const get = <T,>(what: string, put: (r: T) => void) => void connectApi<T>(`${path}/${what}`).then((r) => { if (alive) put(r); }).catch(() => undefined);
    get<ActionDto[]>('actions', setActions);
    get<QuoteDto[]>('quotations', setQuotes);
    get<Complaint[]>('complaints', setComplaints);
    if (d.flags.location) get<LocationDto[]>('location', setPlaces);
    return () => { alive = false; };
  }, [path, d, lastSeq]);

  const run = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    setBanner(null);
    try {
      await fn();
      if (ok) setBanner({ text: ok, bad: false });
      void refresh();
      void reloadRecruit();
    } catch (e) {
      setBanner({ text: uploadError(e), bad: true });
      void refresh();
    } finally {
      setBusy(false);
    }
  }, [refresh, reloadRecruit]);

  const clear = () => { setText(''); setReplyTo(null); setEditing(null); setSuggested(false); };
  const submit = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setBanner(null);
    try {
      if (editing) {
        await connectApi(`${path}/messages/${editing.id}`, 'PUT', { body });
        void refresh();
      } else await send({ body, replyToId: replyTo?.id });
      clear();
    } catch (e) {
      // The text stays in the box. If a colleague replied meanwhile, their message is shown first.
      setBanner({ text: connectErrorText(e), bad: true });
      void refresh();
    } finally {
      setBusy(false);
    }
  };
  const sendFile = (file: { uri: string; name: string; type: string }) => run(async () => {
    const up = await apiUploadImage<{ id: string }>(`connect/${path}/attachments`, file, {}, 'file');
    await send({ attachmentIds: [up.id], body: text.trim() || undefined, replyToId: replyTo?.id });
    clear();
  });
  const attachPhoto = async (camera: boolean) => {
    setSheet(null);
    await sheetClosed();
    try {
      const ok = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!ok.granted) { setBanner({ text: camera ? 'Allow camera access in your phone settings to take a photo.' : 'Allow photo access in your phone settings to choose a photo.', bad: true }); return; }
      const r = camera ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 }) : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
      const a = r.canceled ? undefined : r.assets[0];
      if (a) await uploadImageAsset(a, 'photo.jpg', sendFile);
    } catch (e) {
      setBanner({ text: e instanceof ApiError || e instanceof ImageUploadPreparationError ? uploadError(e) : 'The photo could not be opened.', bad: true });
    }
  };
  const attachPdf = async () => {
    setSheet(null);
    await sheetClosed();
    try {
      const f = await pickPdf();
      if (f) await sendFile(f);
    } catch (e) {
      setBanner({ text: e instanceof Error ? e.message : 'The file could not be opened.', bad: true });
    }
  };
  const shareLocation = () => confirmAction('Share your live location with this booking chat for 30 minutes? Only the people in this chat can see it, and you can stop at any time.', () => void run(async () => {
    const p = await Location.requestForegroundPermissionsAsync();
    if (p.status !== 'granted') throw new ApiError(400, { error: { code: 'LOCATION', message: 'Location permission was not given.' } });
    const at = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), new Promise<null>((r) => setTimeout(() => r(null), 12_000))]);
    if (!at) throw new ApiError(400, { error: { code: 'LOCATION', message: 'Your location could not be found in time. Please try again.' } });
    await connectApi(`${path}/location`, 'POST', { lat: at.coords.latitude, lng: at.coords.longitude, accuracyM: Math.round(at.coords.accuracy ?? 0), minutes: 30, consent: true });
  }, 'Location shared for 30 minutes.'), 'Share');
  const translate = (m: ConnectMessageDto) => run(async () => {
    const r = await connectApi<{ text: string | null; note: string | null }>(`${path}/messages/${m.id}/translate`, 'POST', { target: lang });
    if (!r.text) throw new ApiError(400, { error: { code: 'TRANSLATE', message: r.note ?? 'Translation is not available.' } });
    setTranslations((t) => ({ ...t, [m.id]: r.text! }));
  });

  // Newest first, because the list is drawn upside down so it always opens at the latest message.
  const { items, latest } = useMemo(() => {
    const out: Item[] = [];
    const newest: Record<string, string> = {};
    let day = '';
    for (const m of c.messages) {
      const now = dayLabel(m.createdAt);
      if (now !== day) out.push({ key: `d${m.id}`, day: now });
      day = now;
      out.push({ key: m.id, m });
      const card = (m.meta?.card as { id?: string } | undefined)?.id;
      if (m.kind === 'RECRUITMENT_CARD' && card) newest[card] = m.id;
    }
    for (const p of c.pending) out.push({ key: p.clientMessageId, p });
    return { items: out.reverse(), latest: newest };
  }, [c.messages, c.pending]);

  if (!d) return <Screen edges={['bottom']}>{c.error ? <View style={base.gap}><Note text={c.error} tone="bad" /><Btn label="Try again" onPress={() => void refresh()} /></View> : <Loading />}</Screen>;

  const readOnly = d.lifecycle.status === 'READ_ONLY';
  const blocked = d.blockedByOther || ((isRecruit || customer) && d.blockedByMe);
  const ticket = complaints.find((x) => !['RESOLVED', 'CLOSED'].includes(x.status));
  const status = c.typing ? (customer ? 'The salon is typing…' : 'typing…') : d.replyingNow ? `${d.replyingNow.name} is replying…` : d.presence.online ? 'Online' : d.presence.lastActiveAt ? `Last active ${whenLabel(d.presence.lastActiveAt)}` : d.card ? `${d.card.reference} · ${d.card.statusLabel}` : '';

  return (
    <Screen scroll={false} edges={['bottom']} contentStyle={s.screen}>
      <View style={s.head}>
        <View style={base.grow}><Txt kind="muted" lines={1}>{status}</Txt></View>
        <Btn label="Details" onPress={() => setSheet('details')} />
        <Btn label="⋮" a11y="Conversation options" onPress={() => setSheet('options')} />
      </View>
      <View style={s.notes}>
        {!online && <Note text="You are offline. Messages you type will be sent when you reconnect." />}
        {readOnly && <Note text={d.lifecycle.reason ?? 'This conversation is read-only.'} />}
        {blocked && !readOnly && <Note text={d.blockedByMe ? 'You blocked this conversation.' : 'Messages are blocked in this conversation.'} />}
        {!blocked && d.blockedByMe && !readOnly && <Note text="You blocked new messages from this customer." />}
        {ticket && <Note text={`Support ticket #${ticket.ticketNumber ?? ''} · ${lower(ticket.status)}${ticket.resolutionDueAt ? ` · target ${whenLabel(ticket.resolutionDueAt)}` : ''}`} />}
        {banner && <Pressable onPress={() => setBanner(null)} accessibilityLabel={`${banner.text}. Tap to hide.`}><Note text={banner.text} tone={banner.bad ? 'bad' : 'good'} /></Pressable>}
      </View>

      <FlatList
        inverted
        style={base.grow}
        contentContainerStyle={s.list}
        data={items}
        keyExtractor={(x) => x.key}
        keyboardShouldPersistTaps="handled"
        extraData={[actions, quotes, places, translations, recruit]}
        ListFooterComponent={c.hasMore ? <Btn label="Load earlier messages" onPress={() => void c.loadOlder()} /> : null}
        ListHeaderComponent={!c.messages.length && !c.pending.length ? <Txt kind="muted">No messages yet.</Txt> : null}
        renderItem={({ item }) => {
          if ('day' in item) return <View style={s.day}><Chip text={item.day} /></View>;
          if ('p' in item) return (
            <View style={s.pending}>
              <Txt>{item.p.body}</Txt>
              {item.p.failed ? <><Txt kind="muted">Not sent: {item.p.failed}</Txt><Row><Btn label="Retry" onPress={() => void c.flush(item.p.clientMessageId)} /><Btn label="Discard" onPress={() => c.discardPending(item.p.clientMessageId)} /></Row></> : <Txt kind="muted">Waiting to send…</Txt>}
            </View>
          );
          const m = item.m;
          if (m.kind === 'RECRUITMENT_CARD') return <RecruitCardMessage m={m} side={side} onJob={onJob} data={recruit} conversationId={id} run={run} latest={latest[(m.meta?.card as { id?: string } | undefined)?.id ?? ''] === m.id} />;
          return (
            <MessageBubble
              m={m} side={side} actionsEnabled={d.flags.actions} conversationId={id} translated={translations[m.id]} canTranslate={d.flags.translation && !!m.body} readOnly={readOnly} run={run}
              action={m.meta?.actionId ? actions.find((a) => a.id === m.meta!.actionId) : undefined}
              quote={m.meta?.quotationId ? quotes.find((x) => x.id === m.meta!.quotationId) : undefined}
              location={m.kind === 'LOCATION' ? places[0] : undefined}
              onReply={() => { setEditing(null); setReplyTo(m); }} onEdit={() => { setReplyTo(null); setEditing(m); setText(m.body ?? ''); }} onTranslate={() => void translate(m)}
            />
          );
        }}
      />

      {!readOnly && !blocked && (
        <View style={s.composer}>
          {customer && <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={base.tabs} accessibilityLabel={isRecruit ? 'Suggested questions' : 'Quick messages'}>{(isRecruit ? RECRUIT_STARTERS : CONNECT_TEMPLATES).map((q) => <Btn key={q.key} label={q.text} disabled={busy} onPress={() => void run(() => send(isRecruit ? { body: q.text } : { templateKey: q.key }))} />)}</ScrollView>}
          {saved.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={base.tabs}>{saved.map((r) => <Btn key={r.id} label={r.title} a11y={`Use saved reply ${r.title}`} onPress={() => setText(r.body)} />)}</ScrollView>}
          {(replyTo || editing) && <Split><View style={base.grow}><Txt kind="muted" lines={2}>{editing ? 'Editing message' : `Replying to: ${replyTo?.body?.slice(0, 80) ?? 'attachment'}`}</Txt></View><Btn label="Cancel" onPress={() => { if (editing) setText(''); setReplyTo(null); setEditing(null); }} /></Split>}
          {suggested && <Txt kind="muted">Suggested draft: review and edit before sending.</Txt>}
          {emoji && <Row>{EMOJI.map((e) => <Pressable key={e} onPress={() => setText((t) => t + e)} accessibilityRole="button" accessibilityLabel={`Add ${e}`} style={s.icon}><Text style={s.iconText}>{e}</Text></Pressable>)}</Row>}
          <View style={s.line}>
            <Pressable onPress={() => setEmoji((x) => !x)} accessibilityRole="button" accessibilityLabel="Emoji" style={s.icon}><Text style={s.iconText}>☺</Text></Pressable>
            <Pressable onPress={() => setSheet('attach')} disabled={busy || !!editing} accessibilityRole="button" accessibilityLabel="Attach a photo or PDF" style={s.icon}><Text style={s.iconText}>📎</Text></Pressable>
            <TextInput style={s.input} value={text} onChangeText={(t) => { setText(t); c.notifyTyping(); }} multiline maxLength={2000} placeholder="Type a message" placeholderTextColor={color.muted} accessibilityLabel="Message" />
            <Pressable onPress={() => void submit()} disabled={busy || !text.trim()} accessibilityRole="button" accessibilityLabel="Send" accessibilityState={{ disabled: busy || !text.trim() }} style={[s.send, (busy || !text.trim()) && s.off]}><Text style={s.sendText}>➤</Text></Pressable>
          </View>
        </View>
      )}

      <FilterSheet visible={sheet === 'attach'} title="Attach" onClose={() => setSheet(null)} closeLabel="Close">
        <View style={base.sheet}>
          <Btn label="Choose a photo" onPress={() => void attachPhoto(false)} />
          <Btn label="📷 Take a photo" onPress={() => void attachPhoto(true)} />
          {canPickPdf() && <Btn label="📄 Choose a PDF" onPress={() => void attachPdf()} />}
        </View>
      </FilterSheet>
      <PageSheet visible={sheet === 'options'} onClose={() => setSheet(null)} title="Conversation options">
        <Options d={d} customer={customer} canComplain={customer && !isRecruit && !ticket} isRecruit={!!isRecruit} readOnly={readOnly} lang={lang} setLang={setLang} onShareLocation={() => { setSheet(null); void sheetClosed().then(shareLocation); }} onUnread={() => void connectApi(`${path}/organise`, 'PATCH', { markedUnread: true }).then(() => navigation.goBack()).catch((e: unknown) => { setSheet(null); setBanner({ text: connectErrorText(e), bad: true }); })} run={(fn, ok) => { setSheet(null); return run(fn, ok); }} />
      </PageSheet>
      <PageSheet visible={sheet === 'details'} onClose={() => setSheet(null)} title="Details">
        {d.card && <BookingCard card={d.card} showSalon={customer} />}
        {isRecruit ? <><RecruitHeader conversationId={id} lastSeq={lastSeq} /><RecruitPanel conversationId={id} side={side} onSent={() => { void refresh(); void reloadRecruit(); }} /></> : !customer && <ContextPanel key={id} d={d} onChanged={() => void refresh()} onUseDraft={(t) => { setText(t); setSuggested(true); setSheet(null); }} />}
      </PageSheet>
    </Screen>
  );
}

function Options({ d, customer, canComplain, isRecruit, readOnly, lang, setLang, onShareLocation, onUnread, run }: { d: ConnectDetail; customer: boolean; canComplain: boolean; isRecruit: boolean; readOnly: boolean; lang: string; setLang: (l: string) => void; onShareLocation: () => void; onUnread: () => void; run: Run }) {
  const path = `conversations/${d.id}`;
  const [labels, setLabels] = useState((d.labels ?? []).join(', '));
  const [reason, setReason] = useState('ABUSE');
  const prefs = (body: object, ok: string) => void run(() => connectApi(`${path}/prefs`, 'PUT', body), ok);
  const organise = (body: object, ok: string) => void run(() => connectApi(`${path}/organise`, 'PATCH', body), ok);
  const block = () => confirmAction(d.blockedByMe ? 'Unblock?' : isRecruit ? 'Block this conversation? They will not be able to message you or send requests.' : 'Block new messages in this conversation?', () => void run(() => (isRecruit
    ? recruitApi(`${path}/block`, 'POST', { on: !d.blockedByMe })
    : connectApi(`${path}/prefs`, 'PUT', { blocked: !d.blockedByMe })), d.blockedByMe ? 'Unblocked' : 'Blocked'), d.blockedByMe ? 'Unblock' : 'Block');
  return (
    <View style={base.gap}>
      <Btn label={d.muted ? 'Unmute' : 'Mute notifications'} onPress={() => prefs({ muted: !d.muted }, d.muted ? 'Notifications on' : 'Muted')} />
      <Btn label={d.archived ? 'Unarchive' : 'Archive'} onPress={() => prefs({ archived: !d.archived }, d.archived ? 'Moved to inbox' : 'Archived')} />
      <Btn label={d.pinned ? 'Unpin' : 'Pin'} onPress={() => organise({ pinned: !d.pinned }, d.pinned ? 'Unpinned' : 'Pinned to the top')} />
      <Btn label={d.favourite ? 'Unfavourite' : 'Favourite'} onPress={() => organise({ favourite: !d.favourite }, d.favourite ? 'Removed from favourites' : 'Added to favourites')} />
      <Btn label="Mark unread" onPress={onUnread} />
      {d.flags.location && !readOnly && <Btn label="Share live location" onPress={onShareLocation} />}
      {d.flags.translation && <Select label="Translate to" value={lang} options={LANGS} onChange={setLang} />}
      <Expand label="Labels">
        <Input label="Labels, separated by commas" value={labels} onChange={setLabels} />
        <Row><Btn label="Save labels" kind="primary" onPress={() => organise({ labels: labels.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 10) }, 'Labels saved.')} /></Row>
      </Expand>
      <Expand label="Report">
        <Select label="Reason" value={reason} options={REASONS} onChange={setReason} />
        <Row><Btn label="Send report" kind="danger" onPress={() => void run(() => connectApi(`${path}/report`, 'POST', { reason }), 'Reported. FastQue will review it.')} /></Row>
      </Expand>
      {canComplain && <AskReason label="Report a problem" reasonLabel="Tell us what went wrong. A FastQue support ticket will be created." min={1} max={1000} plain onSubmit={(details) => void run(() => connectApi(`${path}/complaints`, 'POST', { category: 'OTHER', details }), 'Support ticket created.')} />}
      {(customer || d.canAssign || isRecruit) && <Btn label={d.blockedByMe ? 'Unblock' : 'Block'} kind="danger" onPress={block} />}
    </View>
  );
}

const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  screen: { paddingHorizontal: 0 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[4], paddingVertical: space[2], borderBottomWidth: 1, borderBottomColor: color.border },
  notes: { paddingHorizontal: space[4], gap: space[2] },
  list: { padding: space[4], gap: space[3] },
  day: { alignItems: 'center' },
  pending: { alignSelf: 'flex-end', maxWidth: '88%', borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: color.border, padding: space[3], gap: space[2] },
  composer: { borderTopWidth: 1, borderTopColor: color.border, backgroundColor: surface.card, paddingHorizontal: space[3], paddingVertical: space[2], gap: space[2] },
  line: { flexDirection: 'row', alignItems: 'flex-end', gap: space[1] },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 22, lineHeight: 28, color: color.ink },
  input: { flex: 1, minHeight: 44, maxHeight: 130, borderRadius: radius.md, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, color: color.ink, paddingHorizontal: space[3], paddingVertical: space[2], fontFamily: font.bodyRegular, fontSize: fontSize.base },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: color.accent },
  sendText: { color: color.accentContrast, fontSize: 18 },
  off: { opacity: 0.45 },
});
