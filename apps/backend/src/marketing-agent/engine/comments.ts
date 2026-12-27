import type { MktEnquiry, MktLanguage } from '@barbercue/shared';

/** Sorts public comments by fixed rules. A comment is data: whatever it asks for, it only gets sorted. */
const RULES: Array<[MktEnquiry, RegExp, number]> = [
  [
    'SPAM',
    /https?:\/\/|\bt\.me\/|crypto|forex|bitcoin|\bloan\b|follow (?:me|back)|earn (?:money|₹|rs)|dm (?:me )?for (?:promo|collab)|casino|betting|सट्टा/iu,
    0.9,
  ],
  [
    'COMPLAINT',
    /not working|doesn'?t work|fraud|scam|cheat|refund|worst|useless|complain|kaam nahi kar|kharab|dhokha|paisa wapas|bakwas|काम नहीं कर|धोखा|शिकायत|पैसा वापस|ख़राब|खराब|बकवास/iu,
    0.9,
  ],
  [
    'JOB_SEEKER',
    /\bjob\b|vacancy|hiring|resume|\bcv\b|naukri|kaam chahiye|kaam mil|नौकरी|काम चाहिए|वैकेंसी/iu,
    0.85,
  ],
  [
    'DISTRIBUTOR',
    /distributor|dealership|dealer|wholesale|reseller|agency le|डीलर|डिस्ट्रीब्यूटर/iu,
    0.85,
  ],
  [
    'PARTNER',
    /partner(?:ship)?|collab|sponsor|tie ?up|business proposal|साझेदारी/iu,
    0.75,
  ],
  [
    'EXISTING_OWNER',
    /(?:already|pehle se).{0,30}(?:fastque|use)|using fastque|fastque (?:use|chala) (?:kar|rah)|my fastque|mera fastque|पहले से.{0,20}(?:इस्तेमाल|यूज़)/iu,
    0.85,
  ],
  [
    'SALON_OWNER',
    /\b(?:my|mera|meri|mere|hamara|hamari|our) (?:\w+ )?(?:salon|parlou?r|shop|dukaan|dukan|spa)\b|(?:salon|parlou?r|dukaan|shop) ke liye|(?:मेरा|मेरी|मेरे|हमारा|हमारी) (?:सैलून|दुकान|पार्लर)|सैलून के लिए|owner here|salon owner|i (?:own|run) a/iu,
    0.9,
  ],
  [
    'SALON_OWNER',
    /\b(?:price|cost|charges?|demo|register|kitna|kitne|kaise lagega|how much|interested|details)\b|कितना|क़ीमत|कीमत|डेमो|रजिस्टर|कैसे लगेगा/iu,
    0.6,
  ],
  [
    'CUSTOMER',
    /\b(?:book|appointment|haircut|near me|which salon|kaunsa salon)\b|बाल कट|बुकिंग कैसे|अपॉइंटमेंट/iu,
    0.65,
  ],
];
export function sortComment(text: string): {
  kind: MktEnquiry;
  confidence: number;
  escalate: boolean;
} {
  const t = text.normalize('NFC');
  const hit = RULES.find(([, re]) => re.test(t));
  const kind = hit?.[0] ?? 'GENERAL';
  return {
    kind,
    confidence: hit?.[2] ?? 0.4,
    escalate:
      ['COMPLAINT', 'PARTNER', 'DISTRIBUTOR'].includes(kind) ||
      /police|legal|court|lawyer|consumer forum|वकील|पुलिस/iu.test(t),
  };
}
export const languageOf = (t: string): MktLanguage =>
  /[\u0900-\u097F]/.test(t)
    ? 'hi'
    : /\b(?:hai|kya|kaise|kitna|mera|meri|nahi|bhai|karo|chahiye|ke liye|aap)\b/i.test(
          t,
        )
      ? 'hinglish'
      : 'en';
type Say = Record<MktLanguage, string>;
const REPLIES: Partial<Record<MktEnquiry, Say>> = {
  SALON_OWNER: {
    en: 'Thank you! For your salon, write to us here: {link}. A person from our team will help you.',
    hinglish:
      'Shukriya! Apne salon ke liye yahan likhein: {link}. Hamari team aapki madad karegi.',
    hi: 'शुक्रिया! अपने सैलून के लिए यहाँ लिखें: {link}। हमारी टीम आपकी मदद करेगी।',
  },
  EXISTING_OWNER: {
    en: 'Great to have you with us! If you need help, please use the support in your FastQue app.',
    hinglish:
      'Aap hamare saath hain, achha laga! Madad ke liye FastQue app mein support par likhein.',
    hi: 'आप हमारे साथ हैं, अच्छा लगा! मदद के लिए FastQue ऐप में सपोर्ट पर लिखें।',
  },
  CUSTOMER: {
    en: 'You can find salons near you and book on fastque.com.',
    hinglish:
      'Apne paas ke salon fastque.com par dekh kar book kar sakte hain.',
    hi: 'अपने पास के सैलून fastque.com पर देखकर बुक कर सकते हैं।',
  },
  GENERAL: {
    en: 'Thank you for watching!',
    hinglish: 'Dekhne ke liye shukriya!',
    hi: 'देखने के लिए शुक्रिया!',
  },
};
/** Only these fixed sentences may ever be posted without a person. Complaints and offers go to a person. */
export const suggestReply = (
  kind: MktEnquiry,
  language: MktLanguage,
  link: string,
) => REPLIES[kind]?.[language].replace('{link}', link) ?? null;
