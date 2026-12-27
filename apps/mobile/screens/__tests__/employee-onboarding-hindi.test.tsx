import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Language, ONBOARDING_BUCKET_LABELS, ONBOARDING_FIELD_LABELS, ONBOARDING_STATUS_LABELS, onboardingIssueMessages } from '@barbercue/shared';
import EmployeeOnboardingListScreen from '../employee/EmployeeOnboardingListScreen';
import EmployeeOnboardingWizardScreen from '../employee/EmployeeOnboardingWizardScreen';
import { apiFetch } from '../../lib/api';
import { setCurrentLanguage } from '../../lib/current-language';
import { ONBOARDING_HINDI, onboardingIssue, onboardingSentence, onboardingText } from '../../lib/onboarding-hindi';

jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-location', () => ({ Accuracy: {} }));
jest.mock('@react-navigation/native', () => ({ useFocusEffect: () => undefined, useNavigation: () => ({ navigate: jest.fn() }) }));
jest.mock('../../lib/image-upload', () => ({ IMAGE_UPLOAD_PREPARATION_MESSAGE: 'x', ImageUploadPreparationError: class extends Error {}, uploadImageAsset: jest.fn() }));
jest.mock('../../lib/api', () => ({
  apiFetch: jest.fn(),
  apiUploadImage: jest.fn(),
  getAccessToken: () => 'token',
  getApiBaseUrl: () => 'https://api.test',
  ApiError: class ApiError extends Error {},
  NativeUploadError: class NativeUploadError extends Error {},
}));
jest.mock('../../lib/service-sheet-picker', () => ({ canPickServiceSheet: () => true, pickServiceSheet: jest.fn(), shareServiceSheetTemplate: jest.fn() }));
jest.mock('../../components/ui', () => {
  const { createElement } = require('react');
  const { Pressable, Text, TextInput, View } = require('react-native');
  const Box = ({ children }: { children: React.ReactNode }) => createElement(View, null, children);
  return {
    PremiumButton: ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) =>
      createElement(Pressable, { accessibilityRole: 'button', onPress, disabled }, createElement(Text, null, title)),
    PremiumCard: Box,
    PremiumScreen: Box,
    PremiumSectionHeader: ({ title, subtitle }: { title: string; subtitle: string }) => createElement(Text, null, `${title} ${subtitle}`),
    PremiumTextField: (props: object) => createElement(TextInput, props),
  };
});

const DEVANAGARI = /[ऀ-ॿ]/;
/** English that stays English on purpose: names, brands, file types and the column names inside the Excel file. */
const KEPT = /FastQue|UPI|QR|WhatsApp|SMS|Google Maps|Instagram|GPS|GSTIN|Excel|CSV|JPG|PNG|WebP|MB|Aadhaar|PAN|Service name, Category, Gender, Price, Price type, Discounted price, Duration, Description|marketplace|CRM|FQ-ON-\d+|FQ-FE-\d+|Field Exec|Synthetic Salon|https?:\S*|Haircut|Agra/g;

const service = { id: 's1', serviceName: 'Haircut', category: null, applicableGender: 'MEN', basePrice: null, priceType: 'STARTS_FROM', discountedPrice: null, durationMinutes: null, description: null, isActive: true, sourceType: 'AI_EXTRACTED', sourceMediaId: null, sourcePage: null, extractionConfidence: 0.8, uncertainFields: ['basePrice'], confirmedByEmployee: false };
const app = {
  id: 'app-1', reference: 'FQ-ON-1', salonName: 'Synthetic Salon', status: 'CHANGES_REQUESTED', canEdit: true, version: 1,
  assignedEmployee: { fullName: 'Field Exec', employeeCode: 'FQ-FE-1' }, genderCategory: 'MEN', salonKinds: ['SPA'], employeeCount: 1,
  hours: [], services: [service], media: [{ id: 'm1', category: 'MENU', filePath: '/x', uploadedBy: 'Field Exec', gpsTagged: true }],
  coordinates: { latitude: 28.6, longitude: 77.2, source: 'GPS', accuracyMeters: 90 }, locationVerified: true, photoExceptionReason: null,
  changeRequest: [], rejectionReason: null, missing: [],
};

/** Every text, hint inside a box and spoken label on the screen. */
function wording(): string[] {
  const out: string[] = [];
  const walk = (n: unknown): void => {
    if (typeof n === 'string') return;
    if (Array.isArray(n)) return n.forEach(walk);
    const node = n as { type?: string; props?: Record<string, unknown>; children?: unknown[] | null } | null;
    if (!node) return;
    for (const key of ['placeholder', 'accessibilityLabel']) if (typeof node.props?.[key] === 'string') out.push(node.props[key] as string);
    const own = (node.children ?? []).filter((c) => typeof c === 'string').join('');
    if (own) out.push(own);
    (node.children ?? []).forEach(walk);
  };
  walk(screen.toJSON());
  return out;
}
const english = (list: string[]) => [...new Set(list.filter((s) => /[A-Za-z]{2,}/.test(s.replace(KEPT, ''))))];
const openWizard = async () => {
  (apiFetch as jest.Mock).mockResolvedValue(app);
  await render(<EmployeeOnboardingWizardScreen route={{ key: 'k', name: 'EmployeeOnboardingWizard', params: { applicationId: 'app-1' } } as never} navigation={{ setOptions: jest.fn(), goBack: jest.fn() } as never} />);
  await waitFor(() => expect(screen.getByText('Synthetic Salon')).toBeTruthy());
};
/** All eight steps, one after another, as staff go through them. */
const allSteps = async () => {
  await openWizard();
  const seen: string[] = [];
  for (let step = 1; step <= 8; step += 1) {
    await fireEvent.press(screen.getByText(new RegExp(`^${step}\\. `)));
    await waitFor(() => expect(screen.getAllByRole('tab')[step - 1].props.accessibilityState.selected).toBe(true));
    seen.push(...wording());
  }
  return seen;
};
afterEach(() => setCurrentLanguage(Language.EN));

test('a Hindi reader finds no English sentence on any of the eight steps', async () => {
  setCurrentLanguage(Language.HI);
  const seen = await allSteps();
  expect(seen.length).toBeGreaterThan(150);
  expect(english(seen)).toEqual([]);
});

test('a Hinglish reader finds no Devanagari letter on any step, and an English reader neither', async () => {
  setCurrentLanguage(Language.HINGLISH);
  expect((await allSteps()).filter((s) => DEVANAGARI.test(s))).toEqual([]);
  await screen.unmount();
  setCurrentLanguage(Language.EN);
  const seen = await allSteps();
  expect(seen.filter((s) => DEVANAGARI.test(s))).toEqual([]);
  expect(seen).toContain('Step 5: Price missing for: Haircut');
});

test('the list of applications is in Hindi, also when a new one is started', async () => {
  setCurrentLanguage(Language.HI);
  (apiFetch as jest.Mock).mockImplementation((path: string) => Promise.resolve(path.includes('bucket')
    ? [{ id: 'a', reference: 'FQ-ON-2', salonName: 'Synthetic Salon', city: 'Agra', locality: null, status: 'DRAFT', serviceCount: 2, photoCount: 1, missingCount: 3 }]
    : Object.fromEntries(Object.keys(ONBOARDING_BUCKET_LABELS).map((k) => [k, 1]))));
  await render(<EmployeeOnboardingListScreen />);
  await waitFor(() => expect(screen.getByText('Synthetic Salon')).toBeTruthy());
  const seen = wording();
  await fireEvent.press(screen.getByText('+ नया ऑनबोर्डिंग'));
  expect(english([...seen, ...wording()])).toEqual([]);
});

test('names of statuses and fields, and the reasons a form is refused, are translated', () => {
  setCurrentLanguage(Language.HI);
  const labels = [...Object.values(ONBOARDING_STATUS_LABELS), ...Object.values(ONBOARDING_BUCKET_LABELS), ...Object.values(ONBOARDING_FIELD_LABELS)];
  expect(english(labels.map((l) => onboardingText(l)))).toEqual([]);
  const issues = onboardingIssueMessages({ issues: [{ path: 'branchCount', message: 'Number must be greater than or equal to 1' }, { path: 'services.1.basePrice', message: 'Required' }] });
  expect(issues).toEqual(['Number of branches: must be 1 or more', 'Service 2 - Price: is required']);
  expect(issues.map(onboardingIssue)).toEqual(['शाखाओं की संख्या: 1 या ज़्यादा हो', 'सेवा 2 - दाम: ज़रूरी है']);
  expect(onboardingSentence('Salon name is required')).toBe('सैलून का नाम ज़रूरी है');
  expect(onboardingSentence('A new message from the server')).toBe('A new message from the server');
  const slots = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
  expect(Object.entries(ONBOARDING_HINDI).filter(([en, hi]) => slots(en) !== slots(hi))).toEqual([]);
});
