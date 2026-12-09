/**
 * Which Gemini models FastQue calls. One place, so a model Google retires is fixed by a Railway
 * variable instead of a code change (9 Dec 2026: Google stopped serving gemini-2.5-flash to new
 * API keys with a 404, which broke every feature that had the name hard-coded).
 *
 *   GEMINI_TEXT_MODEL   text / JSON / PDF / photo reading (default gemini-3.5-flash)
 *   GEMINI_IMAGE_MODEL  photo editing for the Style Advisor (default gemini-2.5-flash-image)
 */
export const GEMINI_TEXT_MODEL_DEFAULT = 'gemini-3.5-flash';
export const GEMINI_IMAGE_MODEL_DEFAULT = 'gemini-2.5-flash-image';

export function geminiTextModel(env: NodeJS.ProcessEnv = process.env): string {
  return env.GEMINI_TEXT_MODEL?.trim() || GEMINI_TEXT_MODEL_DEFAULT;
}

export function geminiImageModel(env: NodeJS.ProcessEnv = process.env): string {
  return env.GEMINI_IMAGE_MODEL?.trim() || GEMINI_IMAGE_MODEL_DEFAULT;
}
