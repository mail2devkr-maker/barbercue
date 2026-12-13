/// <reference types="jest" />
import { act, createElement } from 'react';
import { Text } from 'react-native';
import TestRenderer from 'react-test-renderer';
import { TwoPaneFilters, FilterOption } from '../TwoPaneFilters';

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View };
});

function textOf(instance: any): string {
  return (instance.children ?? []).map((c: any) => (typeof c === 'string' ? c : textOf(c))).join('');
}

it('shows the tabs on the left and only the active tab\'s options on the right', async () => {
  const pick = jest.fn();
  let tree!: ReturnType<typeof TestRenderer.create>;
  await act(async () => {
    tree = TestRenderer.create(
      createElement(TwoPaneFilters, {
        visible: true,
        title: 'Filters',
        onClose: jest.fn(),
        onClear: jest.fn(),
        onApply: jest.fn(),
        clearLabel: 'Clear all',
        applyLabel: 'Show results',
        closeLabel: 'Close',
        tabs: [
          { id: 'service', label: 'Service', content: createElement(Text, null, 'SERVICE OPTIONS') },
          { id: 'price', label: 'Price', active: true, content: createElement(FilterOption, { label: 'Up to ₹300', selected: false, onPress: pick }) },
        ],
      }),
    );
  });
  expect(textOf(tree.root)).toContain('SERVICE OPTIONS');
  expect(textOf(tree.root)).not.toContain('Up to ₹300');
  await act(async () => tree.root.findAll((n: any) => n.props.testID === 'filter-tab-price' && typeof n.props.onPress === 'function')[0].props.onPress());
  expect(textOf(tree.root)).not.toContain('SERVICE OPTIONS');
  const option = tree.root.findAll((n: any) => n.props.accessibilityRole === 'radio' && typeof n.props.onPress === 'function')[0];
  await act(async () => option.props.onPress());
  expect(pick).toHaveBeenCalled();
  await act(async () => tree.unmount());
});
