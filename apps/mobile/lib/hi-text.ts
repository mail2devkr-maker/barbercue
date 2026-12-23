import { hinglishCopy, Language, toHinglish } from '@barbercue/shared';
import { getCurrentLanguage } from './current-language';

const converted = new WeakMap<object, unknown>();

/**
 * Wraps the Hindi side of a Hindi/English choice: `hi ? hiText('दुकान') : 'Shop'`. Someone reading Hindi gets the
 * text as written; someone reading Hinglish gets the same sentence in Roman letters. Reads the language when it is
 * called, so call it while rendering, not in a constant at the top of a file.
 */
export function hiText<T>(value: T): T {
  if (getCurrentLanguage() !== Language.HINGLISH) return value;
  if (typeof value === 'string') return toHinglish(value) as T;
  if (typeof value !== 'object' || value === null) return value;
  const plain = Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype;
  if (!plain || '$$typeof' in value) return value; // a rendered element already holds finished text
  let copy = converted.get(value);
  if (!copy) {
    copy = Array.isArray(value) ? (Object.values(hinglishCopy({ value }))[0] as unknown) : hinglishCopy(value);
    converted.set(value, copy);
  }
  return copy as T;
}

/** Dates next to Hindi text: Hindi month names, or the usual English ones for a Hinglish reader. */
export const hiDateLocale = (): string => (getCurrentLanguage() === Language.HINGLISH ? 'en-IN' : 'hi-IN');
