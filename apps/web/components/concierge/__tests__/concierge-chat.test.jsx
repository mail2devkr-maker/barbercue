import React from 'react';
import { act, create } from 'react-test-renderer';
import { ConciergeChat, FastQueConcierge } from '../ConciergeChat';
import { Inbox } from '../Inbox';

global.IS_REACT_ACT_ENVIRONMENT = true;
let mockPath = '/';
jest.mock('next/navigation', () => ({ usePathname: () => mockPath }));
jest.mock('../../../lib/auth-context', () => ({ useAuth: () => ({ user: null, status: 'guest' }) }));
jest.mock('../../../lib/dashboard-flags', () => ({ ...jest.requireActual('../../../lib/dashboard-flags'), conciergeEnabled: () => mockOn }));
jest.mock('../../../lib/voice-conversation', () => ({ recognizerCtor: () => null }));
let mockOn = true;
const mockApi = jest.fn();
jest.mock('../../../lib/api', () => ({
  ApiError: class extends Error { constructor(status, body) { super(body.error.message); this.status = status; } },
  apiFetch: (...a) => mockApi(...a), apiFetchBlob: jest.fn(),
}));

const msg = (seq, author, text, extra = {}) => ({ id: `m${seq}`, seq, author, text, cards: [], actions: [], hasImage: false, status: 'SENT', at: '2026-12-26T09:00:00.000Z', ...extra });
const chat = (messages, extra = {}) => ({ conversationId: 'c1', token: 'chat-key', state: 'AI', assistantName: 'FastQue Assistant', salon: { id: 's1', name: 'Glow Studio' }, signedIn: false, messages, ...extra });
let enabled;
let sendFails;
const sends = () => mockApi.mock.calls.filter(([p, o]) => p.startsWith('concierge/chat/c1/messages') && o.method === 'POST').map(([, o]) => ({ ...JSON.parse(o.body), headers: o.headers }));
const flush = () => act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); });
const text = (r) => JSON.stringify(r.toJSON());
const button = (r, label) => r.root.findAll((n) => n.type === 'button' && (n.props['aria-label'] === label || JSON.stringify(n.props.children)?.includes(label)))[0];
const mount = async (el) => { let r; await act(async () => { r = create(el); }); await flush(); return r; };
let trees = [];

beforeEach(() => {
  mockApi.mockReset();
  Object.assign(global, { window: global, sessionStorage: (() => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, removeItem: (k) => { delete m[k]; } }; })() });
  global.document = { visibilityState: 'visible', documentElement: { lang: 'en-IN' } };
  mockOn = true; enabled = true; sendFails = false; mockPath = '/'; trees = [];
  mockApi.mockImplementation(async (path, o = {}) => {
    if (path.startsWith('concierge/chat/available')) return { enabled, assistantName: 'FastQue Assistant', images: false, voice: false };
    if (path === 'concierge/chat') return chat([msg(1, 'AI', 'Hi, I am an automated assistant.')]);
    if (path.includes('/messages')) {
      if (sendFails) throw new Error('network');
      return chat([msg(2, 'CUSTOMER', JSON.parse(o.body).text ?? 'Haircut'), msg(3, 'AI', 'Haircut is ₹250.', { actions: [{ id: 'svc:1', label: 'Book haircut' }] })]);
    }
    return {};
  });
});
afterEach(() => act(async () => { trees.forEach((t) => t.unmount()); }));

const open = async () => {
  const r = await mount(<ConciergeChat salonId="s1" />);
  trees.push(r);
  await act(async () => { button(r, 'Ask or book by chat').props.onClick(); });
  await flush();
  return r;
};
const say = async (r, words) => {
  if (words) await act(async () => { r.root.findByProps({ id: 'cg-text' }).props.onChange({ target: { value: words } }); });
  await act(async () => { r.root.findByType('form').props.onSubmit({ preventDefault() {} }); });
  await flush();
};

it('shows nothing while switched off, and asks the server nothing', async () => {
  mockOn = false;
  const r = await mount(<ConciergeChat salonId="s1" />);
  expect(r.toJSON()).toBeNull();
  expect(mockApi).not.toHaveBeenCalled();
});
it('shows nothing for a salon the server has not opened it for', async () => {
  enabled = false;
  expect((await mount(<ConciergeChat salonId="s1" />)).toJSON()).toBeNull();
});
it('opens FastQue\'s own chat on the home and city pages only', async () => {
  for (const [path, seen] of [['/', true], ['/in/delhi', true], ['/in/delhi/glow-studio', false], ['/dashboard/salons', false], ['/login', false]]) {
    mockPath = path;
    const r = await mount(<FastQueConcierge />);
    trees.push(r);
    expect([path, r.toJSON() !== null]).toEqual([path, seen]);
  }
});
it('sends with the chat key, shows the answer and presses its button', async () => {
  const r = await open();
  expect(text(r)).toContain('Automated assistant');
  await say(r, 'haircut price');
  expect(sends()[0]).toMatchObject({ text: 'haircut price', headers: { 'x-concierge-token': 'chat-key' } });
  expect(text(r)).toContain('Haircut is ₹250.');
  await act(async () => { button(r, 'Book haircut').props.onClick(); });
  await flush();
  expect(sends()[1]).toMatchObject({ action: 'svc:1' });
});
it('keeps the words after a failure and repeats them with the same id', async () => {
  const r = await open();
  sendFails = true;
  await say(r, 'book me');
  expect(r.root.findByProps({ id: 'cg-text' }).props.value).toBe('book me');
  expect(r.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
  sendFails = false;
  await say(r);
  expect(sends()).toHaveLength(2);
  expect(sends()[1].clientMessageId).toBe(sends()[0].clientMessageId);
  await say(r, 'book me');
  expect(sends()[2].clientMessageId).not.toBe(sends()[0].clientMessageId);
});
it('shows the owner a chat\'s reason in plain words, not the code', async () => {
  const item = { id: 'c1', channel: 'WEB', state: 'HUMAN', who: 'Website visitor', lastText: 'help', lastAt: '2026-12-26T09:00:00.000Z', needsHuman: true, reason: 'ASKED_FOR_PERSON', windowOpen: true };
  mockApi.mockImplementation(async (path) => (/inbox\/c1$/.test(path) ? { ...chat([msg(1, 'CUSTOMER', '<img src=x> help')], { state: 'HUMAN' }), channel: 'WEB', needsHuman: true, reason: 'ASKED_FOR_PERSON', contactPhone: null, windowOpen: true } : { items: [item], nextCursor: null }));
  const r = await mount(<Inbox base="salons/s1/inbox" />);
  trees.push(r);
  await act(async () => { r.root.findAll((n) => n.type === 'button' && n.findAll((c) => c.children?.includes?.('Website visitor')).length)[0].props.onClick(); });
  await flush();
  expect(text(r)).toContain('Asked for a person');
  expect(text(r)).not.toContain('ASKED_FOR_PERSON');
  expect(r.root.findAllByType('img')).toHaveLength(0);
});

it('keeps the call button while waiting for a person, and dials nothing but a phone number', async () => {
  const r = await open();
  const call = { id: 'call', label: 'Call +91 00000 12345', href: 'tel:+910000012345', primary: true };
  mockApi.mockImplementation(async () => chat([msg(2, 'AI', 'I have passed this to the salon.', { actions: [call] }), msg(3, 'CUSTOMER', 'hello?')], { state: 'HUMAN' }));
  await say(r, 'hello?');
  expect(r.root.findAll((n) => n.type === 'a').map((n) => n.props.href)).toEqual(['tel:+910000012345']);
  mockApi.mockImplementation(async () => chat([msg(4, 'AI', 'x', { actions: [{ ...call, href: 'tel:*21*123#' }, { ...call, id: 'j', href: 'javascript:alert(1)' }] })]));
  await say(r, 'again');
  expect(r.root.findAll((n) => n.type === 'a')).toHaveLength(1);
});
