import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatPaise, type ConnectBookingCardDto, type ConnectMessageDto } from '@barbercue/shared';
import { connectApi, mediaUrl, msgTime, whenLabel } from '../../../lib/connect';
import { font, fontSize, radius, space } from '../../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../../lib/theme-mode';
import { SafeImage } from '../../ui/SafeImage';
import { AskReason, Box, Btn, Chip, confirmAction, Facts, Input, Note, Row, Split, Txt } from '../kit';

/** Who is reading the chat: the shop (owner app) or its customer (customer app). */
export type Side = 'CUSTOMER' | 'SALON';
export type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<void>;
export const lower = (x: string) => x.replace(/_/g, ' ').toLowerCase();

export interface ActionDto { id: string; kind: string; label: string; status: string; requestedBy: string; payload: Record<string, unknown>; resultNote: string | null; expiresAt: string }
export interface QuoteDto {
  id: string; title: string; status: string; currentVersion: number; acceptedVersion: number | null;
  versions: {
    version: number; items: { name: string; quantity: number; unitPaise: number; durationMinutes: number }[];
    discountPaise: number; taxPaise: number; totalPaise: number; durationMinutes: number; validUntil: string; terms: string | null;
  }[];
}
export interface LocationDto { id: string; mine: boolean; lat: number; lng: number; expiresAt: string }

export function BookingCard({ card, showSalon }: { card: ConnectBookingCardDto; showSalon?: boolean }) {
  const home = card.kind === 'HOME_SERVICE';
  return (
    <Box>
      {showSalon && <Txt kind="h2">{card.salonName}</Txt>}
      <Split><Txt kind="strong">{card.reference}</Txt><Chip text={card.statusLabel} tone={['CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(card.status) ? 'hot' : 'ok'} /></Split>
      <Facts rows={[
        [card.kind === 'LIVE_QUEUE' ? 'Joined' : 'Time', card.startsAt && whenLabel(card.startsAt)],
        [home ? 'Professional' : 'Stylist', card.stylist],
        ['Queue position', card.queuePosition != null ? `#${card.queuePosition}` : null],
        [home ? 'Arrives in about' : 'Estimated wait', card.estimatedWaitMinutes != null ? `${card.estimatedWaitMinutes} min` : null],
        ['Duration', card.durationMinutes != null ? `${card.durationMinutes} min` : null],
        ['Total', card.totalPaise != null ? formatPaise(card.totalPaise) : null],
        ['Payment', card.paymentStatus && (card.paymentStatus === 'PAY_AT_SALON' ? 'Pay at salon' : lower(card.paymentStatus))],
      ]} />
      {!!card.services.length && <Txt kind="muted">{card.services.map((x) => x.name).join(' · ')}</Txt>}
    </Box>
  );
}

/** Links are never made from message text; only signed attachments and the map open outside the app. */
export function MessageBubble({ m, side = 'SALON', actionsEnabled = false, conversationId, translated, canTranslate, action, quote, location, readOnly, onReply, onEdit, onTranslate, run }: {
  m: ConnectMessageDto; side?: Side; actionsEnabled?: boolean; conversationId: string; translated?: string; canTranslate: boolean; action?: ActionDto; quote?: QuoteDto; location?: LocationDto;
  readOnly: boolean; onReply: () => void; onEdit: () => void; onTranslate: () => void; run: Run;
}) {
  const s = useThemedStyles(makeStyles);
  const [original, setOriginal] = useState(false);
  const [shownAt] = useState(() => Date.now());
  const path = `conversations/${conversationId}`;
  if (action) return <ActionCard a={action} side={side} path={path} run={run} readOnly={readOnly} />;
  if (quote) return <QuoteCard q={quote} side={side} path={path} run={run} />;
  const system = m.sender === 'SYSTEM';
  const editable = m.mine && m.kind === 'TEXT' && !m.deleted && shownAt - new Date(m.createdAt).getTime() < 15 * 60_000;
  const warnings = (m.meta?.risk as { warnings?: string[] } | undefined)?.warnings;
  const suggest = side === 'CUSTOMER' && actionsEnabled && !readOnly && Array.isArray(m.meta?.suggestActions) ? (m.meta.suggestActions as string[]) : [];
  const react = (emoji: string) => void run(() => connectApi(`${path}/messages/${m.id}/reactions`, 'POST', { emoji }));
  const tool = (label: string, onPress: () => void, a11y = label) => <Pressable key={a11y} onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={a11y}><Text style={s.tool}>{label}</Text></Pressable>;
  return (
    <View style={[s.bubble, system ? s.system : m.sender === 'AI' ? s.ai : m.mine ? s.mine : s.theirs]}>
      {!system && !m.mine && !!m.senderName && <Text style={s.sender}>{m.sender === 'AI' ? '🤖 FastQue Connect AI · automatic reply' : m.senderName}</Text>}
      {m.replyTo && <View style={s.quote}><Text style={s.meta} numberOfLines={3}>{m.replyTo.body ?? 'Deleted message'}</Text></View>}
      {m.attachments.map((a) => {
        const open = () => void Linking.openURL(mediaUrl(a.url)).catch(() => undefined);
        if (a.mimeType.startsWith('image/')) return <Pressable key={a.id} onPress={open} accessibilityRole="imagebutton" accessibilityLabel={a.fileName ?? 'Photo'}><SafeImage url={mediaUrl(a.url)} alt={a.fileName ?? 'Photo'} style={s.image} /></Pressable>;
        if (a.mimeType.startsWith('audio/')) return <Btn key={a.id} label="▶ Play voice message" onPress={open} />;
        return <Btn key={a.id} label={`📄 ${a.fileName ?? 'Document'} (${Math.ceil(a.sizeBytes / 1024)} KB)`} onPress={open} />;
      })}
      {!m.mine && !!warnings?.length && <Note tone="bad" text={`⚠️ ${warnings.join(' ')}`} />}
      {m.deleted ? <Text style={s.meta}>This message was deleted.</Text> : !!m.body && <Text style={s.body} selectable>{translated && !original ? translated : m.body}</Text>}
      {!!translated && tool(original ? 'Show translation' : 'View original', () => setOriginal((x) => !x))}
      {location && <Btn label={`📍 Open shared location (until ${msgTime(location.expiresAt)})`} onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${location.lat},${location.lng}`).catch(() => undefined)} />}
      {location?.mine && <Btn label="Stop sharing" onPress={() => void run(() => connectApi(`${path}/location`, 'DELETE'), 'Location sharing stopped.')} />}
      {suggest.length > 0 && <Suggested kinds={suggest} minutes={m.meta?.delayMinutes as number | null | undefined} path={path} run={run} />}
      {!!m.reactions.length && <Row>{m.reactions.map((r) => <Pressable key={r.emoji} onPress={() => react(r.emoji)} accessibilityRole="button" accessibilityState={{ selected: r.mine }} style={[s.reaction, r.mine && s.reactionMine]}><Text style={s.meta}>{r.emoji} {r.count}</Text></Pressable>)}</Row>}
      <View style={s.foot}>
        {!system && !m.deleted && !readOnly && (
          <>
            {tool('↩', onReply, 'Reply')}
            {['👍', '❤️'].map((e) => tool(e, () => react(e), `React ${e}`))}
            {canTranslate && !m.mine && tool('Translate', onTranslate)}
            {editable && tool('Edit', onEdit)}
            {m.mine && tool('Delete', () => confirmAction('Delete this message for everyone?', () => void run(() => connectApi(`${path}/messages/${m.id}`, 'DELETE')), 'Delete', 'Keep'))}
          </>
        )}
        {m.edited && <Text style={s.meta}>edited</Text>}
        {side === 'SALON' && !!m.intent && m.intent !== 'GENERAL' && <Chip text={lower(m.intent)} />}
        <Text style={s.meta}>{msgTime(m.createdAt)}{m.status ? ` ${m.status === 'read' ? '✓✓ Read' : m.status === 'delivered' ? '✓✓' : '✓'}` : ''}</Text>
      </View>
    </View>
  );
}

/** What the customer's own message seems to ask for, as buttons. Nothing happens until one is tapped. */
function Suggested({ kinds, minutes, path, run }: { kinds: string[]; minutes?: number | null; path: string; run: Run }) {
  const [late, setLate] = useState<string | null>(null);
  const ask = (body: object) => void run(() => connectApi(`${path}/actions`, 'POST', body));
  const label = (k: string) => (k === 'LATE_ARRIVAL' ? "Tell the salon I'm late" : k === 'RESCHEDULE' ? 'See other times' : k === 'CANCEL' ? 'Cancel booking' : 'Ask to add a service');
  const n = Math.round(Number(late));
  return (
    <>
      <Row>{kinds.map((k) => <Btn key={k} label={label(k)} kind="primary" onPress={() => (k === 'LATE_ARRIVAL' ? setLate(String(minutes ?? 10)) : ask({ kind: k }))} />)}</Row>
      {late !== null && (
        <>
          <Input label="About how many minutes late?" value={late} keyboard="number-pad" max={3} onChange={setLate} />
          <Row><Btn label="Send" kind="primary" disabled={!(n >= 1 && n <= 240)} onPress={() => { setLate(null); ask({ kind: 'LATE_ARRIVAL', delayMinutes: n }); }} /><Btn label="Back" onPress={() => setLate(null)} /></Row>
        </>
      )}
    </>
  );
}

function ActionCard({ a, side, path, run, readOnly }: { a: ActionDto; side: Side; path: string; run: Run; readOnly: boolean }) {
  const p = a.payload;
  const open = a.status === 'AWAITING_CUSTOMER' || a.status === 'AWAITING_SALON';
  const mine = a.status === `AWAITING_${side}`;
  const decide = (decision: string, extra: object = {}) => void run(() => connectApi(`${path}/actions/${a.id}/decision`, 'POST', { decision, ...extra }));
  const options = (p.options as string[] | undefined) ?? [];
  const labels = (p.optionLabels as string[] | undefined) ?? options.map(whenLabel);
  const picking = a.kind === 'RESCHEDULE' && a.status === 'AWAITING_CUSTOMER';
  const free = (p.policy as { freeCancellationWindowMinutes?: number } | undefined)?.freeCancellationWindowMinutes;
  return (
    <Box>
      <Split><View style={{ flex: 1 }}><Txt kind="strong">{a.label}</Txt></View><Chip text={lower(a.status)} tone={a.status === 'APPLIED' || a.status === 'ACKNOWLEDGED' ? 'ok' : open ? 'plain' : 'hot'} /></Split>
      {a.kind === 'LATE_ARRIVAL' && <Txt kind="muted">About {String(p.delayMinutes)} min late. {String(p.fairness ?? '')}</Txt>}
      {a.kind === 'CANCEL' && open && side === 'CUSTOMER' && <Txt kind="muted">Please confirm. Cancellation rules of the salon apply{free != null ? ` (free until ${free} min before)` : ''}.</Txt>}
      {a.kind === 'RESCHEDULE' && typeof p.chosen === 'string' && <Txt kind="muted">New time chosen: {whenLabel(p.chosen)}</Txt>}
      {picking && !options.length && <Txt kind="muted">No open times that day. Ask in chat for another day.</Txt>}
      {picking && options.length > 0 && side === 'SALON' && <Txt kind="muted">{`Waiting for the customer to pick one of ${options.length} available times.`}</Txt>}
      {picking && side === 'CUSTOMER' && !readOnly && <Row>{options.map((o, i) => <Btn key={o} label={labels[i] ?? whenLabel(o)} onPress={() => decide('APPROVE', { optionSlotStart: o })} />)}</Row>}
      {!!a.resultNote && <Txt kind="muted">{a.resultNote}</Txt>}
      {open && !readOnly && (
        <Row>
          {mine && !picking && <Btn label={a.kind === 'CANCEL' ? 'Yes, cancel my booking' : 'Confirm'} kind="primary" onPress={() => decide('APPROVE')} />}
          {mine && <Btn label="Decline" onPress={() => decide('DECLINE')} />}
          {!mine && a.requestedBy === side && <Btn label="Withdraw" onPress={() => decide('CANCEL')} />}
          {!mine && <Txt kind="muted">{side === 'SALON' ? 'Waiting for the customer.' : 'Waiting for the salon.'}</Txt>}
        </Row>
      )}
    </Box>
  );
}

function QuoteCard({ q, side, path, run }: { q: QuoteDto; side: Side; path: string; run: Run }) {
  const decide = (decision: string, note?: string) => void run(() => connectApi(`${path}/quotations/${q.id}/decision`, 'POST', { decision, version: q.currentVersion, note }));
  const v = q.versions.find((x) => x.version === q.currentVersion) ?? q.versions[0];
  if (!v) return null;
  return (
    <Box>
      <Split><View style={{ flex: 1 }}><Txt kind="strong">🧾 {q.title}</Txt></View><Chip text={`${lower(q.status)} · v${q.currentVersion}`} tone={q.status === 'ACCEPTED' ? 'ok' : 'plain'} /></Split>
      {v.items.map((i, k) => <Split key={k}><View style={{ flex: 1 }}><Txt>{i.name}{i.quantity > 1 ? ` × ${i.quantity}` : ''}</Txt></View><Txt>{formatPaise(i.unitPaise * i.quantity)}</Txt></Split>)}
      {v.discountPaise > 0 && <Split><Txt>Discount</Txt><Txt>− {formatPaise(v.discountPaise)}</Txt></Split>}
      {v.taxPaise > 0 && <Split><Txt>Tax</Txt><Txt>{formatPaise(v.taxPaise)}</Txt></Split>}
      <Split><Txt kind="strong">Total</Txt><Txt kind="strong">{formatPaise(v.totalPaise)}</Txt></Split>
      <Txt kind="muted">About {v.durationMinutes} min · valid until {whenLabel(v.validUntil)}</Txt>
      {!!v.terms && <Txt kind="muted">{v.terms}</Txt>}
      {side === 'SALON' && ['SENT', 'CHANGES_REQUESTED'].includes(q.status) && <Row><Btn label="Withdraw" onPress={() => confirmAction('Withdraw this quotation?', () => decide('WITHDRAW'), 'Withdraw', 'Keep')} /></Row>}
      {side === 'CUSTOMER' && q.status === 'SENT' && (
        <>
          <Row><Btn label="Accept" kind="primary" onPress={() => confirmAction(`Accept ${q.title} for ${formatPaise(v.totalPaise)}?`, () => decide('ACCEPT'), 'Accept', 'Back')} /><Btn label="Decline" onPress={() => confirmAction('Decline this quotation?', () => decide('DECLINE'), 'Decline', 'Back')} /></Row>
          <AskReason label="Ask for changes" reasonLabel="What would you like changed?" min={1} max={500} plain onSubmit={(note) => decide('REQUEST_CHANGES', note)} />
        </>
      )}
    </Box>
  );
}

export const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  bubble: { maxWidth: '88%', borderRadius: radius.md, padding: space[3], gap: space[2], borderWidth: 1, borderColor: color.border },
  mine: { alignSelf: 'flex-end', backgroundColor: color.accentSoft },
  theirs: { alignSelf: 'flex-start', backgroundColor: surface.card },
  ai: { alignSelf: 'flex-end', backgroundColor: color.goldSoft },
  system: { alignSelf: 'center', backgroundColor: color.surfaceTint },
  sender: { fontFamily: font.bodySemiBold, fontSize: 12, lineHeight: 18, color: color.muted },
  body: { fontFamily: font.bodyRegular, fontSize: fontSize.base, lineHeight: 24, color: color.ink },
  meta: { fontFamily: font.bodyRegular, fontSize: 12, lineHeight: 18, color: color.muted },
  tool: { fontFamily: font.bodySemiBold, fontSize: 13, lineHeight: 20, color: color.muted },
  foot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3] },
  quote: { borderLeftWidth: 3, borderLeftColor: color.accent, paddingLeft: space[2] },
  image: { width: 220, height: 220, borderRadius: radius.sm },
  reaction: { borderRadius: radius.pill, borderWidth: 1, borderColor: color.border, paddingHorizontal: space[2] },
  reactionMine: { borderColor: color.accent },
});
