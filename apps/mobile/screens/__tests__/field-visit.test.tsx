import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

let mockState: Record<string, unknown> = {};
const mockTake = jest.fn();
const mockSubmit = jest.fn();
const mockAccept = jest.fn();
let mockFix: ((l: unknown) => void) | null = null;
jest.mock('../../lib/field/field-tracking', () => ({
  getFieldState: () => mockState,
  subscribeFieldState: () => () => undefined,
  clock: () => '7:00 pm',
  submitVisit: (...a: unknown[]) => mockSubmit(...a),
  acceptFieldNotice: (...a: unknown[]) => mockAccept(...a),
}));
jest.mock('../../lib/api', () => ({ ApiError: class ApiError extends Error {} }));
jest.mock('../../lib/auth-context', () => ({ useAuth: () => ({ user: { id: 'e1' } }) }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: jest.fn() }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'capture-1' }));
jest.mock('expo-location', () => ({
  Accuracy: { Highest: 5 },
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
  watchPositionAsync: jest.fn(async (_o: unknown, cb: (l: unknown) => void) => { mockFix = cb; return { remove: jest.fn() }; }),
}));
jest.mock('expo-camera', () => {
  const { forwardRef, useImperativeHandle, useEffect, createElement } = require('react');
  const { View } = require('react-native');
  return {
    useCameraPermissions: () => [{ granted: true }, jest.fn()],
    CameraView: forwardRef((p: { onCameraReady: () => void }, ref: unknown) => {
      useImperativeHandle(ref, () => ({ takePictureAsync: mockTake, getAvailablePictureSizesAsync: async () => ['1920x1080'] }));
      useEffect(() => { p.onCameraReady(); }, []);
      return createElement(View, { testID: 'camera' });
    }),
  };
});
jest.mock('../../components/ui', () => {
  const { createElement } = require('react');
  const { Pressable, Text, View } = require('react-native');
  return {
    PremiumButton: ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) => createElement(Pressable, { accessibilityRole: 'button', accessibilityLabel: title, onPress, disabled }, createElement(Text, null, title)),
    PremiumCard: ({ children }: { children: React.ReactNode }) => createElement(View, null, children),
    PremiumScreen: ({ children }: { children: React.ReactNode }) => createElement(View, null, children),
  };
});

import CaptureVisitScreen from '../employee/CaptureVisitScreen';
import { FieldStatusCard } from '../../components/employee/FieldStatusCard';

const me = { hours: { start: '10:00', end: '19:00', days: [1, 2] }, nextStartAt: '2026-12-24T04:30:00.000Z', notice: { points: ['Point one'], locationRetentionDays: 90 } };
const base = { me, gpsEnabled: true, permission: 'GRANTED', endsAt: 'x', waiting: 0, waitingVisits: 0, error: null };
const buttons = () => screen.getAllByRole('button').map((b) => b.props.accessibilityLabel);

beforeEach(() => { jest.clearAllMocks(); mockFix = null; });

describe('what the employee sees', () => {
  it('shows that location is on and offers only the capture button', async () => {
    mockState = { ...base, phase: 'on' };
    await render(<FieldStatusCard userId="e1" onCapture={jest.fn()} />);
    expect(screen.getByText('Location is on')).toBeTruthy();
    expect(buttons()).toEqual(['Capture Salon Visit']);
  });
  it('shows nothing for employees who are not switched on', async () => {
    mockState = { ...base, phase: 'hidden' };
    await render(<FieldStatusCard userId="e1" onCapture={jest.fn()} />);
    expect(screen.toJSON()).toBeNull();
  });
  it('asks for agreement first, with hours and retention', async () => {
    mockState = { ...base, phase: 'notice' };
    mockAccept.mockResolvedValue(undefined);
    await render(<FieldStatusCard userId="e1" onCapture={jest.fn()} />);
    expect(screen.getByText(/10:00 to 19:00, Mon, Tue.*90 days/)).toBeTruthy();
    expect(buttons()).toEqual(['I understand and agree']);
    await fireEvent.press(screen.getByText('I understand and agree'));
    expect(mockAccept).toHaveBeenCalledWith('e1');
  });
  it('explains a switched-off phone location', async () => {
    mockState = { ...base, phase: 'blocked', gpsEnabled: false };
    await render(<FieldStatusCard userId="e1" onCapture={jest.fn()} />);
    expect(screen.getByText('Phone location is switched off')).toBeTruthy();
    expect(buttons()).toEqual(['Open phone settings', 'Capture Salon Visit']);
  });
});

describe('Capture Salon Visit', () => {
  const shoot = async () => {
    await render(<CaptureVisitScreen />);
    await waitFor(() => expect(mockFix).not.toBeNull());
    await act(async () => mockFix!({ timestamp: Date.now(), mocked: false, coords: { latitude: 12.9, longitude: 77.5, accuracy: 8 } }));
    mockTake.mockResolvedValue({ uri: 'file:///cache/p.jpg' });
    await fireEvent.press(screen.getByText('Take photo'));
    await screen.findByText('Submit visit');
  };
  it('uses the live camera only', async () => {
    await render(<CaptureVisitScreen />);
    await screen.findByTestId('camera');
    expect(buttons()).toEqual(['Take photo']);
    expect(screen.queryByText(/gallery|library|upload/i)).toBeNull();
  });
  it('attaches the employee, place and time by itself and shows the matched salon', async () => {
    await shoot();
    mockSubmit.mockResolvedValue({ status: 'sent', result: { shopName: 'Glow Salon', matched: 'SALON', distanceMeters: 21.4 } });
    await fireEvent.press(screen.getByText('Submit visit'));
    expect(await screen.findByText('Glow Salon, 21 m away')).toBeTruthy();
    expect(mockSubmit).toHaveBeenCalledWith(expect.objectContaining({ captureId: 'capture-1', userId: 'e1', lat: 12.9, lng: 77.5, accuracy: 8 }), 'file:///cache/p.jpg');
  });
  it('says so when the visit is only saved on the phone', async () => {
    await shoot();
    mockSubmit.mockResolvedValue({ status: 'saved' });
    await fireEvent.press(screen.getByText('Submit visit'));
    expect(await screen.findByText('Visit saved on this phone')).toBeTruthy();
  });
  it('can be taken again', async () => {
    await shoot();
    await fireEvent.press(screen.getByText('Take again'));
    expect(await screen.findByText('Take photo')).toBeTruthy();
    expect(mockSubmit).not.toHaveBeenCalled();
  });
});
