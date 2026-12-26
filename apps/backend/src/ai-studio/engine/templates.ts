import type { AiStudioLanguage, AiStudioStyle, AiStudioTemplateDto } from '@barbercue/shared';

/** How a template draws its opening words. Each one is a different design in overlays.ts. */
export type TitleLayout = 'CENTER' | 'BAND' | 'FRAME' | 'STACK' | 'CARD' | 'BADGE' | 'SPLIT';
export type Motion = 'ZOOM_IN' | 'ZOOM_OUT' | 'PAN_LEFT' | 'PAN_RIGHT' | 'PAN_UP';
export type TextMove = 'RISE' | 'SLIDE' | 'FADE';
type Words = Record<AiStudioLanguage, { title: string; subtitle: string }>;

/**
 * One template is only data: words, colours, layout, transitions and music. Adding one here (or
 * switching one off in the admin page) reaches every phone without an app release.
 */
export interface StudioTemplate extends AiStudioTemplateDto {
  layout: TitleLayout;
  font: 'SERIF' | 'SANS' | 'TALL';
  ink: string;
  transitions: string[];
  motions: Motion[];
  move: TextMove;
  trackId: string;
  words: Words;
}

const w = (en: [string, string], hi: [string, string], hinglish: [string, string]): Words => ({
  en: { title: en[0], subtitle: en[1] },
  hi: { title: hi[0], subtitle: hi[1] },
  hinglish: { title: hinglish[0], subtitle: hinglish[1] },
});

const GENTLE: Motion[] = ['ZOOM_IN', 'ZOOM_OUT'];
const LIVELY: Motion[] = ['ZOOM_IN', 'PAN_LEFT', 'ZOOM_OUT', 'PAN_RIGHT', 'PAN_UP'];

export const STUDIO_TEMPLATES: readonly StudioTemplate[] = [
  { id: 'mens-haircut', name: "Men's haircut", nameHi: 'पुरुषों का हेयरकट', category: 'SERVICE', accent: '#F2B705', background: '#101114', ink: '#FFFFFF', beforeAfter: true, layout: 'STACK', font: 'TALL', transitions: ['wipeleft', 'slideup', 'smoothleft'], motions: LIVELY, move: 'SLIDE', trackId: 'pulse', words: w(['Fresh cut, sharp look', 'See the change for yourself'], ['नया कट, नया अंदाज़', 'बदलाव खुद देखिए'], ['Fresh cut, naya andaaz', 'Badlaav khud dekhiye']) },
  { id: 'beard-styling', name: 'Beard styling', nameHi: 'दाढ़ी स्टाइलिंग', category: 'SERVICE', accent: '#C8783C', background: '#17110D', ink: '#FFF6EC', beforeAfter: true, layout: 'BAND', font: 'TALL', transitions: ['smoothup', 'fadeblack'], motions: GENTLE, move: 'RISE', trackId: 'skyline', words: w(['Beard game, sorted', 'Shaped, lined and finished'], ['दाढ़ी का नया स्टाइल', 'सही शेप, साफ़ लाइन'], ['Beard game set hai', 'Sahi shape, saaf line']) },
  { id: 'hair-colour', name: 'Hair colouring', nameHi: 'हेयर कलर', category: 'SERVICE', accent: '#E0457B', background: '#2A0F2E', ink: '#FFFFFF', beforeAfter: true, layout: 'SPLIT', font: 'SANS', transitions: ['radial', 'smoothright', 'circleopen'], motions: LIVELY, move: 'SLIDE', trackId: 'sunrise', words: w(['Colour that turns heads', 'A shade made for you'], ['रंग जो सबको भाए', 'आपके लिए सही शेड'], ['Colour jo sabko bhaaye', 'Aapke liye perfect shade']) },
  { id: 'bridal-makeup', name: 'Bridal makeup', nameHi: 'ब्राइडल मेकअप', category: 'SERVICE', accent: '#D9A441', background: '#4A0E1F', ink: '#FFF4E0', beforeAfter: false, layout: 'FRAME', font: 'SERIF', transitions: ['fade', 'dissolve'], motions: GENTLE, move: 'FADE', trackId: 'velvet', words: w(['The bridal edit', 'For the most special day'], ['दुल्हन का श्रृंगार', 'सबसे खास दिन के लिए'], ['Dulhan ka shringaar', 'Sabse khaas din ke liye']) },
  { id: 'womens-haircut', name: "Women's haircut", nameHi: 'महिलाओं का हेयरकट', category: 'SERVICE', accent: '#F08A7B', background: '#FFF1EC', ink: '#3A1F2B', beforeAfter: true, layout: 'CARD', font: 'SERIF', transitions: ['smoothleft', 'fade'], motions: GENTLE, move: 'RISE', trackId: 'sunrise', words: w(['New hair, new mood', 'Soft layers, fresh shape'], ['नए बाल, नया मूड', 'नया कट, नई चमक'], ['Naye baal, naya mood', 'Naya cut, nayi chamak']) },
  { id: 'hair-spa', name: 'Hair spa', nameHi: 'हेयर स्पा', category: 'SERVICE', accent: '#2E8B78', background: '#E8F3EF', ink: '#12382F', beforeAfter: false, layout: 'CARD', font: 'SANS', transitions: ['dissolve', 'fade'], motions: GENTLE, move: 'FADE', trackId: 'clean', words: w(['Relax. Repair. Shine.', 'Your hair spa hour'], ['आराम और चमक', 'आपका हेयर स्पा टाइम'], ['Relax karo, chamak pao', 'Aapka hair spa time']) },
  { id: 'facial', name: 'Facial treatment', nameHi: 'फेशियल', category: 'SERVICE', accent: '#C77D98', background: '#FBEFF3', ink: '#4A2333', beforeAfter: false, layout: 'CENTER', font: 'SERIF', transitions: ['fade', 'smoothup'], motions: GENTLE, move: 'FADE', trackId: 'velvet', words: w(['A moment for your skin', 'Calm, clean, cared for'], ['आपकी त्वचा का समय', 'सुकून और देखभाल'], ['Thoda time skin ke liye', 'Sukoon aur care']) },
  { id: 'nail-art', name: 'Nail art', nameHi: 'नेल आर्ट', category: 'SERVICE', accent: '#FF5CA8', background: '#2B1055', ink: '#FFFFFF', beforeAfter: false, layout: 'BADGE', font: 'SANS', transitions: ['circleopen', 'slideleft', 'slideup'], motions: LIVELY, move: 'SLIDE', trackId: 'spark', words: w(['Nails on point', 'Pick your next set'], ['नेल्स का नया अंदाज़', 'अगला डिज़ाइन चुनिए'], ['Nails on point', 'Apna next set chuno']) },
  { id: 'makeover', name: 'Before & after makeover', nameHi: 'पहले और बाद में', category: 'SERVICE', accent: '#FF7A1A', background: '#141414', ink: '#FFFFFF', beforeAfter: true, layout: 'SPLIT', font: 'TALL', transitions: ['wipeleft', 'smoothleft'], motions: ['ZOOM_IN'], move: 'RISE', trackId: 'skyline', words: w(['Wait for the after', 'Same person. New look.'], ['बाद का लुक देखिए', 'वही इंसान, नया लुक'], ['After look ka wait karo', 'Wahi insaan, naya look']) },
  { id: 'testimonial', name: 'Customer story', nameHi: 'ग्राहक की कहानी', category: 'SHOP', accent: '#3D7DCA', background: '#F3F7FC', ink: '#14263D', beforeAfter: false, layout: 'CARD', font: 'SANS', transitions: ['fade'], motions: GENTLE, move: 'RISE', trackId: 'clean', words: w(['In their own words', 'A customer at our salon'], ['उन्हीं के शब्दों में', 'हमारे सैलून के ग्राहक'], ['Unhi ke shabdon mein', 'Hamare salon ke customer']) },
  { id: 'salon-intro', name: 'Salon introduction', nameHi: 'सैलून का परिचय', category: 'SHOP', accent: '#7C4DFF', background: '#160F33', ink: '#FFFFFF', beforeAfter: false, layout: 'CENTER', font: 'SANS', transitions: ['smoothup', 'smoothleft', 'fade'], motions: LIVELY, move: 'RISE', trackId: 'sunrise', words: w(['Welcome to our salon', 'Come, take a seat'], ['हमारे सैलून में स्वागत है', 'आइए, बैठिए'], ['Hamare salon mein swagat hai', 'Aaiye, baithiye']) },
  { id: 'interior', name: 'Salon interior', nameHi: 'सैलून का इंटीरियर', category: 'SHOP', accent: '#B99B6B', background: '#1C1A17', ink: '#F7F1E6', beforeAfter: false, layout: 'FRAME', font: 'SERIF', transitions: ['fadeblack', 'dissolve'], motions: ['PAN_LEFT', 'ZOOM_IN', 'PAN_RIGHT'], move: 'FADE', trackId: 'skyline', words: w(['Step inside', 'A look at our space'], ['अंदर आइए', 'हमारा सैलून देखिए'], ['Andar aaiye', 'Hamara salon dekhiye']) },
  { id: 'new-service', name: 'New service launch', nameHi: 'नई सेवा', category: 'OFFER', accent: '#00B8A9', background: '#062B33', ink: '#FFFFFF', beforeAfter: false, layout: 'BADGE', font: 'TALL', transitions: ['slideup', 'wipeup', 'circleopen'], motions: LIVELY, move: 'SLIDE', trackId: 'pulse', words: w(['Now at our salon', 'Something new for you'], ['अब हमारे सैलून में', 'आपके लिए कुछ नया'], ['Ab hamare salon mein', 'Aapke liye kuch naya']) },
  { id: 'discount', name: 'Special offer', nameHi: 'खास ऑफ़र', category: 'OFFER', accent: '#E62E2E', background: '#FFD400', ink: '#1A1300', beforeAfter: false, layout: 'BADGE', font: 'TALL', transitions: ['slideleft', 'slideright', 'wipeup'], motions: LIVELY, move: 'SLIDE', trackId: 'pulse', words: w(['A special offer', 'Ask us for the details'], ['खास ऑफ़र', 'जानकारी के लिए संपर्क करें'], ['Special offer', 'Details ke liye contact karein']) },
  { id: 'festival', name: 'Festival', nameHi: 'त्योहार', category: 'OFFER', accent: '#FFB300', background: '#5B1267', ink: '#FFF3D6', beforeAfter: false, layout: 'FRAME', font: 'SANS', transitions: ['radial', 'circleopen', 'dissolve'], motions: LIVELY, move: 'RISE', trackId: 'spark', words: w(['Festival ready', 'Look your best this season'], ['त्योहार की तैयारी', 'इस मौसम सबसे अलग दिखें'], ['Festival ready ho jao', 'Is season sabse alag dikho']) },
  { id: 'wedding-season', name: 'Wedding season', nameHi: 'शादी का सीज़न', category: 'OFFER', accent: '#E8B4A0', background: '#3B2A33', ink: '#FFF7F2', beforeAfter: false, layout: 'CENTER', font: 'SERIF', transitions: ['dissolve', 'smoothright'], motions: GENTLE, move: 'FADE', trackId: 'velvet', words: w(['Wedding season is here', 'Looks for every function'], ['शादियों का सीज़न', 'हर फंक्शन का लुक'], ['Shaadi season aa gaya', 'Har function ka look']) },
  { id: 'weekend', name: 'Weekend', nameHi: 'वीकेंड', category: 'OFFER', accent: '#FF6B35', background: '#0B3C5D', ink: '#FFFFFF', beforeAfter: false, layout: 'STACK', font: 'SANS', transitions: ['slideleft', 'smoothup', 'wiperight'], motions: LIVELY, move: 'SLIDE', trackId: 'sunrise', words: w(['Weekend plans? Us.', 'Book your slot early'], ['वीकेंड का प्लान?', 'अपना समय पहले बुक करें'], ['Weekend plan? Hum hain na', 'Slot pehle book karo']) },
  { id: 'meet-the-team', name: 'Staff introduction', nameHi: 'हमारी टीम', category: 'SHOP', accent: '#4CAF50', background: '#F6F5EF', ink: '#1F2B1F', beforeAfter: false, layout: 'BAND', font: 'SANS', transitions: ['smoothleft', 'smoothright'], motions: GENTLE, move: 'SLIDE', trackId: 'clean', words: w(['Meet the team', 'The hands behind the look'], ['हमारी टीम से मिलिए', 'लुक के पीछे के हुनर'], ['Hamari team se miliye', 'Look ke peeche ka hunar']) },
  { id: 'thank-you', name: 'Customer appreciation', nameHi: 'ग्राहकों को धन्यवाद', category: 'SHOP', accent: '#F26B8A', background: '#FFF7E8', ink: '#40202A', beforeAfter: false, layout: 'CENTER', font: 'SANS', transitions: ['fade', 'circleopen'], motions: GENTLE, move: 'RISE', trackId: 'sunrise', words: w(['Thank you!', 'For trusting us with your look'], ['धन्यवाद!', 'हम पर भरोसा करने के लिए'], ['Shukriya!', 'Hum par bharosa karne ke liye']) },
  { id: 'grand-opening', name: 'New salon opening', nameHi: 'नया सैलून', category: 'SHOP', accent: '#FFD700', background: '#0D0D0D', ink: '#FFFFFF', beforeAfter: false, layout: 'STACK', font: 'TALL', transitions: ['circleopen', 'wipeup', 'fadewhite'], motions: LIVELY, move: 'RISE', trackId: 'spark', words: w(['We are open', 'Come and see us'], ['हम खुल गए हैं', 'आइए, मिलते हैं'], ['Hum khul gaye hain', 'Aaiye, milte hain']) },
];

export const findTemplate = (id: string | null | undefined) => STUDIO_TEMPLATES.find((t) => t.id === id);

/** What a style changes on top of a template: speed of cuts, colour, transitions and music. */
export interface StyleRules {
  /** Beats a shot stays on screen. */
  beats: number;
  transitionMs: number;
  contrast: number;
  saturation: number;
  zoom: number;
  slowMotion: boolean;
  transitions?: string[];
  trackId?: string;
  defaultTemplate: string;
}

/** Colour stays close to the original on purpose: hair colour, skin and makeup must look as they are. */
export const STYLE_RULES: Record<AiStudioStyle, StyleRules> = {
  TRENDING: { beats: 3, transitionMs: 260, contrast: 1.04, saturation: 1.05, zoom: 0.12, slowMotion: false, defaultTemplate: 'salon-intro' },
  CINEMATIC: { beats: 5, transitionMs: 620, contrast: 1.06, saturation: 0.98, zoom: 0.1, slowMotion: true, transitions: ['fade', 'fadeblack', 'dissolve'], trackId: 'skyline', defaultTemplate: 'interior' },
  LUXURY: { beats: 4, transitionMs: 700, contrast: 1.03, saturation: 1, zoom: 0.08, slowMotion: true, transitions: ['dissolve', 'fade'], trackId: 'velvet', defaultTemplate: 'wedding-season' },
  ENERGETIC: { beats: 2, transitionMs: 180, contrast: 1.06, saturation: 1.07, zoom: 0.18, slowMotion: false, transitions: ['slideleft', 'slideup', 'wiperight', 'smoothleft'], trackId: 'pulse', defaultTemplate: 'mens-haircut' },
  MINIMAL: { beats: 4, transitionMs: 400, contrast: 1, saturation: 1, zoom: 0.05, slowMotion: false, transitions: ['fade'], trackId: 'clean', defaultTemplate: 'hair-spa' },
  PROFESSIONAL: { beats: 4, transitionMs: 380, contrast: 1.02, saturation: 1.02, zoom: 0.07, slowMotion: false, transitions: ['smoothleft', 'fade'], defaultTemplate: 'meet-the-team' },
  TRANSFORMATION: { beats: 4, transitionMs: 420, contrast: 1.03, saturation: 1.03, zoom: 0.08, slowMotion: false, defaultTemplate: 'makeover' },
  PROMOTIONAL: { beats: 3, transitionMs: 280, contrast: 1.04, saturation: 1.05, zoom: 0.12, slowMotion: false, defaultTemplate: 'discount' },
};

export function toTemplateDto(t: StudioTemplate): AiStudioTemplateDto {
  const { id, name, nameHi, category, accent, background, beforeAfter } = t;
  return { id, name, nameHi, category, accent, background, beforeAfter };
}
