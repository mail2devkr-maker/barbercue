import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CONNECT_INBOX_CATEGORIES, CONNECT_INBOX_CATEGORY_LABEL, type ConnectConversationSummaryDto, readsHindi } from '@barbercue/shared';
import type { OwnerShopStackParamList } from '../../navigation/OwnerShopStack';
import { connectApi, connectErrorText, whenLabel } from '../../lib/connect';
import { getRealtimeSocket } from '../../lib/realtime';
import { useSalon } from '../../lib/salon-context';
import { useLanguage } from '../../lib/language-context';
import { radius, space } from '../../lib/theme';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../lib/theme-mode';
import { EmptyState, Screen } from '../../components/ui';
import { base, Btn, Chip, DateField, Expand, Input, Loading, Note, NoteHost, Row, Split, Tabs, Txt } from '../../components/owner/kit';
import { ConnectAnalytics, ConnectSettings } from '../../components/owner/connect/ConnectAdmin';
import { hiText } from '../../lib/hi-text';

const FOLDERS: { id: string; label: string }[] = [
  ['all', 'All'], ['awaiting_salon', 'Unread / awaiting you'], ['new', 'New booking chats'], ['upcoming', 'Upcoming'], ['queue', 'Live queue'],
  ['home', 'Home service'], ['awaiting_customer', 'Awaiting customer'], ['urgent', 'Urgent'], ['ai', 'AI-handled'],
  ['complaints', 'Complaints'], ['completed', 'Completed'], ['mine', 'Assigned to me'], ['archived', 'Archived'],
].map(([id, label]) => ({ id, label }));
type Category = 'ALL' | (typeof CONNECT_INBOX_CATEGORIES)[number];
const CATEGORIES: Category[] = ['ALL', ...CONNECT_INBOX_CATEGORIES];
interface InboxRes {
  conversations: ConnectConversationSummaryDto[];
  nextCursor: string | null;
  counts: { all: number; awaitingSalon: number; urgent: number; complaints: number; ai: number };
  categories?: Record<string, { total: number; unread: number }>;
}
type Props = NativeStackScreenProps<OwnerShopStackParamList, 'OwnerConnect'>;
type Page = 'inbox' | 'settings' | 'analytics';

/** The website's FastQue Connect page in the app: inbox, settings and analytics. */
export default function OwnerConnectScreen({ navigation }: Props) {
  const { selectedSalonId } = useSalon();
  const { language } = useLanguage();
  const hi = readsHindi(language);
  const [page, setPage] = useState<Page>('inbox');
  if (!selectedSalonId) return <Screen edges={['bottom']} contentStyle={base.page}><EmptyState title={hi ? hiText('दुकान चुनें') : 'Select a shop'} /></Screen>;
  const tabs = <Tabs label="Connect sections" value={page} onChange={setPage} tabs={[{ id: 'inbox', label: hi ? hiText('इनबॉक्स') : 'Inbox' }, { id: 'settings', label: hi ? hiText('सेटिंग') : 'Settings' }, { id: 'analytics', label: hi ? hiText('आँकड़े') : 'Analytics' }]} />;
  if (page === 'inbox') return <Inbox key={selectedSalonId} salonId={selectedSalonId} tabs={tabs} onOpen={(c) => navigation.navigate('OwnerConnectChat', { conversationId: c.id, title: c.title })} />;
  return <NoteHost><Screen scroll edges={['bottom']} contentStyle={base.page} topKey={page}><View style={base.gap}>{tabs}{page === 'settings' ? <ConnectSettings key={selectedSalonId} salonId={selectedSalonId} /> : <ConnectAnalytics key={selectedSalonId} salonId={selectedSalonId} />}</View></Screen></NoteHost>;
}

function Inbox({ salonId, tabs, onOpen }: { salonId: string; tabs: React.ReactElement; onOpen: (c: ConnectConversationSummaryDto) => void }) {
  const s = useThemedStyles(makeStyles);
  const { color } = useThemeTokens();
  const [folder, setFolder] = useState('all');
  const [category, setCategory] = useState<Category>('ALL');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<InboxRes | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const turn = useRef(0);

  const query = new URLSearchParams({ folder, ...(category !== 'ALL' ? { category } : {}), ...(q.trim() ? { q: q.trim() } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString();
  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const r = await connectApi<InboxRes>(`salons/${salonId}/inbox?${query}`);
      if (mine === turn.current) { setData(r); setError(null); }
    } catch (e) {
      if (mine === turn.current) setError(connectErrorText(e));
    }
  }, [salonId, query]);
  // Runs on opening, on every filter change, and when coming back from a chat.
  useFocusEffect(useCallback(() => {
    const t = setTimeout(() => void load(), q ? 250 : 0);
    const sock = getRealtimeSocket();
    const again = () => void load();
    sock.on('connect.message', again);
    sock.on('connect.updated', again);
    return () => {
      clearTimeout(t);
      sock.off('connect.message', again);
      sock.off('connect.updated', again);
    };
  }, [load, q]));
  useEffect(() => () => { turn.current = -1; }, []);

  const [older, setOlder] = useState(false);
  const more = async () => {
    if (!data?.nextCursor || older) return;
    setOlder(true);
    const mine = turn.current;
    try {
      const r = await connectApi<InboxRes>(`salons/${salonId}/inbox?${query}&cursor=${encodeURIComponent(data.nextCursor)}`);
      if (mine === turn.current) setData((d) => (d ? { ...d, nextCursor: r.nextCursor, conversations: [...d.conversations, ...r.conversations.filter((x) => !d.conversations.some((y) => y.id === x.id))] } : r));
    } catch (e) {
      setError(connectErrorText(e));
    } finally {
      setOlder(false);
    }
  };
  const counts: Record<string, number | undefined> = data ? { all: data.counts.all, awaiting_salon: data.counts.awaitingSalon, urgent: data.counts.urgent, complaints: data.counts.complaints, ai: data.counts.ai } : {};

  return (
    <FlatList
      style={s.root}
      contentContainerStyle={base.page}
      data={data?.conversations ?? []}
      keyExtractor={(c) => c.id}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={color.accent} colors={[color.accent]} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
      ListHeaderComponent={
        <View style={base.gap}>
          {tabs}
          {error && <Note text={error} tone="bad" />}
          <Tabs label="Inbox categories" value={category} onChange={setCategory} tabs={CATEGORIES.map((id) => ({ id, label: id === 'ALL' ? 'All' : CONNECT_INBOX_CATEGORY_LABEL[id], count: data?.categories?.[id]?.unread }))} />
          <Tabs label="Folders" value={folder} onChange={setFolder} tabs={FOLDERS.map((f) => ({ ...f, count: counts[f.id] }))} />
          <Input label="Search" value={q} onChange={setQ} placeholder="Customer, booking ID (BK-…), token or tag" />
          <Expand label={from || to ? 'Dates chosen' : 'Choose dates'}>
            <View style={base.pair}><View style={base.grow}><DateField label="From" value={from} optional onChange={setFrom} /></View><View style={base.grow}><DateField label="To" value={to} optional onChange={setTo} /></View></View>
          </Expand>
        </View>
      }
      ListEmptyComponent={data ? <EmptyState title="No conversations here." message="Customers can message you once they book." /> : error ? null : <Loading />}
      ListFooterComponent={data?.nextCursor ? <Btn label={older ? 'Loading…' : 'Load more'} disabled={older} onPress={() => void more()} /> : null}
      renderItem={({ item: c }) => (
        <Pressable onPress={() => onOpen(c)} accessibilityRole="button" accessibilityLabel={`Open chat with ${c.title}`} style={s.item}>
          <Split><View style={base.grow}><Txt kind="strong" lines={1}>{c.pinned ? '📌 ' : ''}{c.favourite ? '★ ' : ''}{c.title}</Txt></View>{c.awaiting === 'SALON' && <Chip text="Reply" tone="hot" />}</Split>
          <Txt kind="muted">{c.subtitle}</Txt>
          {!!c.lastMessage && <Txt lines={2}>{c.lastMessage}</Txt>}
          <Row>
            {c.priority !== 'NORMAL' && <Chip text={c.priority.toLowerCase()} tone="hot" />}
            {c.hasOpenComplaint && <Chip text="complaint" tone="hot" />}
            {c.aiHandled && <Chip text="AI" />}
            {!!c.sentiment && c.sentiment !== 'NEUTRAL' && <Chip text={c.sentiment.toLowerCase()} />}
            {(c.labels ?? []).map((l) => <Chip key={`l${l}`} text={l} />)}
            {c.tags.map((t) => <Chip key={`t${t}`} text={`#${t}`} />)}
            {!!c.lastMessageAt && <Txt kind="muted">{whenLabel(c.lastMessageAt)}</Txt>}
          </Row>
        </Pressable>
      )}
    />
  );
}

const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  root: { flex: 1, backgroundColor: color.surface },
  item: { backgroundColor: surface.card, borderRadius: radius.md, borderWidth: 1, borderColor: color.border, padding: space[4], gap: space[2] },
});
