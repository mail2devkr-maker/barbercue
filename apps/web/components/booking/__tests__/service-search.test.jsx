import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { ServiceStep } from '../ServiceStep';

const service = (id, name, category, price = 500) => ({ id, salonId: 's1', name, category, durationMinutes: 30, price, isActive: true });
const services = [
  service('a', 'Avl Manicure / Pedicure', 'Nails', 800),
  service('b', 'Back Full Bleach / D-Tan', 'Skin', 600),
  service('c', 'Back Full Wax (Normal / Rica)', 'Waxing'),
  service('d', 'Gents Hair Cut', 'Hair', 200),
  service('e', 'Champi (Oil Head Massage)', 'Massage', 150),
];

const textOf = (node) => (typeof node === 'string' ? node : (node.children ?? []).map(textOf).join(''));
const listedNames = (tree) =>
  tree.root
    .findAll((n) => n.type === 'button' && n.props['aria-pressed'] !== undefined && n.props['data-category-chip'] === undefined)
    .map((b) => textOf(b.findAll((n) => n.type === 'span')[1]));

function renderStep(selectedServiceIds = []) {
  let tree;
  act(() => {
    tree = TestRenderer.create(
      <ServiceStep services={services} selectedServiceIds={selectedServiceIds} onToggle={jest.fn()} currency="INR" countryCode="IN" />,
    );
  });
  const search = () => tree.root.find((n) => n.type === 'input' && n.props.type === 'search');
  const type = (value) => act(() => search().props.onChange({ target: { value } }));
  return { tree, search, type };
}

describe('booking service search', () => {
  it('lists every service until the customer types', () => {
    const { tree } = renderStep();
    expect(listedNames(tree)).toEqual(services.map((s) => s.name));
    expect(textOf(tree.root)).toContain('5 services');
  });

  it('filters by category chip', () => {
    const { tree } = renderStep();
    const chip = tree.root.find((n) => n.type === 'button' && n.props['data-category-chip'] !== undefined && textOf(n).startsWith('Hair'));
    act(() => chip.props.onClick());
    expect(listedNames(tree)).toEqual(['Gents Hair Cut']);
  });

  it('narrows the list from a few letters and understands synonyms', () => {
    const { tree, type } = renderStep();
    type('ma');
    expect(listedNames(tree)).toEqual(['Avl Manicure / Pedicure', 'Champi (Oil Head Massage)']);
    expect(textOf(tree.root)).toContain('2 of 5 services');
    type('head massage');
    expect(listedNames(tree)).toEqual(['Champi (Oil Head Massage)']);
    type('haircut');
    expect(listedNames(tree)).toEqual(['Gents Hair Cut']);
  });

  it('keeps a selected service in the cart while the search hides it', () => {
    const { tree, type } = renderStep(['a']);
    type('wax');
    expect(listedNames(tree)).toEqual(['Back Full Wax (Normal / Rica)']);
    const cart = tree.root.find((n) => n.props['aria-label'] === 'Service cart');
    expect(textOf(cart)).toContain('Avl Manicure / Pedicure');
  });

  it('shows a friendly empty state and clears with one tap or Escape', () => {
    const { tree, type, search } = renderStep();
    type('zzz');
    expect(listedNames(tree)).toEqual([]);
    expect(textOf(tree.root)).toContain('No services match “zzz”.');
    const showAll = tree.root.find((n) => n.type === 'button' && textOf(n) === 'Show all services');
    act(() => showAll.props.onClick());
    expect(listedNames(tree)).toHaveLength(5);
    type('wax');
    act(() => search().props.onKeyDown({ key: 'Escape', preventDefault() {} }));
    expect(search().props.value).toBe('');
    expect(listedNames(tree)).toHaveLength(5);
  });
});

describe('shop offer prices on the service list', () => {
  const list = (percent) => {
    let tree;
    act(() => {
      tree = TestRenderer.create(
        <ServiceStep services={services} selectedServiceIds={[]} onToggle={jest.fn()} currency="INR" countryCode="IN" onlineBookingDiscountPercent={percent}
          serviceOffers={[{ serviceId: 'd', offerId: 'o1', offerPrice: 160, saving: 40 }]} />,
      );
    });
    return tree;
  };

  it('strikes the usual price and shows the offer price only for covered services', () => {
    const tree = list(0);
    const struck = tree.root.findAllByType('s');
    expect(struck.map(textOf)).toEqual(['₹200']);
    expect(textOf(struck[0].parent)).toContain('₹160');
  });

  it('stays with the usual price when the website discount is larger', () => {
    expect(list(30).root.findAllByType('s')).toHaveLength(0);
  });
});
