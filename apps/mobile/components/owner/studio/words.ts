import { readsHindi, type AiStudioCaptionGoal, type AiStudioLanguage, type AiStudioMediaNote, type AiStudioStyle } from '@barbercue/shared';
import { hiText } from '../../../lib/hi-text';
import { useLanguage } from '../../../lib/language-context';

export type L = (en: string, hi: string) => string;
export function useL(): { hi: boolean; L: L } {
  const hi = readsHindi(useLanguage().language);
  return { hi, L: (en, hindi) => (hi ? hiText(hindi) : en) };
}
export const STYLE_WORDS: Record<AiStudioStyle, [string, string]> = {
  TRENDING: ['Trending', 'ट्रेंडिंग'], CINEMATIC: ['Cinematic', 'सिनेमैटिक'], LUXURY: ['Luxury', 'लग्ज़री'], ENERGETIC: ['Energetic', 'जोशीला'],
  MINIMAL: ['Minimal', 'सादा'], PROFESSIONAL: ['Professional', 'प्रोफ़ेशनल'], TRANSFORMATION: ['Transformation', 'बदलाव'], PROMOTIONAL: ['Promotional', 'प्रचार'],
};
export const GOAL_WORDS: Record<AiStudioCaptionGoal, [string, string]> = {
  SHOWCASE: ['Show our work', 'हमारा काम'], TRANSFORMATION: ['Before & after', 'पहले और बाद'], OFFER: ['Offer', 'ऑफ़र'], FESTIVAL: ['Festival', 'त्योहार'], INTRODUCE: ['Introduce us', 'परिचय'],
};
export const LANGUAGE_WORDS: Record<AiStudioLanguage, string> = { en: 'English', hi: 'हिन्दी', hinglish: 'Hinglish' };
export const NOTE_WORDS: Record<AiStudioMediaNote, [string, string]> = { BLURRY: ['Blurry', 'धुंधला'], DARK: ['Dark', 'अंधेरा'], DUPLICATE: ['Looks the same', 'एक जैसा'] };
/** What the editor tells about a finished video. */
export const RENDER_NOTE_WORDS: Record<string, [string, string]> = {
  SKIPPED_BLURRY: ['Blurry photos or clips were left out. Tap one and choose “Use it anyway” to include it.', 'धुंधले फ़ोटो या वीडियो छोड़ दिए गए। उन्हें लेने के लिए उन पर टैप करके “फिर भी इस्तेमाल करें” चुनें।'],
  SKIPPED_DUPLICATE: ['Photos that look the same were used only once.', 'एक जैसे फ़ोटो एक ही बार लिए गए।'],
  SHORTENED: ['It is shorter than you asked, because there are too few photos and videos. Add more for a longer one.', 'फ़ोटो और वीडियो कम होने से यह छोटा बना है। लंबे वीडियो के लिए और जोड़ें।'],
};
