import type { ConciergeLanguage } from '@barbercue/shared';
import { normalizeText } from '../assistant/assistant-parser';
import { daySpecIn, timesIn, type DaySpec } from '../assistant/assistant-when';

/**
 * What a customer's sentence asks for, in English, Hindi and Hinglish, without a language model.
 * Anything not recognised is `UNKNOWN`: the model may then help, or the customer gets the menu.
 */
export type Intent =
  | 'GREETING'
  | 'BOOK'
  | 'REPEAT'
  | 'RESCHEDULE'
  | 'CANCEL'
  | 'MY_BOOKINGS'
  | 'QUEUE_STATUS'
  | 'QUEUE_JOIN'
  | 'PRICES'
  | 'OFFERS'
  | 'STAFF'
  | 'HOURS'
  | 'DIRECTIONS'
  | 'PRODUCTS'
  | 'STYLES'
  | 'FIND_SALON'
  | 'HUMAN'
  | 'CALL'
  | 'COMPLAINT'
  | 'HEALTH'
  | 'STOP'
  | 'START'
  | 'WHO'
  | 'THANKS'
  | 'YES'
  | 'NO'
  | 'UNKNOWN';

export interface Understood {
  intent: Intent;
  text: string;
  day: DaySpec | null;
  /** "HH:mm" in the shop's clock. */
  time: string | null;
  people: number;
  maxPriceRupees: number | null;
}

const W = (words: string) => new RegExp(`(?:^|\\s)(?:${words})(?=\\s|$)`, 'u');

const HINGLISH = W(
  'hai|hain|kya|kitna|kitne|kitni|karna|karni|karo|kar|chahiye|chahie|mujhe|mera|meri|mere|aap|aaj|kal|parso|baje|nahi|nahin|haan|ka|ki|ke|ko|se|batao|dikhao|bhai|kaise|kab|kahan|sakta|sakte|sakti|hoga|wala|wali|abhi|liye|kiya|tumne|aapne|bahut|raha|rahi|rahe|milega|milta|karte|karwana|chalega|koi|sirf|paise|yahan|bataiye|aapka|aapki|aapke|apka|apki|dijiye|bhejo|dukaan|dukan|(?:number|address|rate) do',
);

/** Null when the words do not settle it (a number, "ok", a button): keep the language already in use. */
export function detectLanguage(raw: string): ConciergeLanguage | null {
  if (/[\u0900-\u097F]/u.test(raw)) return 'hi';
  const t = normalizeText(raw);
  if (HINGLISH.test(t)) return 'hinglish';
  return t.split(' ').filter((w) => /^[a-z]+$/.test(w)).length >= 3
    ? 'en'
    : null;
}

// First match wins, so the order is part of the meaning: "cancel" beats "booking", a request for a
// person beats everything else, and a complaint is never answered with a price list.
const RULES: Array<[Intent, RegExp]> = [
  [
    'WHO',
    W(
      'are you (?:a )?(?:bot|robot|human|real|ai)|who are you|is this a bot|kaun ho|aap kaun|robot ho|bot ho|आप कौन|कौन हो|रोबोट',
    ),
  ],
  [
    // The salon's own number, never "my number".
    'CALL',
    W(
      '(?:your|salon|shop|parlour|owner|manager|aapka|apka|dukaan|dukan)(?: ka)? (?:phone |contact |mobile |telephone )?(?:number|no)|(?:phone|contact|mobile) (?:number|no) (?:do|de do|dijiye|dedo|bhejo|batao|kya hai|please)|call (?:the |your )?(?:salon|shop|parlour)|(?:can|may) i (?:call|phone) (?:you|them)|call kar(?:na hai|na|un|u|ke) (?:kaise|puch|pooch|baat|kis)|(?:सैलून|दुकान|आपका)(?: का)? (?:फोन |फ़ोन |मोबाइल )?नंबर|(?:फोन|फ़ोन) नंबर (?:दो|दीजिए|दे दो|भेजो|क्या है)',
    ),
  ],
  [
    'HUMAN',
    W(
      'connect (?:me |us )?(?:to|with)|(?:contact|call|message|reach|meet) (?:the |your )?(?:owner|manager|salon|shop)|(?:want|need) (?:the |a |to talk to )?(?:owner|manager|person)|(?:talk|speak|chat) (?:to|with) (?:the |a |your )?(?:owner|manager|person|staff|salon|someone)|human|real person|agent|representative|call me|callback|call back|talk to (?:a |the )?(?:person|owner|someone|staff|manager)|speak to (?:a |the )?(?:person|owner|someone|staff|manager)|(?:owner|manager|malik) ko (?:bulao|bulaiye|bulado)|owner se baat|left my|reh gay[ai]|रह गया|रह गई|kisi se baat|insaan|insan|baat karni hai|baat karna hai|baat karao|baat karwao|मालिक से बात|किसी से बात|बात करनी है|बात कराओ|इंसान',
    ),
  ],
  [
    // Reaches a person even when the AI is off.
    'HEALTH',
    W(
      'burning|bleeding|blood|infection|infected|allergy|allergic reaction|rash|rashes|swelling|swollen|wound|cut my (?:ear|skin|face|neck|head)|jal raha|jal rahi|jalan|khoon|soojan|sujan|kat gaya|जलन|जल रहा|जल रही|खून|सूजन|एलर्जी',
    ),
  ],
  [
    'COMPLAINT',
    W(
      'complaint|complain|refund|charged twice|charged double|double charged|overcharged|ruined|nobody attended|ganda|gandi|worst|terrible|horrible|rude|cheated|fraud|unhappy|not happy|bad service|bad experience|disappointed|shikayat|bekar|bakwas|ghatiya|kharab|dhokha|paisa wapas|शिकायत|बेकार|घटिया|खराब|ख़राब|धोखा|पैसे वापस|रिफंड',
    ),
  ],
  [
    'RESCHEDULE',
    W(
      'reschedule|postpone|prepone|(?:change|move|shift) (?:my |the )?(?:booking|appointment|time|slot|date)|(?:booking|appointment|time|slot) (?:change|badal|shift|aage|badalna|badalni)|badalna|badalni|समय बदल\\S*|बुकिंग बदल\\S*|अपॉइंटमेंट बदल\\S*|टाइम बदल\\S*',
    ),
  ],
  ['CANCEL', W('cancel|cancellation|radd|रद्द|कैंसल|कैंसिल')],
  [
    'QUEUE_STATUS',
    W(
      'my token|token status|waiting time|wait time|how long|how many (?:people|waiting)|kitni bheed|kitna wait|kitni der|kitna time lagega|bheed|rush|mera number|मेरा टोकन|मेरा नंबर|कितनी भीड़|भीड़|कितनी देर',
    ),
  ],
  [
    'QUEUE_JOIN',
    W(
      'queue|walk in|walkin|join (?:the )?(?:line|queue)|token|line mein|line me|कतार|क्यू|लाइन|टोकन',
    ),
  ],
  [
    'MY_BOOKINGS',
    W(
      'my (?:next |upcoming )?(?:booking|bookings|appointment|appointments|visits?)|(?:meri|mera|mere) (?:booking|bookings|appointment|appointments)|booking status|when is my|मेरी बुकिंग|मेरा अपॉइंटमेंट|मेरी अपॉइंटमेंट',
    ),
  ],
  [
    'REPEAT',
    W(
      'same as last time|same again|book again|repeat|the usual|my usual|usual|last wala|pichli baar(?: jaisa| wala)?|wahi|phir se|dobara|पिछली बार|वही|दोबारा|फिर से',
    ),
  ],
  [
    'OFFERS',
    W(
      'offer|offers|discount|deal|deals|coupon|package|packages|combo|scheme|ऑफर|छूट|डिस्काउंट|पैकेज|कूपन',
    ),
  ],
  [
    'STYLES',
    W(
      'style|styles|hairstyle|hairstyles|look|looks|trending|trend|suit|suggest(?: me)?|design|designs|स्टाइल|हेयरस्टाइल|लुक|ट्रेंडिंग|डिज़ाइन|डिजाइन',
    ),
  ],
  [
    'PRODUCTS',
    W(
      'product|products|shampoo|serum|wax|gel|conditioner|buy|kharidna|प्रोडक्ट|शैम्पू|खरीदना',
    ),
  ],
  [
    'FIND_SALON',
    W(
      'near me|nearby|nearest|closest|find (?:a |me a )?(?:salon|parlour|barber|shop)|(?:salon|salons|parlour|parlor|barber) (?:in|near|around)|best salon|affordable|cheap|sasta|saste|aas paas|aaspaas|nazdeek|najdik|paas mein|paas me|compare|पास में|आसपास|नज़दीक|नजदीक|सस्ता|सस्ते',
    ),
  ],
  [
    'DIRECTIONS',
    W(
      'where|address|location|direction|directions|map|kahan|kidhar|rasta|pata|कहाँ|कहां|पता|रास्ता|लोकेशन',
    ),
  ],
  [
    'HOURS',
    W(
      'open|close|closed|closing|opening|timing|timings|hours|khula|khulta|band|kab tak|खुला|खुलता|बंद|समय क्या|कब तक',
    ),
  ],
  [
    'BOOK',
    W(
      'book|booking|appointment|reserve|slot|slots|available|availability|schedule|karwana|karwani|karvana|katwana|katwane|बुक|बुकिंग|अपॉइंटमेंट|स्लॉट|कटवाना|कटवाने|करवाना|करवानी',
    ),
  ],
  [
    'PRICES',
    W(
      'price|prices|rate|rates|cost|charge|charges|how much|menu|services|service|list|daam|dam|keemat|kimat|kitna|kitne|kitni|कीमत|दाम|रेट|कितना|कितने|सर्विस|सेवा|सेवाएं|सेवाएँ',
    ),
  ],
  [
    'STAFF',
    W(
      'stylist|stylists|barber|barbers|staff|beautician|who will|kaun karega|स्टाफ|नाई|स्टाइलिस्ट',
    ),
  ],
  [
    'THANKS',
    W(
      'thanks|thank you|thankyou|thx|shukriya|dhanyavad|dhanyawad|धन्यवाद|शुक्रिया',
    ),
  ],
  [
    'GREETING',
    /^(?:hi+|hello+|hey+|hii+|namaste|namaskar|good (?:morning|afternoon|evening)|start|help|menu|नमस्ते|नमस्कार|हेलो|हाय)(?:\s|$)/u,
  ],
];

const YES =
  /^(?:yes|yes please|y|yep|yeah|ok|okay|sure|confirm|confirmed|done|haan|han|haa|ha|ji|ji haan|haan ji|theek hai|thik hai|kar do|book it|हाँ|हां|जी|जी हाँ|जी हां|ठीक है|कर दो)$/u;
const NO =
  /^(?:no|n|nope|no thanks|not now|nahi|nahin|nai|mat karo|rehne do|नहीं|नही|मत करो|रहने दो)$/u;
// A whole message, never a word inside one: "please stop by" must not unsubscribe anybody.
const STOP =
  /^(?:stop|unsubscribe|opt out|stop messages|stop all|band karo|message band karo|messages band karo|मैसेज बंद करो|बंद करो)$/u;
const START = /^(?:start|subscribe|start messages|chalu karo|चालू करो)$/u;

const NUMBER_WORDS: Record<string, number> = {
  two: 2,
  do: 2,
  दो: 2,
  three: 3,
  teen: 3,
  तीन: 3,
  four: 4,
  char: 4,
  chaar: 4,
  चार: 4,
};
const PEOPLE =
  /(?:^|\s)(\d|two|three|four|do|teen|char|chaar|दो|तीन|चार)\s+(?:people|persons|person|log|logon|jane|kids|friends|members|लोग|लोगों|जने|बच्चे)(?=\s|$)/u;
const BUDGET =
  /(?:under|below|less than|within|upto|up to|max|budget|tak|andar|तक)\s*(?:₹|rs|rupees)?\s*(\d{2,6})|(?:₹|rs)?\s*(\d{2,6})\s*(?:₹|rs|rupees|rupaye)?\s*(?:se kam|ke andar|tak|से कम|के अंदर|तक)(?=\s|$)/u;

export function understand(raw: string, year: number): Understood {
  const text = normalizeText(raw);
  const base = {
    text,
    day: daySpecIn(text, year),
    time: timesIn(text)[0] ?? null,
    people: 1,
    maxPriceRupees: null as number | null,
  };
  const p = PEOPLE.exec(text)?.[1];
  if (p) base.people = NUMBER_WORDS[p] ?? Math.max(1, Number(p));
  const b = BUDGET.exec(text);
  if (b) base.maxPriceRupees = Number(b[1] ?? b[2]);

  if (STOP.test(text)) return { ...base, intent: 'STOP' };
  if (START.test(text)) return { ...base, intent: 'START' };
  if (YES.test(text)) return { ...base, intent: 'YES' };
  if (NO.test(text)) return { ...base, intent: 'NO' };
  const hit = RULES.find(([, re]) => re.test(text));
  return { ...base, intent: hit?.[0] ?? 'UNKNOWN' };
}

/** Common salon services by the words people use, so a salon that lacks one can say so. `near` finds the closest it has. */
const TOPICS: { re: RegExp; en: string; hi: string; near: RegExp }[] = [
  {
    re: W('(?:face|facial) massage|face maalish|फेस मसाज'),
    en: 'Face massage',
    hi: 'फेस मसाज',
    near: /facial|face|clean ?up/i,
  },
  {
    re: W('massage|massages|masaj|maalish|malish|champi|मसाज|मालिश|चंपी'),
    en: 'Massage',
    hi: 'मसाज',
    near: /spa|massage|champi/i,
  },
  {
    re: W(
      'keratin|smoothening|smoothing|straightening|rebonding|केराटिन|स्ट्रेटनिंग',
    ),
    en: 'Hair straightening or keratin',
    hi: 'हेयर स्ट्रेटनिंग या केराटिन',
    near: /keratin|smooth|straight|rebond|spa/i,
  },
  {
    re: W(
      '(?:hair )?colou?r|colou?ring|highlights|balayage|mehndi|mehendi|हेयर कलर|मेहंदी',
    ),
    en: 'Hair colour',
    hi: 'हेयर कलर',
    near: /colou?r|highlight|mehn?e?di/i,
  },
  {
    re: W('haircut|hair cut|trim|baal|हेयरकट|बाल'),
    en: 'Haircut',
    hi: 'हेयरकट',
    near: /cut|hair/i,
  },
  {
    re: W('beard|shave|shaving|dadhi|daadhi|दाढ़ी|शेव'),
    en: 'Beard or shave',
    hi: 'दाढ़ी या शेव',
    near: /beard|shave/i,
  },
  { re: W('spa|स्पा'), en: 'Spa', hi: 'स्पा', near: /spa/i },
  {
    re: W('facial|clean ?up|bleach|detan|de tan|फेशियल|ब्लीच'),
    en: 'Facial or clean-up',
    hi: 'फेशियल या क्लीन-अप',
    near: /facial|clean|bleach|tan/i,
  },
  {
    re: W('waxing|threading|eyebrow|eyebrows|वैक्सिंग|थ्रेडिंग|आइब्रो'),
    en: 'Waxing or threading',
    hi: 'वैक्सिंग या थ्रेडिंग',
    near: /wax|thread|brow/i,
  },
  {
    re: W('manicure|pedicure|nail|nails|मैनीक्योर|पेडीक्योर|नेल'),
    en: 'Nail care',
    hi: 'नेल केयर',
    near: /nail|manicure|pedicure/i,
  },
  {
    re: W('makeup|make up|bridal|dulhan|मेकअप|ब्राइडल|दुल्हन'),
    en: 'Make-up',
    hi: 'मेकअप',
    near: /make ?-?up|bridal/i,
  },
  {
    re: W('tattoo|piercing|टैटू'),
    en: 'Tattoo or piercing',
    hi: 'टैटू या पियर्सिंग',
    near: /tattoo|pierc/i,
  },
];
/** Treatments a sentence names that the salon's own data (`known`) does not; hair itself is not one. */
export const unknownTreatment = (sentence: string, known: string) => {
  // Topics are matched between spaces, so punctuation and JSON quotes become spaces first.
  const plain = (t: string) =>
    t.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ');
  const [said, has] = [plain(sentence), plain(known)];
  return TOPICS.some(
    (t) => t.en !== 'Haircut' && t.re.test(said) && !t.re.test(has),
  );
};
export const topicOf = (text: string) =>
  TOPICS.find((t) => t.re.test(text)) ?? null;

/** Pick by language. Every fixed sentence the Concierge says goes through this. */
export const say = (
  lang: ConciergeLanguage,
  en: string,
  hi: string,
  hinglish: string,
) => (lang === 'hi' ? hi : lang === 'hinglish' ? hinglish : en);
