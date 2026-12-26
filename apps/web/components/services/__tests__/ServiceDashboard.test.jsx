import React, { act, useState } from 'react';
import TestRenderer from 'react-test-renderer';
import { ServiceDashboard } from '../ServiceDashboard';

jest.mock('../../ui/Button', () => ({ Button: ({ children, variant, fullWidth, ...props }) => <button {...props}>{children}</button> }));
jest.mock('../../editorial/EditorialImage', () => ({ EditorialImage: ({ id }) => <i data-artwork={id} /> }));
jest.mock('../../../lib/use-speech', () => ({ useSpeechInput: () => ({ supported: false, listening: false, error: null, start() {}, stop() {} }) }));

const menu = [
  { id: 'mh', name: "Men's Haircut", category: 'Hair', price: 200, durationMinutes: 30 },
  { id: 'wh', name: "Women's Haircut", category: 'Hair', price: 500, durationMinutes: 45 },
  { id: 'bt', name: 'Beard Trim', category: 'Beard & Shaving', price: 100, durationMinutes: 15 },
  { id: 'fa', name: 'Fruit Facial', category: 'Skin Care', price: 900, durationMinutes: 60 },
  { id: 'wx', name: 'Full Arms Waxing', category: 'Rica Wax', price: 350, durationMinutes: 25 },
  { id: 'kh', name: 'Kids Haircut', category: 'Hair', price: 150, durationMinutes: 20 },
];

const textOf = (node) => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
let tree;
const onContinue = jest.fn();
function Harness({ initial = [], ...props }) {
  const [ids, setIds] = useState(initial);
  return (
    <ServiceDashboard services={menu} currency="INR" countryCode="IN" maxServices={10} selectedServiceIds={ids}
      onToggle={(id) => setIds((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]))}
      onContinue={onContinue} {...props} />
  );
}
const render = (props) => act(async () => { tree = TestRenderer.create(<Harness {...props} />); });
const has = (name) => (node) => typeof node.type === 'string' && String(node.props.className ?? '').split(' ').includes(name);
const cards = () => tree.root.findAll(has('card'));
const names = () => cards().map((card) => textOf(card.find(has('name'))));
const button = (text) => tree.root.findAllByType('button').find((b) => textOf(b).startsWith(text) || b.props['aria-label'] === text);
const cart = () => tree.root.findByProps({ 'aria-label': 'Service cart' });
const select = (label) => tree.root.findAll((n) => n.type === 'label' && textOf({ children: n.children.slice(0, 1) }).startsWith(label))[0].findByType('select');
const pick = (label, value) => act(async () => select(label).props.onChange({ target: { value } }));
const type = (value) => act(async () => tree.root.findByProps({ type: 'search' }).props.onChange({ target: { value } }));
const press = (node) => act(async () => node.props.onClick());

beforeEach(() => { globalThis.IS_REACT_ACT_ENVIRONMENT = true; onContinue.mockClear(); });
afterEach(async () => { await act(async () => tree.unmount()); });

it('searches with typos and offers a way back when nothing matches', async () => {
  await render();
  await type('hairct');
  expect(names()).toEqual(expect.arrayContaining(["Men's Haircut", "Women's Haircut", 'Kids Haircut']));
  expect(names()).not.toContain('Beard Trim');
  await type('zzzz');
  expect(cards()).toHaveLength(0);
  await press(button('Show all services'));
  expect(cards()).toHaveLength(menu.length);
});

it('filters by gender: Men keeps unisex services and drops women and kids', async () => {
  await render();
  await pick('Gender', 'MEN');
  expect(names()).toEqual(expect.arrayContaining(["Men's Haircut", 'Fruit Facial']));
  expect(names()).not.toContain("Women's Haircut");
  expect(names()).not.toContain('Kids Haircut');
});

it('filters by category, price and duration together, and Reset clears them all', async () => {
  await render();
  const hair = tree.root.findAll((n) => n.type === 'button' && n.props['data-category-chip'] !== undefined).find((n) => textOf(n).startsWith('Hair'));
  await press(hair);
  expect(names()).toEqual(expect.arrayContaining(["Men's Haircut", "Women's Haircut"]));
  expect(names()).not.toContain('Fruit Facial');
  const before = names().length;
  const price = select('Price').findAllByType('option')[1].props.value;
  await pick('Price', price);
  expect(names().length).toBeLessThan(before);
  await press(button('↺'));
  expect(names()).toHaveLength(menu.length);
});

it('sorts by price and by duration, both ways', async () => {
  await render();
  await pick('Sort by', 'price-asc');
  expect(names()[0]).toBe('Beard Trim');
  await pick('Sort by', 'price-desc');
  expect(names()[0]).toBe('Fruit Facial');
  await pick('Sort by', 'duration-asc');
  expect(names()[0]).toBe('Beard Trim');
  await pick('Sort by', 'duration-desc');
  expect(names()[0]).toBe('Fruit Facial');
});

it('keeps the summary in step with the selection, and Clear all empties it', async () => {
  await render();
  expect(button('Continue').props.disabled).toBe(true);
  await press(cards().find((c) => textOf(c).includes("Men's Haircut")));
  await press(cards().find((c) => textOf(c).includes('Beard Trim')));
  expect(textOf(cart())).toContain('300');
  expect(textOf(cart())).toContain('45 min total');
  await press(button('Continue'));
  expect(onContinue).toHaveBeenCalledTimes(1);
  await press(tree.root.findByProps({ 'aria-label': "Remove Men's Haircut from cart" }));
  expect(textOf(cart())).toContain('15 min total');
  await press(button('Clear all'));
  expect(textOf(cart())).toContain('Your Services (0)');
});

it('stops at the limit but still lets a chosen service be removed', async () => {
  await render({ maxServices: 2, initial: ['mh', 'bt'] });
  expect(cards().filter((c) => c.props.disabled)).toHaveLength(menu.length - 2);
  expect(cards().find((c) => textOf(c).includes('Beard Trim')).props.disabled).toBe(false);
  expect(JSON.stringify(tree.toJSON())).toContain('You can select up to ');
});

it('hides Quick Picks and the popularity sort without real booking history', async () => {
  await render();
  expect(tree.root.findAll(has('quick'))).toHaveLength(0);
  expect(select('Sort by').findAllByType('option').map((o) => o.props.value)).not.toContain('popularity');
});

it('shows Quick Picks from booking history, ignoring services no longer offered', async () => {
  await render({ popularIds: ['fa', 'gone', 'bt'] });
  const quick = tree.root.findAll(has('quickCard'));
  expect(quick.map((q) => textOf(q.find(has('quickName'))))).toEqual(['Fruit Facial', 'Beard Trim']);
  expect(names().slice(0, 2)).toEqual(['Fruit Facial', 'Beard Trim']); // popularity leads by default
  await press(quick[0]);
  expect(textOf(cart())).toContain('Fruit Facial');
});

it('switches between grid and list', async () => {
  await render();
  await act(async () => tree.root.findByProps({ type: 'radio', value: 'list' }).props.onChange());
  expect(tree.root.findByProps({ 'data-layout': 'list' })).toBeDefined();
});

const artwork = (node) => node.findAll((n) => n.props['data-artwork'] !== undefined).map((n) => n.props['data-artwork']);
const cardOf = (name) => cards().find((c) => textOf(c.find(has('name'))) === name);

it('shows a picture of each kind of service on cards, Quick Picks and the cart, and says it is illustrative', async () => {
  await render({ popularIds: ['bt'], initial: ['fa'] });
  expect(artwork(cardOf("Men's Haircut"))).toEqual(['service-classic-haircut']);
  expect(artwork(cardOf("Women's Haircut"))).toEqual(['service-womens-haircut']);
  expect(artwork(tree.root.find(has('quickCard')))).toEqual(['beard-flagship']);
  expect(artwork(cart())).toEqual(['process-facial']);
  expect(JSON.stringify(tree.toJSON())).toContain('not this salon’s own work');
  await act(async () => tree.root.findByProps({ type: 'radio', value: 'list' }).props.onChange());
  expect(artwork(cardOf('Beard Trim'))).toEqual(['beard-flagship']);
});

it('keeps the icon, with no description, where no picture fits', async () => {
  await render();
  for (const name of ['Full Arms Waxing', 'Kids Haircut']) {
    expect(artwork(cardOf(name))).toEqual([]);
    expect(cardOf(name).props['aria-describedby']).toBeUndefined();
  }
  const card = cardOf('Beard Trim');
  expect(card.find(has('thumb')).props.id).toBe(card.props['aria-describedby']);
});

it('does not mention photos when a menu has none', async () => {
  await render({ services: [menu[4]] });
  expect(JSON.stringify(tree.toJSON())).not.toContain('illustrative');
});

it('labels cross-salon amounts as "From", since no salon is chosen yet', async () => {
  const services = [{ id: 'k', name: 'Haircut', category: 'Hair', price: 100, priceMax: 400, durationMinutes: 20, durationMax: 45, salonCount: 3 }];
  await render({ variant: 'catalogue', services, initial: ['k'] });
  expect(textOf(cards()[0])).toContain('From ');
  expect(textOf(cards()[0])).toContain('20–45 min');
  expect(textOf(cards()[0])).toContain('3 salons');
  expect(textOf(cart())).toContain('you’ll see exact prices next');
});
