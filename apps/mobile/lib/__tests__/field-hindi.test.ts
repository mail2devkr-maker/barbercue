import * as fs from 'fs';
import * as path from 'path';
import { FIELD_NOTICE_POINTS, Language } from '@barbercue/shared';
import { setCurrentLanguage } from '../current-language';
import { FIELD_HINDI, fieldText } from '../field/field-hindi';

const root = path.join(__dirname, '..', '..');
const DEVANAGARI = /[\u0900-\u097f]/;
afterEach(() => setCurrentLanguage(Language.EN));

test('English stays English; Hindi and Hinglish readers get their own words with the values filled in', () => {
  const say = () => fieldText('{0}, {1} m away', 'Anaya Salon', 12);
  expect(say()).toBe('Anaya Salon, 12 m away');
  setCurrentLanguage(Language.HI);
  expect(say()).toBe('Anaya Salon, 12 मीटर दूर');
  expect(fieldText('Anaya Salon')).toBe('Anaya Salon');
  setCurrentLanguage(Language.HINGLISH);
  expect(say()).toMatch(/^Anaya Salon, 12 /);
  expect(DEVANAGARI.test(say())).toBe(false);
});

test('staff can read every point of the location notice in Hindi before they agree', () => {
  setCurrentLanguage(Language.HI);
  expect(FIELD_NOTICE_POINTS.filter((p) => !DEVANAGARI.test(fieldText(p)))).toEqual([]);
});

test('every wording the screens ask for is translated, with the same values', () => {
  const files = ['components/employee/FieldStatusCard.tsx', 'screens/employee/CaptureVisitScreen.tsx', 'screens/employee/EmployeeDashboardScreen.tsx', 'navigation/EmployeeNavigator.tsx', 'lib/field/field-tracking.ts'];
  const asked = files.flatMap((f) => fs.readFileSync(path.join(root, f), 'utf8').split('\n').filter((l) => /\b(ft|fieldText|setError|publish)\(/.test(l)).flatMap((l) => [...l.matchAll(/'([A-Z][^']* [^']*)'/g)].map((m) => m[1])));
  expect(asked.length).toBeGreaterThan(30);
  expect(asked.filter((text) => !(text in FIELD_HINDI))).toEqual([]);
  const slots = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
  expect(Object.entries(FIELD_HINDI).filter(([en, hi]) => slots(en) !== slots(hi))).toEqual([]);
});
