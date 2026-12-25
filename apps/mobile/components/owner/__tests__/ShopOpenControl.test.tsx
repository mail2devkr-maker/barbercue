import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { SalonSetupErrorCode, type SalonWorkplaceDto } from '@barbercue/shared';
import { ShopOpenControl } from '../ShopOpenControl';

jest.mock('../../../lib/language-context', () => ({ useLanguage: () => ({ language: 'EN', t: { closeShop: 'Close shop', openShop: 'Open shop', statusPrefix: 'Status: ', activeService: 'Active service', activeChair: 'Active chair', activeBarber: 'Active barber' } }) }));
jest.mock('../../../lib/api', () => ({
  apiFetch: jest.fn(),
  ApiError: class ApiError extends Error { code: string; details: unknown; constructor(message: string, c: string, d: unknown) { super(message); this.code = c; this.details = d; } },
}));
const { apiFetch, ApiError } = jest.requireMock('../../../lib/api') as { apiFetch: jest.Mock; ApiError: new (m: string, c: string, d: unknown) => Error };
const salon = (over = {}) => ({ id: 's1', name: 'Studio', status: 'ACTIVE', isClosedForToday: false, ...over }) as SalonWorkplaceDto;
beforeEach(() => apiFetch.mockReset());

it('closes and opens the shop through the same endpoint as before', async () => {
  const onChanged = jest.fn();
  apiFetch.mockResolvedValueOnce({ status: 'SUSPENDED', isClosedForToday: false }).mockResolvedValueOnce({ status: 'ACTIVE', isClosedForToday: false });
  const view = await render(<ShopOpenControl salon={salon()} onChanged={onChanged} />);
  await fireEvent.press(view.getByText('Close shop'));
  await fireEvent.press(await view.findByText('Open shop'));
  await view.findByText('Close shop');
  expect(apiFetch.mock.calls.map(([path, o]) => [path, o.method, JSON.parse(o.body)])).toEqual([
    ['dashboard/salons/s1/status', 'PATCH', { status: 'SUSPENDED' }],
    ['dashboard/salons/s1/status', 'PATCH', { status: 'ACTIVE' }],
  ]);
  expect(onChanged).toHaveBeenCalledTimes(2);
});

it('shows what is missing when the shop is not ready to open', async () => {
  apiFetch.mockRejectedValueOnce(new ApiError('Finish the setup first.', SalonSetupErrorCode.SALON_SETUP_INCOMPLETE, { hasActiveService: true, hasActiveChair: false, hasActiveStaff: true }));
  const view = await render(<ShopOpenControl salon={salon({ status: 'DRAFT' })} onChanged={jest.fn()} />);
  await fireEvent.press(view.getByText('Open shop'));
  expect(await view.findByText('Finish the setup first.')).toBeTruthy();
  expect(view.getByText('○ Active chair')).toBeTruthy();
  expect(view.getByText('✓ Active service')).toBeTruthy();
});
