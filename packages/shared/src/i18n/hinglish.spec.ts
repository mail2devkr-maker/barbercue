import { readFileSync } from 'fs';
import { join } from 'path';
import { Language, NOTIFICATION_TYPES } from '../index';
import { LANGUAGE_LABELS, LANGUAGE_SHORT_LABELS, notificationTypeLabel, pushCopyFor, readsHindi, SPEECH_LOCALE, toHinglish, hinglishCopy, uiStringsFor, voiceAnnouncementsFor } from './index';
import { homeHindi } from '../home-services-hindi';

const DEVANAGARI = /[\u0900-\u097f]/;

describe('Hinglish', () => {
  it.each([
    ['कतार में शामिल हों', 'Queue join karein'],
    ['बुकिंग रद्द करें', 'Booking cancel karein'],
    ['कृपया पुष्टि करें।', 'Please confirm karein.'],
    ['अभी कोई चैट नहीं है।', 'Abhi koi chat nahi hai.'],
    ['ग्राहक के लिए नया समय', 'Customer ke liye naya samay'],
    ['₹500 का भुगतान', '₹500 ka payment'],
    ['कौन सी दुकान, बिहार के वैशाली ज़िले की कंपनी', 'Kaun si dukaan, Bihar ke Vaishali zile ki company'],
  ])('%s -> %s', (hindi, hinglish) => expect(toHinglish(hindi)).toBe(hinglish));

  it('leaves English, names and numbers alone', () => {
    expect(toHinglish('FastQue Home, 5:30 PM')).toBe('FastQue Home, 5:30 PM');
    expect(toHinglish('')).toBe('');
  });

  it('turns functions and nested copy over too, and keeps the values passed in', () => {
    const copy = hinglishCopy({ a: 'दुकान', f: (n: number) => `${n} मिनट`, deep: { list: ['आज', 'कल'] } });
    expect(copy.a).toBe('Dukaan');
    expect(copy.f(5)).toBe('5 minute');
    expect(copy.deep.list).toHaveLength(2);
    expect(JSON.stringify(copy)).not.toMatch(DEVANAGARI);
  });

  it('leaves no Hindi letter in any wording kept in this package', () => {
    const files = ['i18n/index.ts', 'home-services-hindi.ts'];
    const sentences = files.flatMap((f) => [...readFileSync(join(__dirname, '..', f), 'utf8').matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[2]!).filter((s) => DEVANAGARI.test(s)));
    expect(sentences.length).toBeGreaterThan(1200);
    expect(sentences.filter((s) => DEVANAGARI.test(toHinglish(s)))).toEqual([]);
  });

  it('has the same keys as English, in Roman letters', () => {
    const en = uiStringsFor(Language.EN);
    const hin = uiStringsFor(Language.HINGLISH);
    expect(Object.keys(hin).sort()).toEqual(Object.keys(en).sort());
    expect(Object.values(hin).filter((v) => typeof v === 'string' && DEVANAGARI.test(v))).toEqual([]);
    expect(NOTIFICATION_TYPES.filter((type) => DEVANAGARI.test(notificationTypeLabel(Language.HINGLISH, type)))).toEqual([]);
    expect(Object.keys(pushCopyFor(Language.HINGLISH))).toEqual(Object.keys(pushCopyFor(Language.EN)));
    expect(toHinglish(homeHindi('Your booking is confirmed'))).not.toMatch(DEVANAGARI);
  });

  it('is a third choice; English stays the fallback and Hindi stays as written', () => {
    expect(Object.values(Language)).toEqual(['EN', 'HI', 'HINGLISH']);
    expect(LANGUAGE_LABELS.HINGLISH).toBe('Hinglish');
    expect(new Set(Object.values(LANGUAGE_SHORT_LABELS)).size).toBe(3);
    expect(uiStringsFor(undefined)).toBe(uiStringsFor(Language.EN));
    expect(uiStringsFor('SOMETHING_NEW' as Language)).toBe(uiStringsFor(Language.EN));
    expect([Language.EN, Language.HI, Language.HINGLISH, null].map(readsHindi)).toEqual([false, true, true, false]);
  });

  it('is spoken from the Hindi text', () => {
    expect(SPEECH_LOCALE.HINGLISH).toBe('hi-IN');
    expect(voiceAnnouncementsFor(Language.HINGLISH)).toBe(voiceAnnouncementsFor(Language.HI));
  });
});
