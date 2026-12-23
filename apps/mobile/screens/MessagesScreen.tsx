import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CONNECT_INBOX_CATEGORIES, CONNECT_INBOX_CATEGORY_LABEL, type ConnectConversationSummaryDto, readsHindi } from '@barbercue/shared';
import type { AccountStackParamList } from '../navigation/types';
import { connectApi, connectErrorText, whenLabel } from '../lib/connect';
import { getRealtimeSocket } from '../lib/realtime';
import { useLanguage } from '../lib/language-context';
import { radius, space } from '../lib/theme';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../lib/theme-mode';
import { base, Box, Btn, Check, Chip, Expand, Input, Loading, Note, Row, Split, Tabs, Txt } from '../components/owner/kit';
import { hiText } from '../lib/hi-text';

type Category = 'ALL' | (typeof CONNECT_INBOX_CATEGORIES)[number] | 'ARCHIVED';
const CATEGORIES: Category[] = ['ALL', ...CONNECT_INBOX_CATEGORIES.filter((c) => (c as string) !== 'ARCHIVED'), 'ARCHIVED'];
/** The same categories as the salon's inbox, named from this person's side. */
const MINE: Partial<Record<Category, string>> = { ALL: 'All', CUSTOMERS: 'My bookings', JOB_APPLICATIONS: 'My applications', EMPLOYEES: 'Where I work', ARCHIVED: 'Archived' };
const labelOf = (c: Category) => MINE[c] ?? (CONNECT_INBOX_CATEGORY_LABEL as Record<string, string>)[c] ?? c;
const PREFS = [
  ['showOnline', 'Show salons when I am online'],
  ['showLastActive', 'Show my last active time'],
  ['notificationPreviews', 'Show message text in phone notifications'],
  ['promotionalMessages', 'Receive offers and rebooking reminders from salons (you can stop any time by replying STOP)'],
] as const;
type Prefs = Record<(typeof PREFS)[number][0], boolean>;
type Counts = Record<string, { total: number; unread: number }>;
type Props = NativeStackScreenProps<AccountStackParamList, 'Messages'>;

/** The website's customer Messages page in the app: every chat with a salon, for bookings and for jobs. */
export default function MessagesScreen({ navigation }: Props) {
  const s = useThemedStyles(makeStyles);
  const { color } = useThemeTokens();
  const hi = readsHindi(useLanguage().language);
  const [category, setCategory] = useState<Category>('ALL');
  const [q, setQ] = useState('');
  const [list, setList] = useState<ConnectConversationSummaryDto[] | null>(null);
  const [counts, setCounts] = useState<Counts>({});
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const turn = useRef(0);
  const archived = category === 'ARCHIVED';
  const query = new URLSearchParams({ archived: String(archived), ...(category !== 'ALL' && !archived ? { category } : {}), ...(q.trim() ? { q: q.trim() } : {}) }).toString();

  const load = useCallback(async () => {
    const mine = ++turn.current;
    void connectApi<{ categories: Counts }>('me/inbox-counts').then((r) => { if (turn.current !== -1) setCounts(r.categories); }).catch(() => undefined);
    try {
      const r = await connectApi<ConnectConversationSummaryDto[]>(`me/conversations?${query}`);
      if (mine === turn.current) { setList(r); setError(null); }
    } catch (e) {
      if (mine === turn.current) setError(connectErrorText(e));
    }
  }, [query]);
  // Runs on opening, on every filter change, and when coming back from a chat.
  useFocusEffect(useCallback(() => {
    const t = setTimeout(() => void load(), q ? 250 : 0);
    const sock = getRealtimeSocket();
    const again = () => void load();
    sock.on('connect.message', again);
    return () => {
      clearTimeout(t);
      sock.off('connect.message', again);
    };
  }, [load, q]));
  useEffect(() => () => { turn.current = -1; }, []);

  return (
    <FlatList
      style={s.root}
      contentContainerStyle={base.page}
      data={list ?? []}
      keyExtractor={(c) => c.id}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={color.accent} colors={[color.accent]} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
      ListHeaderComponent={
        <View style={base.gap}>
          {error && <Note text={error} tone="bad" />}
          <Tabs label="Inbox categories" value={category} onChange={(c) => { setList(null); setCategory(c); }} tabs={CATEGORIES.map((id) => ({ id, label: labelOf(id), count: counts[id]?.unread }))} />
          <Input label={hi ? hiText('खोजें') : 'Search'} value={q} onChange={setQ} placeholder={hi ? hiText('सैलून या संदेश खोजें') : 'Search salons or messages'} />
          <Expand label={hi ? hiText('प्राइवेसी और सूचनाएँ') : 'Privacy & notifications'}><PrefsForm /></Expand>
        </View>
      }
      ListEmptyComponent={
        !list ? (error ? null : <Loading />) : q.trim() || category !== 'ALL' ? <Box><Txt kind="muted">{hi ? hiText('यहाँ कोई चैट नहीं है।') : 'No conversations here.'}</Txt></Box> : (
          <Box>
            <Txt kind="strong">{hi ? hiText('अभी कोई चैट नहीं है।') : 'No conversations yet.'}</Txt>
            <Txt kind="muted">{hi ? hiText('बुकिंग करते ही चैट अपने आप खुल जाती है। किसी भी बुकिंग पर “सैलून से चैट करें” भी दबा सकते हैं।') : 'A chat opens automatically when you book. You can also tap “Chat with Salon” on any booking.'}</Txt>
            <Btn kind="primary" label={hi ? hiText('मेरी अपॉइंटमेंट') : 'My appointments'} onPress={() => navigation.getParent()?.navigate('BookingsTab', { screen: 'MyBookings' })} />
          </Box>
        )
      }
      renderItem={({ item: c }) => (
        <Pressable onPress={() => navigation.navigate('Conversation', { conversationId: c.id, title: c.title })} accessibilityRole="button" accessibilityLabel={`Open chat with ${c.title}`} style={s.item}>
          <Split><View style={base.grow}><Txt kind="strong" lines={1}>{c.pinned ? '📌 ' : ''}{c.favourite ? '★ ' : ''}{c.title}</Txt></View>{c.unread > 0 && <Chip text={String(c.unread)} tone="hot" />}</Split>
          {!!c.subtitle && <Txt kind="muted">{c.subtitle}</Txt>}
          {!!c.lastMessage && <Txt lines={2}>{c.lastMessage}</Txt>}
          <Row>
            {(c.labels ?? []).map((l) => <Chip key={l} text={l} />)}
            {!!c.lastMessageAt && <Txt kind="muted">{whenLabel(c.lastMessageAt)}{c.muted ? ' · muted' : ''}</Txt>}
          </Row>
        </Pressable>
      )}
    />
  );
}

function PrefsForm() {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    connectApi<Prefs>('me/prefs').then((p) => { if (alive) setPrefs(p); }).catch((e: unknown) => { if (alive) setError(connectErrorText(e)); });
    return () => { alive = false; };
  }, []);
  const save = (patch: Partial<Prefs>) => {
    setError(null);
    connectApi<Prefs>('me/prefs', 'PUT', patch).then(setPrefs).catch((e: unknown) => setError(connectErrorText(e)));
  };
  return (
    <Box>
      {error && <Note tone="bad" text={error} />}
      {prefs ? PREFS.map(([k, label]) => <Check key={k} label={label} checked={prefs[k]} onChange={(on) => save({ [k]: on })} />) : !error && <Loading />}
      <Txt kind="muted">Booking updates always reach you. Your phone number is never shared in chat.</Txt>
    </Box>
  );
}

const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  root: { flex: 1, backgroundColor: color.surface },
  item: { backgroundColor: surface.card, borderRadius: radius.md, borderWidth: 1, borderColor: color.border, padding: space[4], gap: space[2] },
});
