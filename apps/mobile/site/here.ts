import type { Page } from './context';

/** `sheets`: pop-ups that are open now; the phone's back button closes these first.
 * The page on screen: `window.location`, `window.scrollTo()` and friends mean this one. */
export const here: { page: Page | null; scrollY: number; away: boolean; sheets: Set<object> } = { page: null, scrollY: 0, away: false, sheets: new Set() };
