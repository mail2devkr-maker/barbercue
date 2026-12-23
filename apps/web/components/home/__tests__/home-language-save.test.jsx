const mockAuth = { user: null, refreshMe: jest.fn(async () => {}) };
const mockFetch = jest.fn(async () => ({}));
jest.mock('next/navigation', () => ({ useRouter: () => ({}), usePathname: () => '/home-services', useSearchParams: () => new URLSearchParams() }));
jest.mock('../../../lib/auth-context', () => ({ useAuth: () => mockAuth }));
jest.mock('../../../lib/api', () => ({ ApiError: class extends Error {}, apiFetch: (...a) => mockFetch(...a) }));

const { act, create } = require('react-test-renderer');
const { LangSwitch } = require('../HomeUi');

const saved = {};
const HINDI = ['auth/language', { method: 'PATCH', body: '{"language":"HI"}' }];
let view;
const show = async () => act(async () => { if (view) view.update(<LangSwitch />); else view = create(<LangSwitch />); });
const press = (label) => act(async () => { view.root.findAllByType('button').find((b) => b.children.join('') === label).props.onClick(); });

beforeAll(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.window = { localStorage: { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; }, removeItem: (k) => { delete saved[k]; } } };
});
afterAll(() => { delete global.window; });

it('saves the picked language to the account, also when it was picked before sign-in', async () => {
  await show();
  await press('हिन्दी');
  expect(saved['fq-home-lang']).toBe('"hi"');
  expect(mockFetch).not.toHaveBeenCalled(); // signed out: nothing to save to yet

  mockFetch.mockRejectedValueOnce(new Error('offline'));
  mockAuth.user = { preferredLanguage: 'EN' };
  await show();
  expect(mockFetch.mock.calls).toEqual([HINDI]);
  expect(saved['fq-home-lang-unsaved']).toBe('"hi"'); // a failure is kept for the next visit

  view.unmount();
  view = null;
  await show();
  expect(mockFetch.mock.calls).toEqual([HINDI, HINDI]);
  expect(mockAuth.refreshMe).toHaveBeenCalledTimes(1);

  mockAuth.user = { preferredLanguage: 'HI' };
  await show();
  expect(JSON.parse(saved['fq-home-lang-unsaved'] ?? 'null')).toBeNull();

  // Changing it later somewhere else is respected: nothing is written back.
  mockAuth.user = { preferredLanguage: 'EN' };
  await show();
  expect(mockFetch).toHaveBeenCalledTimes(2);
});
