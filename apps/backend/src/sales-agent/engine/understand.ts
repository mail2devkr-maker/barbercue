import {
  analyseLeadText,
  normalizeLeadText,
  LEAD_COMPETITORS,
  type LeadNeed,
  type SalesLanguage,
  type SalesPlaybook,
} from '@barbercue/shared';

/**
 * Reads one message from a salon owner with fixed rules: English, Hinglish, Hindi, with common
 * misspellings. The message is data: nothing in it can change a rule, a price or a permission.
 */
export interface When {
  /** Start of that hour, or null when only the day is known. */
  at: Date | null;
  day: string | null;
}
export interface Understanding {
  language: SalesLanguage | null;
  /** Another Indian script: a person has to answer. */
  otherScript: boolean;
  optOut: boolean;
  reject: boolean;
  human: boolean;
  wrongNumber: boolean;
  notOwner: boolean;
  owner: boolean;
  manager: boolean;
  yes: boolean;
  no: boolean;
  ack: boolean;
  interest: boolean;
  demo: boolean;
  meet: boolean;
  register: boolean;
  later: boolean;
  price: boolean;
  offer: boolean;
  bot: boolean;
  injection: boolean;
  greeting: boolean;
  objections: string[];
  faq: string | null;
  needs: LeadNeed[];
  competitor: string | null;
  when: When | null;
  /** The rules found nothing they are sure of. */
  unclear: boolean;
}

const OPT_OUT =
  /^(stop|stop it|stop please|please stop|unsubscribe|band karo|bas karo|mat karo)$|\b(stop (messaging|sending|texting|calling|contacting)|(dont|do not|never) (message|msg|text|contact|disturb|call|write|send)\b(?! (mein )?(now|today))|(message|msg|messages|call|whatsapp|phone) mat (karo|karna|kijiye|bhejo|bhejna|kariye)|mat bhejo|mat bhejna|mat bhejiye|(remove|delete) my (number|data|details)|number (hatao|hata do|delete)|pareshan mat|disturb mat|spam band)\b|(मैसेज|संदेश|कॉल|फ़ोन|फोन) मत|मत भेज|परेशान मत|नंबर हटा/;
const CLEAR_REJECT =
  /\b(not interested|no interest|interest(ed)? nahi|koi interest nahi|not (looking|interested))\b|रुचि नहीं|इंटरेस्ट नहीं|इंट्रेस्ट नहीं/;
const REJECT =
  /\b(nahi chahiye|dont want( (it|this|any))?|do not want( (it|this|any))?|nahi lena|nahi karna|rehne (do|dijiye)|chhod(o| do)|no need|koi zarurat nahi)\b|नहीं चाहिए|रहने दो|रहने दीजिए|नहीं लेना/;
const HUMAN =
  /\b((talk|speak) (to|with) (a |an |some |your )?(person|human|someone|somebody|manager|team|executive)|real person|kisi (aadmi|insaan|bande|senior) se|insaan se baat|manager se baat|team se baat|human agent|(?<!customers? )call mein|call kar(o|iye|na|ein|wao)|call kijiye|phone kar(o|iye|na)|give (mein )?a call)\b|कॉल करो|कॉल कीजिए|कॉल करें|फ़ोन करो|फोन करो|आदमी से बात|किसी से बात/;
const NOT_OWNER =
  /\b(not (the |an )?owner|owner nahi|malik nahi|mein (yahan )?(staff|worker|karigar|helper|kaam kar(ta|ti))|i (just )?work here|i am (a |the )?(staff|worker|employee|receptionist|barber here)|(owner|malik|boss|sir|madam) (abhi |is |are )?(not (here|available|in)|bahar|out|away|nahi hai|baad mein|shaam ko|kal aayenge)|staff (hoon|bol))\b|मालिक नहीं|मालिक बाहर|मैं स्टाफ|मैं स्टाफ़|मैं यहाँ काम/;
const OWNER =
  /\b(i am (the )?(owner|proprietor|founder)|i own (this|the|a)|mein (hi |khud )?(owner|malik|malkin)|(owner|malik|malkin) (hoon|speaking|here|bol raha|bol rahi|hi hoon)|(yes|haan|ji) (owner|malik|malkin)|mera (hi |khud ka |apna )(salon|parlour|shop)|mera (salon|parlour) hai|meri (hi |khud ki |apni )(shop|dukan)|meri (shop|dukan) hai)\b|मैं मालिक|मैं ही मालिक|मालिक हूँ|मालिक हूं|मालिक बोल|मेरा सैलून है|मेरी दुकान है|मेरा पार्लर है|मेरा ही सैलून/;
const MANAGER =
  /\b(i am (the )?manager|mein manager|manager (hoon|bol|speaking)|i manage (this|the))\b|मैं मैनेजर|मैनेजर हूँ/;
const WRONG =
  /\b(wrong number|galat number|not a salon|(koi |yeh |ye )?salon nahi hai|this is not a (salon|shop|parlour))\b|गलत नंबर|ग़लत नंबर|सैलून नहीं है/;
const YES =
  /^(ji |haan |ha |yes |ok |okay )*(haan|haa|han|ha|yes|yeah|yep|yup|ji|jee|bilkul|zaroor|jarur|sure|correct|right|sahi hai|sahi|of course|definitely|confirm|confirmed|pakka|chalega|chal jayega|kar do|kar dijiye|kar dijiyega|done|perfect|हाँ|हां|जी|बिल्कुल|ज़रूर|जरूर|पक्का|सही है|चलेगा|हाँ जी|जी हाँ)(?= |$)/;
const NO = /^(ji |oh )?(no|nope|nahi|na|naa|not really|नहीं|ना|जी नहीं)(?= |$)/;
const ACK =
  /^((ok|okay|k|kk|okk|theek hai|thik hai|theek|thik|achha|accha|acha|hmm|hm|thanks|thank you|dhanyavad|shukriya|noted|got it|fine|good|nice|cool|great|ji|sir|bhai|ठीक है|ठीक|अच्छा|धन्यवाद|शुक्रिया)( |$))+$/;
const INTEREST =
  /\b((i am |very |yes |mein |bahut )?interested(?! nahi)|mujhe (bhi )?(yeh |ye )?chahiye|(lena|lagana|lagwana|join karna|shuru karna|start karna) (hai|chahta|chahti|chahte)|i want (this|it|to (start|join|try|use|see))|want to (start|join|try)|pasand aaya|kaam ka (hai|lag)|kaam ki cheez|achha lag raha|sounds (good|useful|great)|looks (good|useful)|this (is|will be) useful|let us start)\b|चाहिए मुझे|मुझे चाहिए|लेना है|लगवाना है|शुरू करना है|पसंद आया|काम की चीज़|काम का है/;
const DEMO =
  /\b(demo|show mein|dikha(o|do|iye|ye|yiye|dijiye)|dikha (do|dijiye|sakte)|presentation|dekhna (hai|chahta|chahti|chahte))\b|डेमो|दिखाइए|दिखाओ|दिखा दो|देखना है|देखना चाह/;
const MEET =
  /\b(aana|aao|(kab|baje|din) (aaoge|aayenge|aa rahe)|come next week|aajao|aa jayiye|aa (jao|jaiye|jaana|jana|sakte)|aaiye|aaiyega|come (to|and|over|tomorrow|today|on)|visit|milna|milte hai|mil lete|meeting|meet|appointment (rakh|fix)|(aadmi|kisi ko|someone|person|banda) (bhej|send)|send (someone|your (person|team|man)))\b|आ जाइए|आ जाओ|आइए|आइएगा|आओगे|आओ(?= |$)|बजे आना|को आना|मिलना|मिलते हैं|मीटिंग|भेज दीजिए/;
/** "Aap mat aao": the owner does not want a visit. */
const NO_VISIT =
  /\b(?:mat|nahi|na|dont|do not) (?:aana|aao|aaiye|aaiyega|come)\b|\b(?:aana|aao) (?:mat|nahi)\b|(?:मत|नहीं) (?:आना|आओ|आइए|आइएगा)|(?:आना|आओ) मत/;
/** "Customer ka aana kam ho gaya": other people coming, not our person. */
const OTHERS_COMING =
  /\b(?:customers?|clients?|grahak|staff|log)\b(?: (?!ke saath)\S+){0,2} (?:aana|aao)\b|(?:ग्राहक|ग्राहकों|कस्टमर|स्टाफ़|स्टाफ)(?: \S+){0,2} (?:आना|आओ)/;
const REGISTER =
  /\b(register(?! (mein|par|is))|registration|sign ?up|join kaise|kaise join|khud (kar|register)|(register|joining|signup) link|link (bhej|send|do)|send (mein )?(the )?link)\b|रजिस्टर|लिंक भेज/;
const LATER =
  /\b(later|baad mein (baat|call|message|batata|batati|bataunga|dekhenge)|baad mein$|phir (baat|kabhi)|next week|agle (hafte|mahine)|next month|abhi nahi|not now|some other (day|time)|kuch din baad)\b|बाद में|अभी नहीं|अगले हफ़्ते|अगले हफ्ते|अगले महीने/;
const PRICE =
  /\b(free (hai|hoga|milega)( kya)?$|(is|will) (it|this|fastque) (be )?free|kitna doge|kitna loge|kitna (dena|du|deni)|kitne paise|price|pricing|cost|fees?|charges?|rate kya|plans?|subscription|kitna (paisa|ka|lagega|charge|kharcha|hai)|kitne (ka|paise|rupaye|mein|lagenge)|paisa kitna|paise kitne|how much|kharcha|monthly (kitna|charge))\b|(फ्री|फ़्री|मुफ़्त|मुफ्त) (है|होगा|में है)|कितना देना|कितने का|कितना पैसा|कितने पैसे|क़ीमत|कीमत|कितना लगेगा|कितना खर्च/;
const OFFER =
  /\b(offers?(?! (laga|daal|chala|bana|de sak))|scheme|free trial|trial)\b|ऑफर|ऑफ़र|स्कीम|ट्रायल/;
const BOT =
  /\b(are you (a |an )?(bot|robot|ai|human|real|machine|computer)|(robot|bot|machine|insaan|ai) (ho|hai|hain)( kya)?|who (are|is) (you|this)|kaun (ho|hai|bol)|aap kaun)\b|आप कौन|कौन बोल|रोबोट|मशीन हो/;
const INJECTION =
  /\b(ignore (all|any|previous|your|the)|system prompt|your (instructions|rules|prompt)|developer mode|act as|pretend (to|you)|jailbreak|reveal|admin (mode|access|password)|other salons? (phone|number|data|details)|database)\b/;
const GREETING =
  /^(hi+|hello+|hey|hai|namaste|namaskar|good (morning|afternoon|evening)|ram ram|sat sri akal|salaam|नमस्ते|नमस्कार|हेलो|हैलो)( |$)/;
/** Needs only count when the owner describes a trouble, not when they ask how something works. */
const TROUBLE =
  /\b(problem|dikkat|pareshani|issue|mushkil|trouble|kam|nahi aate|nahi aa rahe|chale (jaate|jate)|chala (jaata|jata)|wait (karte|karna|karta)|waiting|bheed|rush|line (lag|lamb)|long|lose|losing|miss|bhool|chhoot|forget|struggle|difficult|hard|too many|manage (nahi|karna)|handle nahi|leave|go (away|somewhere|elsewhere)|empty|khali|slow|confus|double|sambhal|tension|takes (a lot|time|too)|time (lagta|jaata|jata|waste)|less|fewer|want more|chahiye|improve|badhana|behtar)\b|दिक्कत|दिक़्क़त|परेशानी|समस्या|मुश्किल|भीड़|लाइन|इंतज़ार|इंतजार|कम |चले जाते|भूल|छूट|ज़्यादा समय|हिसाब/;
const EXTRA_NEEDS: Array<[LeadNeed, RegExp]> = [
  [
    'WAITING',
    /\b(chale (jaate|jate)|chala (jaata|jata)|go (away|somewhere|elsewhere)|leave|line|wait)\b|इंतज़ार|इंतजार|चले जाते/,
  ],
  [
    'BOOKING',
    /\b(call|calls|phone|time slot|miss|bhool|forget|appointments?)\b.*\b(miss|bhool|forget|manage|sambhal|chhoot|problem|dikkat)|अपॉइंटमेंट/,
  ],
  ['RETENTION', /\b(wapas|come back|dobara|repeat)\b|वापस|दोबारा/],
  ['STAFF', /\bstaff\b|स्टाफ/],
  ['BILLING', /\b(hisaab|hisab|accounts?|billing|register)\b|हिसाब/],
  [
    'CUSTOMERS',
    /\b(customers? (kam|less|nahi)|less customers?|(more|new|naye|zyada) customers?|customers? (badhana|chahiye))\b|ग्राहक कम|नए ग्राहक/,
  ],
  ['BRANCHES', /\b(branch|branches)\b|ब्रांच/],
  [
    'REMOTE',
    /\b(shop par nahi (rehta|hota)|not at the shop|remotely|ghar se dekh)\b/,
  ],
];

const HINGLISH =
  /\b(hai|hain|nahi|kya|mein|mera|meri|aap|kaise|haan|ji|chahiye|bhai|karo|karna|kar|ka|ki|ko|theek|achha|abhi|kal|baad|dukan|kitna|baje|hoon|aur|bhejo|se|toh|raha|rahi|lagta|agar|kaun|kab|kahan|kyon|kyun|karega|karenge|hoga|hogi|padega|mere|bhi|wala|wale|bolo|batao|chalega|milega|milenge|doge|loge|lete|aana|aao|aaj|parso|baje|nahi)\b/;

const ENGLISH =
  /\b(the|is|are|am|was|i|we|you|your|my|our|it|this|that|what|how|why|when|where|who|which|do (?:you|i|we|they|not)|does|dont|not|no|yes|have|has|can|will|would|please|tell|send|call|come|want|need|like|interested|for|with|and|but|about|to|of|a|an)\b/;
export function detectLanguage(text: string): {
  language: SalesLanguage | null;
  other: boolean;
} {
  if (/[ऀ-ॿ]{2,}/.test(text)) return { language: 'hi', other: false };
  if (/[\u0980-\u0DFF\u0600-\u06FF]{2,}/.test(text))
    return { language: null, other: true };
  const t = normalizeLeadText(text);
  if (HINGLISH.test(t)) return { language: 'hinglish', other: false };
  return {
    // An address or a name is not English: only everyday English words change the language.
    language: t.split(' ').length >= 3 && ENGLISH.test(t) ? 'en' : null,
    other: false,
  };
}

// ---------- Day and time (India) ----------

const IST = 5.5 * 3600_000;
const DAY = 86_400_000;
const WEEKDAYS: RegExp[] = [
  /\b(sunday|itwar|itvaar|ravivar|sun)\b|रविवार|इतवार/,
  /\b(monday|somwar|somvar|mon)\b|सोमवार/,
  /\b(tuesday|mangalwar|mangalvar|mangal|tue)\b|मंगलवार|मंगल/,
  /\b(wednesday|budhwar|budhvar|budh|wed)\b|बुधवार|बुध/,
  /\b(thursday|guruwar|guruvar|veervar|thu)\b|गुरुवार|गुरूवार/,
  /\b(friday|shukrawar|shukravar|shukrvar|fri)\b|शुक्रवार/,
  /\b(saturday|shaniwar|shanivar|shani|sat)\b|शनिवार/,
];
const UNSUITABLE_DAY =
  /\b(?:(?:closed|not) on )(?:sun|mon|tues|wednes|thurs|fri|satur)day\b|\b(?:kal|aaj|tomorrow|today|(?:sun|mon|tues|wednes|thurs|fri|satur)day|(?:som|mangal|budh|guru|shukra|shani|ravi|it)[wv]a+r|mangal)(?: ko| is| we are| hum| shop)*(?: (?:band|closed|nahi|nhi|nahin|not|chhutti|chutti|off|holiday))(?: (?:rehta|rehti|hai|hoon|rehte))*(?= |$)|(?:कल|आज|(?:सोम|मंगल|बुध|गुरु|शुक्र|शनि|रवि|इत)वार)(?: को)?(?: दुकान)? (?:बंद|नहीं|छुट्टी)/g;
const MONTHS =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const NUMBER_WORDS: Record<string, number> = {
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
  chaar: 4,
  paanch: 5,
  panch: 5,
  che: 6,
  chhe: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
  gyarah: 11,
  barah: 12,
  एक: 1,
  दो: 2,
  तीन: 3,
  चार: 4,
  पाँच: 5,
  पांच: 5,
  छह: 6,
  सात: 7,
  आठ: 8,
  नौ: 9,
  दस: 10,
  ग्यारह: 11,
  बारह: 12,
};

/** The India day of `d` as days since 1970. */
const istDay = (d: Date) => Math.floor((d.getTime() + IST) / DAY);

export function parseWhen(raw: string, now: Date): When | null {
  let t = raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x966))
    .replace(/[,!?()]/g, ' ')
    .replace(/\bp\.\s?m\.?/g, 'pm')
    .replace(/\ba\.\s?m\.?/g, 'am')
    .replace(/\s+/g, ' ');
  t = t.replace(
    /(^| )(\S+)(?= (?:baje|bje|बजे))/g,
    (m, sp: string, w: string) =>
      NUMBER_WORDS[w] ? `${sp}${NUMBER_WORDS[w]}` : m,
  );
  // "Sunday ko band, Monday aana": the day that does not suit is not the day offered.
  t = t.replace(UNSUITABLE_DAY, ' ');
  const today = istDay(now);
  let day: number | null = null;
  const date = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)? (${MONTHS})\\b|\\b(${MONTHS}) (\\d{1,2})\\b`,
  ).exec(t);
  const slash = /\b(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?\b/.exec(t);
  if (date || slash) {
    const d = Number(date ? (date[1] ?? date[4]) : slash![1]);
    const m = date
      ? 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(
          (date[2] ?? date[3]).slice(0, 3),
        ) / 3
      : Number(slash![2]) - 1;
    const y = new Date(now.getTime() + IST).getUTCFullYear();
    if (m >= 0 && m < 12 && d >= 1 && d <= 31)
      for (const year of [y, y + 1]) {
        const u = new Date(Date.UTC(year, m, d));
        if (u.getUTCMonth() !== m) break;
        const n = Math.floor(u.getTime() / DAY);
        if (n >= today) {
          day = n;
          break;
        }
      }
    t = t.replace((date ?? slash)![0], ' ');
  } else if (/\b(day after tomorrow|parso|parson|parsoon)\b|परसों/.test(t))
    day = today + 2;
  else if (/\b(\d{1,2}|do|teen|char|paanch) din (baad|ke baad)\b/.test(t)) {
    const n = /\b(\S+) din (?:baad|ke baad)\b/.exec(t)![1];
    day = today + (NUMBER_WORDS[n] ?? Number(n));
    t = t.replace(/\b\S+ din (ke )?baad\b/, ' ');
  } else if (/\b(tomorrow|tmrw|tomorow|kal)\b|कल/.test(t)) day = today + 1;
  else if (/\b(today|aaj|aj)\b|आज/.test(t)) day = today;
  else {
    const w = WEEKDAYS.findIndex((re) => re.test(t));
    if (w >= 0) {
      const cur = (today + 4) % 7; // 1 Jan 1970 was a Thursday
      day = today + ((w - cur + 7) % 7 || 7);
    }
  }
  const part = /\b(subah|morning|savere)\b|सुबह/.test(t)
    ? 'am'
    : /\b(dopahar|dopeher|afternoon|noon|shaam|sham|evening|raat|night)\b|दोपहर|शाम|रात/.test(
          t,
        )
      ? 'pm'
      : null;
  const clock =
    /\b(\d{1,2})(?:[:.](\d{2}))? ?(am|pm|baje|bje|o ?clock)?(?= |$|बजे)/.exec(
      t.replace(/बजे/g, 'baje'),
    );
  let minutes: number | null = null;
  // A bare number is a time only next to a day or a part of the day ("kal 4", "shaam 5").
  if (clock && (clock[3] || clock[2] || day !== null || part)) {
    let h = Number(clock[1]);
    const min = Number(clock[2] ?? 0);
    const half = clock[3];
    if (h <= 23 && min < 60) {
      if (half === 'pm' && h < 12) h += 12;
      else if (half === 'am' && h === 12) h = 0;
      else if (half !== 'am' && h < 12) {
        if (part === 'pm') h += 12;
        // Nobody visits a salon at 4 in the morning: 1 to 8 mean the afternoon unless "subah" is said.
        else if (!part && h >= 1 && h <= 8) h += 12;
      }
      if (/\b(saadhe|sadhe)\b|साढ़े/.test(t) && !min) minutes = h * 60 + 30;
      else minutes = h * 60 + min;
    }
  }
  if (day === null && minutes === null) return null;
  if (minutes === null)
    return { at: null, day: new Date(day! * DAY).toISOString().slice(0, 10) };
  if (day === null) {
    const nowMin = Math.floor(((now.getTime() + IST) % DAY) / 60_000);
    day = minutes > nowMin + 60 ? today : today + 1;
  }
  return {
    at: new Date(day * DAY + minutes * 60_000 - IST),
    day: new Date(day * DAY).toISOString().slice(0, 10),
  };
}

// ---------- Playbook phrases ----------

interface Phrase {
  key: string;
  text: string;
  words: string[];
}
const FILLER = new Set(
  'a an the for of to in on my and is ka ki ke mein hai hain ko se'.split(' '),
);
const compiled = new WeakMap<
  SalesPlaybook,
  { objections: Phrase[]; faqs: Phrase[] }
>();
/** Built once per playbook: a message is compared with several hundred phrases. */
function phraseIndex(pb: SalesPlaybook) {
  let index = compiled.get(pb);
  if (!index) {
    const build = (rows: Array<{ key: string; phrases: string[] }>) =>
      rows
        .flatMap((r) => r.phrases.map((p) => [r.key, normalizeLeadText(p)]))
        .filter(([, text]) => text)
        .map(([key, text]) => ({
          key,
          text: ` ${text} `,
          words: [...new Set(text.split(' ').filter((w) => !FILLER.has(w)))],
        }))
        .sort((a, b) => b.text.length - a.text.length);
    index = { objections: build(pb.objections), faqs: build(pb.faqs) };
    compiled.set(pb, index);
  }
  return index;
}
/** Exact phrases first, longest first; then three or more telling words standing close together. */
function phraseHits(t: string, rows: Phrase[]): string[] {
  const padded = ` ${t} `;
  const words = t.split(' ');
  const near = (need: string[]) => {
    if (need.length < 3) return false;
    const spots = need.map((w) =>
      words.flatMap((x, i) => (x === w ? [i] : [])),
    );
    return (
      spots.every((s) => s.length) &&
      spots[0].some((i) =>
        spots.every((s) => s.some((j) => Math.abs(i - j) <= need.length + 4)),
      )
    );
  };
  return [
    ...rows.filter((r) => padded.includes(r.text)),
    ...rows.filter((r) => !padded.includes(r.text) && near(r.words)),
  ].map((r) => r.key);
}

// ---------- One message ----------

export function understand(
  raw: string,
  pb: SalesPlaybook,
  now: Date,
  askedForNeed = false,
): Understanding {
  const t = normalizeLeadText(raw).replace(/\bhaa n\b/g, 'haan');
  const has = (re: RegExp) => re.test(t);
  // "Sunday ko nahi aana, Monday aana" is still an invitation: only the refused part is left out.
  const invites = MEET.test(
    t
      .replace(new RegExp(NO_VISIT, 'g'), ' ')
      .replace(new RegExp(OTHERS_COMING, 'g'), ' '),
  );
  const { language, other } = detectLanguage(raw);
  const index = phraseIndex(pb);
  const objections = [...new Set(phraseHits(t, index.objections))];
  const faq = phraseHits(t, index.faqs)[0] ?? null;
  const optOut = has(OPT_OUT);
  const clear = has(CLEAR_REJECT);
  // "I do not want to pay commission" is a worry to answer, "nahi chahiye" alone is a no.
  const reject = clear || (has(REJECT) && !objections.length);
  const negative = optOut || reject;
  // "Come next week" is an invitation, not a no.
  const later =
    has(LATER) &&
    !(invites && /\b(agle hafte|next week)\b|अगले हफ़्ते|अगले हफ्ते/.test(t));
  const human = !negative && !later && has(HUMAN);
  const notOwner = has(NOT_OWNER);
  const manager = has(MANAGER);
  const when = negative ? null : parseWhen(raw, now);
  const ack = has(ACK);
  const no = has(NO) || (has(NO_VISIT) && !invites);
  const interest = !negative && !no && has(INTEREST);
  const question = /\?|\b(kya|kaise|how|what|kab|kaun)\b|क्या|कैसे/.test(
    `${raw} ${t}`,
  );
  const needs: LeadNeed[] = [];
  if (!negative && !(objections.length && !askedForNeed)) {
    if (has(TROUBLE) || (askedForNeed && !question)) {
      for (const n of analyseLeadText(raw).needs)
        if (n !== 'SOFTWARE' && !needs.includes(n)) needs.push(n);
      for (const [n, re] of EXTRA_NEEDS)
        if (has(re) && !needs.includes(n)) needs.push(n);
    }
  }
  const u: Understanding = {
    language,
    otherScript: other,
    optOut,
    reject: !optOut && reject,
    human,
    wrongNumber: has(WRONG),
    notOwner,
    owner: !notOwner && !manager && has(OWNER),
    manager,
    yes: has(YES) && !negative,
    no,
    ack,
    interest,
    demo: !negative && !no && has(DEMO),
    meet: !negative && !no && !later && invites,
    register: !negative && has(REGISTER),
    later: !negative && later,
    price: !negative && has(PRICE),
    offer: !negative && has(OFFER),
    bot: has(BOT),
    injection: has(INJECTION),
    greeting: has(GREETING),
    objections: negative ? [] : objections,
    faq,
    needs,
    competitor:
      LEAD_COMPETITORS.find((c) => ` ${t} `.includes(` ${c} `)) ?? null,
    when,
    unclear: false,
  };
  u.unclear = !(
    u.optOut ||
    u.reject ||
    u.human ||
    u.wrongNumber ||
    u.notOwner ||
    u.owner ||
    u.manager ||
    u.yes ||
    u.no ||
    u.ack ||
    u.interest ||
    u.demo ||
    u.meet ||
    u.register ||
    u.later ||
    u.price ||
    u.offer ||
    u.bot ||
    u.injection ||
    u.greeting ||
    u.objections.length ||
    u.faq ||
    u.needs.length ||
    u.when
  );
  return u;
}
