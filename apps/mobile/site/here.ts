import type { Page } from './context';

/** The page on screen: `window.location`, `window.scrollTo()` and friends mean this one. */
export const here: { page: Page | null; scrollY: number; away: boolean } = { page: null, scrollY: 0, away: false };
