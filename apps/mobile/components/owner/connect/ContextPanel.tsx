import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { formatPaise } from '@barbercue/shared';
import { connectApi, connectErrorText, whenLabel, type ConnectDetail } from '../../../lib/connect';
import { base, Box, Btn, Chip, Input, Note, Row, Select, Split, Txt, TopNote } from '../kit';
import { lower } from './MessageBubble';

interface Suggestion { intentLabel: string; confidence: number; escalate: string | null; drafts: { text: string; source: string }[]; injectionFlagged: boolean; aiAvailable: boolean }
type NoteRow = { id: string; body: string; at: string; author: string };
type History = { totalVisits: number; visits: { reference: string; at: string; status: string; services: string[]; totalPaise: number }[] };
const words = (s: string) => s.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 10);

/** Reply help, handling, team notes, quotation and visit history for one customer chat. */
export function ContextPanel({ d, onUseDraft, onChanged }: { d: ConnectDetail; onUseDraft: (text: string) => void; onChanged: () => void }) {
  const path = `conversations/${d.id}`;
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [note, setNote] = useState('');
  const [sug, setSug] = useState<Suggestion | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [quote, setQuote] = useState(false);
  const [tags, setTags] = useState((d.tags ?? []).join(', '));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void connectApi<NoteRow[]>(`${path}/notes`).then((r) => { if (alive) setNotes(r); }).catch(() => undefined);
    void connectApi<History>(`${path}/history`).then((r) => { if (alive) setHistory(r); }).catch(() => undefined);
    return () => { alive = false; };
  }, [path]);

  const act = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ text: ok, bad: false });
      onChanged();
    } catch (e) {
      setMsg({ text: connectErrorText(e), bad: true });
    } finally {
      setBusy(false);
    }
  }, [onChanged]);

  return (
    <View style={base.gap}>
      <TopNote text={msg?.text} tone={msg?.bad ? 'bad' : 'good'} />
      {!!d.sentiment && d.sentiment !== 'NEUTRAL' && <Txt kind="muted">Advisory sentiment: {d.sentiment.toLowerCase()}{d.sentimentReason ? ` · ${d.sentimentReason}` : ''}. This is a signal, not a verified fact.</Txt>}

      {d.flags.ai && (
        <Box>
          <Split><Txt kind="strong">Connect AI</Txt><Btn label="Suggest reply" disabled={busy} onPress={() => void act(async () => setSug(await connectApi<Suggestion>(`${path}/suggestions`)))} /></Split>
          {sug && (
            <>
              <Txt kind="muted">Detected: {sug.intentLabel} ({Math.round(sug.confidence * 100)}%){sug.injectionFlagged ? ' · suspicious instructions ignored' : ''}</Txt>
              {!!sug.escalate && <Row><Chip text={`Needs a person: ${lower(sug.escalate)}`} tone="hot" /></Row>}
              {sug.drafts.map((x, i) => (
                <Box key={i}>
                  <Txt>{x.text}</Txt>
                  <Split><View style={base.grow}><Txt kind="muted">{x.source === 'LLM' ? 'AI draft (checked against your data)' : x.source === 'RULES' ? 'From your verified salon data' : 'Template'}</Txt></View><Btn label="Use" kind="primary" onPress={() => onUseDraft(x.text)} /></Split>
                </Box>
              ))}
              {!sug.aiAvailable && <Txt kind="muted">No AI provider is configured; suggestions come from your salon data and templates.</Txt>}
            </>
          )}
          <Row><Btn label="Summarise conversation" disabled={busy} onPress={() => void act(async () => setSummary((await connectApi<{ summary: string }>(`${path}/summary`, 'POST')).summary))} /></Row>
          {!!(summary ?? d.summary) && <Txt kind="muted">{summary ?? d.summary}</Txt>}
        </Box>
      )}

      <Box>
        <Txt kind="strong">Handling</Txt>
        {d.canAssign && <Select label="Assigned to" value={d.assignedToUserId ?? ''} onChange={(id) => void act(() => connectApi(`${path}/assign`, 'POST', { userId: id || null }), 'Assignment saved')} options={[{ id: '', label: 'Unassigned' }, ...(d.staff ?? []).map((x) => ({ id: x.userId, label: `${x.name} (${x.role.toLowerCase()})` }))]} />}
        <Select label="Priority" value={d.priority ?? 'NORMAL'} onChange={(priority) => void act(() => connectApi(path, 'PATCH', { priority }))} options={[{ id: 'NORMAL', label: 'Normal' }, { id: 'HIGH', label: 'High' }, { id: 'URGENT', label: 'Urgent' }]} />
        <Input label="Tags (comma separated)" value={tags} onChange={setTags} />
        <Row>
          <Btn label="Save tags" disabled={busy || words(tags).join() === (d.tags ?? []).join()} onPress={() => void act(() => connectApi(path, 'PATCH', { tags: words(tags) }), 'Tags saved')} />
          <Btn label="Mark resolved" disabled={busy} onPress={() => void act(() => connectApi(path, 'PATCH', { resolved: true }), 'Marked resolved')} />
          {d.flags.actions && d.card?.kind === 'SALON_BOOKING' && <Btn label="Offer other times" disabled={busy} onPress={() => void act(() => connectApi(`${path}/actions`, 'POST', { kind: 'RESCHEDULE' }), 'Available times sent to the customer')} />}
          {d.flags.quotations && (d.role === 'OWNER' || d.role === 'MANAGER') && <Btn label="Send a quotation" onPress={() => setQuote((x) => !x)} />}
        </Row>
        {quote && <QuoteForm path={path} onDone={() => { setQuote(false); setMsg({ text: 'Quotation sent', bad: false }); onChanged(); }} />}
      </Box>

      <Box>
        <Txt kind="strong">Internal notes</Txt>
        <Txt kind="muted">Only your team sees these.</Txt>
        {notes.map((n) => <Txt key={n.id} kind="muted">{n.author} · {whenLabel(n.at)}{'\n'}{n.body}</Txt>)}
        <Input label="Add a note" value={note} onChange={setNote} max={2000} />
        <Row><Btn label="Add" kind="primary" disabled={busy || !note.trim()} onPress={() => void act(async () => { setNotes(await connectApi<NoteRow[]>(`${path}/notes`, 'POST', { body: note.trim() })); setNote(''); })} /></Row>
      </Box>

      {history && (
        <Box>
          <Txt kind="strong">Visits at your salon: {history.totalVisits} completed</Txt>
          {history.visits.slice(0, 5).map((v) => <Txt key={v.reference} kind="muted">{whenLabel(v.at)} · {v.services.join(', ')} · {formatPaise(v.totalPaise)} · {v.status.toLowerCase()}</Txt>)}
        </Box>
      )}
    </View>
  );
}

const n = (s: string) => Math.max(0, Number(s) || 0);
const LINE = { name: '', quantity: '1', rupees: '', minutes: '30' };
function QuoteForm({ path, onDone }: { path: string; onDone: () => void }) {
  const [title, setTitle] = useState('Custom package');
  const [lines, setLines] = useState([LINE]);
  const [discount, setDiscount] = useState('');
  const [tax, setTax] = useState('');
  const [terms, setTerms] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const used = lines.filter((l) => l.name.trim());
  const subtotal = used.reduce((sum, l) => sum + Math.round(n(l.rupees) * 100) * (n(l.quantity) || 1), 0);
  const after = subtotal - Math.min(Math.round(n(discount) * 100), subtotal);
  const total = after + Math.round((after * n(tax)) / 100);
  const set = (i: number, p: Partial<typeof LINE>) => setLines((all) => all.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const send = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      await connectApi(`${path}/quotations`, 'POST', {
        title: title.trim(), items: used.map((l) => ({ name: l.name.trim(), quantity: n(l.quantity) || 1, unitPaise: Math.round(n(l.rupees) * 100), durationMinutes: n(l.minutes) || 30 })),
        discountPaise: Math.round(n(discount) * 100), taxPercent: n(tax), validDays: 7, terms: terms.trim() || undefined,
      });
      onDone();
    } catch (e) {
      setErr(connectErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box>
      <Input label="Title" value={title} onChange={setTitle} max={120} />
      {lines.map((l, i) => (
        <View key={i} style={base.gap}>
          <Input label={`Service ${i + 1}`} value={l.name} onChange={(name) => set(i, { name })} max={120} />
          <View style={base.pair}>
            <View style={base.grow}><Input label="Quantity" value={l.quantity} keyboard="number-pad" onChange={(quantity) => set(i, { quantity })} /></View>
            <View style={base.grow}><Input label="Price ₹" value={l.rupees} keyboard="decimal-pad" onChange={(rupees) => set(i, { rupees })} /></View>
          </View>
        </View>
      ))}
      <Row><Btn label="Add line" onPress={() => setLines((x) => [...x, LINE])} /></Row>
      <View style={base.pair}>
        <View style={base.grow}><Input label="Discount ₹" value={discount} keyboard="decimal-pad" onChange={setDiscount} /></View>
        <View style={base.grow}><Input label="Tax %" value={tax} keyboard="decimal-pad" onChange={setTax} /></View>
      </View>
      <Input label="Terms" value={terms} onChange={setTerms} max={1000} />
      <Txt kind="muted">Total shown to the customer: {formatPaise(total)} (calculated again by the server).</Txt>
      {err && <Note text={err} tone="bad" />}
      <Row><Btn label="Send quotation" kind="primary" disabled={busy || !used.length || !title.trim()} onPress={() => void send()} /></Row>
    </Box>
  );
}
