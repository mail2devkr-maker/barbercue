import {
  LEAD_NEEDS,
  type LeadNeed,
  type SalesEvidence,
  type SalesFactor,
  type SalesFeature,
  type SalesLanguage,
  type SalesPlaybook,
  type SalesSay,
  type SalesSegment,
  type SalesStage,
} from '@barbercue/shared';
import type { Understanding } from './understand';

/**
 * The sales conversation as a saved state machine: same state and message, same answer. It decides
 * what is said and what counts as proof; a model may only help to understand and to word it
 * (see sales-brain.service.ts). Every fact comes from the published playbook or the plan table.
 */
export type Ask =
  | 'OWNER'
  | 'DECIDES'
  | 'OWNER_WHEN'
  | 'NEED'
  | 'USEFUL'
  | 'MEET'
  | 'WHEN'
  | 'ADDRESS'
  | 'CONFIRM'
  | 'PATH';
export interface SalesMemory {
  introduced: boolean;
  pending: Ask | null;
  asked: Partial<Record<Ask, number>>;
  owner: boolean;
  needs: LeadNeed[];
  unmet: LeadNeed[];
  explained: LeadNeed[];
  liked: LeadNeed[];
  understood: boolean;
  interested: boolean;
  agreed: boolean;
  proposedAt: string | null;
  proposedDay: string | null;
  confirmedAt: string | null;
  address: string | null;
  objections: string[];
  openObjection: string | null;
  competitor: string | null;
  priceTold: string[];
  offersTold: string[];
  assetsSent: string[];
  unresolved: string[];
  unclear: number;
  declines: number;
  /** Messages in a row that told us nothing ("ok", the same request again). */
  idle: number;
  /** Said goodbye: a mere "ok" after that is not answered. */
  closed: boolean;
  /** The last answers given, so none is repeated word for word. */
  said: string[];
}
export const newMemory = (address: string | null): SalesMemory => ({
  introduced: false,
  pending: null,
  asked: {},
  owner: false,
  needs: [],
  unmet: [],
  explained: [],
  liked: [],
  understood: false,
  interested: false,
  agreed: false,
  proposedAt: null,
  proposedDay: null,
  confirmedAt: null,
  address,
  objections: [],
  openObjection: null,
  competitor: null,
  priceTold: [],
  offersTold: [],
  assetsSent: [],
  unresolved: [],
  unclear: 0,
  declines: 0,
  idle: 0,
  closed: false,
  said: [],
});

export interface TurnContext {
  playbook: SalesPlaybook;
  salon: string;
  segment: SalesSegment;
  language: SalesLanguage;
  city: string | null;
  plans: Array<{ name: string; rupees: number; days: number }>;
  trialDays: number;
  features: Record<SalesFeature, boolean>;
  visitHours: [number, number];
  now: Date;
}
export type Effect =
  | { type: 'OPT_OUT' }
  | { type: 'REJECT' }
  | { type: 'INVALID_CONTACT' }
  | { type: 'OWNER_UNAVAILABLE' }
  | { type: 'HANDOVER'; reason: string }
  | { type: 'READY' }
  | { type: 'JOIN_LINK' }
  | { type: 'ASSET'; key: string }
  | { type: 'LATER'; day: string | null };
export interface Turn {
  text: string;
  /** What this message does, for analytics, the simulator and the wording check. */
  act: string;
  stage: SalesStage;
  memory: SalesMemory;
  proofs: SalesEvidence[];
  objections: Array<{ key: string; quote: string }>;
  resolved: string[];
  effects: Effect[];
  /** Tappable answers for the question asked. */
  buttons: Array<{ id: string; title: string }>;
}

const s = (en: string, hinglish: string, hi: string): SalesSay => ({
  en,
  hinglish,
  hi,
});
const SAY = {
  intro: s(
    "Hello, I am FastQue's AI assistant.",
    'Namaste, main FastQue ka AI assistant hoon.',
    'नमस्ते, मैं FastQue का AI असिस्टेंट हूँ।',
  ),
  bot: s(
    "I am FastQue's AI assistant, not a person. A person from our team can also talk to you.",
    'Main FastQue ka AI assistant hoon, insaan nahi. Chahein to hamari team ka aadmi bhi baat kar sakta hai.',
    'मैं FastQue का AI असिस्टेंट हूँ, इंसान नहीं। चाहें तो हमारी टीम का आदमी भी बात कर सकता है।',
  ),
  stop: s(
    'Understood. I will not write to you again. Thank you for your time.',
    'Samajh gaya. Ab main aapko message nahi karunga. Aapke time ke liye shukriya.',
    'समझ गया। अब मैं आपको संदेश नहीं भेजूँगा। आपके समय के लिए शुक्रिया।',
  ),
  reject: s(
    'No problem, thank you for telling me clearly. I will not follow up. If you ever need FastQue, just write here.',
    'Koi baat nahi, saaf batane ke liye shukriya. Main follow-up nahi karunga. Kabhi zarurat ho to yahin likh dijiye.',
    'कोई बात नहीं, साफ़ बताने के लिए शुक्रिया। मैं फ़ॉलो-अप नहीं करूँगा। कभी ज़रूरत हो तो यहीं लिख दीजिए।',
  ),
  wrong: s(
    'Sorry for the trouble, I will correct this and not write again.',
    'Maaf kijiye, main ise theek kar dunga aur dobara message nahi karunga.',
    'माफ़ कीजिए, मैं इसे ठीक कर दूँगा और दोबारा संदेश नहीं करूँगा।',
  ),
  person: s(
    'Sure. I have told our team, a person will contact you on this number.',
    'Zaroor. Maine team ko bata diya hai, hamara aadmi isi number par aapse baat karega.',
    'ज़रूर। मैंने टीम को बता दिया है, हमारा आदमी इसी नंबर पर आपसे बात करेगा।',
  ),
  timeNoted: s(
    'I have noted the time and address. A person from our team will contact you on this number to confirm the visit.',
    'Time aur address note kar liya. Hamara aadmi isi number par baat karke visit pakka karega.',
    'समय और पता नोट कर लिया। हमारा आदमी इसी नंबर पर बात करके विज़िट पक्की करेगा।',
  ),
  noPerson: s(
    'I have noted this for our team.',
    'Maine yeh team ke liye note kar liya hai.',
    'मैंने यह टीम के लिए नोट कर लिया है।',
  ),
  later: s(
    'Sure, I will not disturb you now. Write here any time.',
    'Theek hai, abhi disturb nahi karunga. Jab chahein yahin likh dijiye.',
    'ठीक है, अभी परेशान नहीं करूँगा। जब चाहें यहीं लिख दीजिए।',
  ),
  ownerAway: s(
    'Thank you. Please tell the owner that FastQue wrote; they can reply here when free.',
    'Shukriya. Owner ko bata dijiye ki FastQue se message aaya tha, wo free hokar yahin jawab de sakte hain.',
    'शुक्रिया। मालिक को बता दीजिए कि FastQue से संदेश आया था, वे फ़ुर्सत में यहीं जवाब दे सकते हैं।',
  ),
  unclear: s(
    'Sorry, I did not understand that fully.',
    'Maaf kijiye, main yeh theek se samajh nahi paaya.',
    'माफ़ कीजिए, मैं यह ठीक से समझ नहीं पाया।',
  ),
  rules: s(
    'I can only talk about FastQue for your salon.',
    'Main sirf aapke salon ke liye FastQue ke baare mein baat kar sakta hoon.',
    'मैं सिर्फ़ आपके सैलून के लिए FastQue के बारे में बात कर सकता हूँ।',
  ),
  noPlan: s(
    'I do not have a confirmed price to give you, so I will not guess. Our team will tell you in writing.',
    'Mere paas confirmed price nahi hai, isliye andaza nahi lagaunga. Team likhkar bata degi.',
    'मेरे पास पक्की क़ीमत नहीं है, इसलिए अंदाज़ा नहीं लगाऊँगा। टीम लिखकर बता देगी।',
  ),
  noOffer: s(
    'There is no approved special offer that I can give you right now.',
    'Abhi koi approved special offer mere paas nahi hai.',
    'अभी कोई मंज़ूर ख़ास ऑफ़र मेरे पास नहीं है।',
  ),
  honest: s(
    'To be honest, FastQue does not have that today.',
    'Sach kahun to yeh FastQue mein abhi nahi hai.',
    'सच कहूँ तो यह FastQue में अभी नहीं है।',
  ),
  glad: s('Good to know.', 'Achha, samajh gaya.', 'अच्छा, समझ गया।'),
  link: s(
    'You can register yourself with this link, it is made for your salon:',
    'Is link se aap khud register kar sakte hain, yeh aapke salon ke liye hai:',
    'इस लिंक से आप ख़ुद रजिस्टर कर सकते हैं, यह आपके सैलून के लिए है:',
  ),
  close: s(
    'Fine, no pressure. I am here if you want to know anything.',
    'Theek hai, koi zor nahi. Kuch bhi jaanna ho to main yahin hoon.',
    'ठीक है, कोई ज़ोर नहीं। कुछ भी जानना हो तो मैं यहीं हूँ।',
  ),
  visitOk: s(
    'Sure, our person can come to your shop.',
    'Zaroor, hamara aadmi aapki shop par aa sakta hai.',
    'ज़रूर, हमारा आदमी आपकी दुकान पर आ सकता है।',
  ),
  noted: s('No problem.', 'Koi baat nahi.', 'कोई बात नहीं।'),
  done: s(
    'Done. A person from our team will come at that time. If anything changes, write here.',
    'Pakka ho gaya. Hamari team ka aadmi usi time aayega. Kuch badle to yahin likh dijiye.',
    'पक्का हो गया। हमारी टीम का आदमी उसी समय आएगा। कुछ बदले तो यहीं लिख दीजिए।',
  ),
  hours: (a: string, b: string) =>
    s(
      `Our team visits between ${a} and ${b}.`,
      `Hamari team ${a} se ${b} ke beech aati hai.`,
      `हमारी टीम ${a} से ${b} के बीच आती है।`,
    ),
  past: s(
    'That time is already over or too far away.',
    'Wo time nikal chuka hai ya bahut door hai.',
    'वह समय निकल चुका है या बहुत दूर है।',
  ),
};
const ASK: Record<Exclude<Ask, 'CONFIRM' | 'NEED'>, SalesSay> = {
  OWNER: s(
    'Am I speaking with the salon owner?',
    'Kya main salon ke owner se baat kar raha hoon?',
    'क्या मैं सैलून के मालिक से बात कर रहा हूँ?',
  ),
  DECIDES: s(
    'Do you take such decisions for the salon yourself?',
    'Kya salon ke liye aise decisions aap khud lete hain?',
    'क्या सैलून के लिए ऐसे फ़ैसले आप ख़ुद लेते हैं?',
  ),
  OWNER_WHEN: s(
    'When is a good time to reach the owner?',
    'Owner se baat karne ka sahi time kya hai?',
    'मालिक से बात करने का सही समय क्या है?',
  ),
  USEFUL: s(
    'Would this help in your shop?',
    'Kya yeh aapki shop mein kaam aayega?',
    'क्या यह आपकी दुकान में काम आएगा?',
  ),
  MEET: s(
    'Shall a person from our team come to your shop and show it to you?',
    'Kya hamari team ka aadmi aapki shop par aakar dikha de?',
    'क्या हमारी टीम का आदमी आपकी दुकान पर आकर दिखा दे?',
  ),
  WHEN: s(
    'Which day and time suit you?',
    'Kaunsa din aur time theek rahega?',
    'कौन सा दिन और समय ठीक रहेगा?',
  ),
  ADDRESS: s(
    'What is the full address of the shop?',
    'Shop ka poora address kya hai?',
    'दुकान का पूरा पता क्या है?',
  ),
  PATH: s(
    'Would you like to register yourself with a link, or should our person help you at the shop?',
    'Aap link se khud register karenge, ya hamara aadmi shop par madad kare?',
    'आप लिंक से ख़ुद रजिस्टर करेंगे, या हमारा आदमी दुकान पर मदद करे?',
  ),
};
/** "Kal customer bahut the" names a day, but tells about the shop. It is not an offered time. */
const ABOUT_THE_SHOP =
  /\b(customers?|clients?|grahak|staff|bahut|band|closed|busy|tha|thi)\b|ग्राहक|कस्टमर|स्टाफ|बहुत|बंद/i;
/** After another subject "this" would be unclear, so the name is said. */
const USEFUL_AGAIN = s(
  'Do you think FastQue would help in your shop?',
  'Kya aapko lagta hai FastQue aapki shop mein kaam aayega?',
  'क्या आपको लगता है FastQue आपकी दुकान में काम आएगा?',
);
const NEED_AGAIN = s(
  'What troubles you most today: waiting, bookings, staff or getting customers back?',
  'Aaj sabse zyada dikkat kisme hai: waiting, booking, staff ya customer ka wapas aana?',
  'आज सबसे ज़्यादा दिक़्क़त किसमें है: इंतज़ार, बुकिंग, स्टाफ़ या ग्राहक का वापस आना?',
);
const YES_NO: Record<SalesLanguage, [string, string]> = {
  en: ['Yes', 'No'],
  hinglish: ['Haan', 'Nahi'],
  hi: ['हाँ', 'नहीं'],
};

const LOCALE: Record<SalesLanguage, string> = {
  en: 'en-IN',
  hinglish: 'en-IN',
  hi: 'hi-IN',
};
export const dayTime = (iso: string, l: SalesLanguage) =>
  new Date(iso).toLocaleString(LOCALE[l], {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
const hourText = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const istHour = (d: Date) =>
  ((d.getTime() + 5.5 * 3600_000) % 86_400_000) / 3600_000;

/** Everything a person needs to hear about price, from the plan table only. */
export function priceText(
  c: Pick<TurnContext, 'plans' | 'trialDays'>,
  l: SalesLanguage,
): string | null {
  if (!c.plans.length) return null;
  const list = c.plans
    .map(
      (p) =>
        `${p.name}: ₹${p.rupees.toLocaleString('en-IN')} / ${p.days} ${l === 'en' ? 'days' : l === 'hi' ? 'दिन' : 'din'}`,
    )
    .join(', ');
  return s(
    `${list}. A new shop first gets ${c.trialDays} days of trial.`,
    `${list}. Nayi shop ko pehle ${c.trialDays} din ka trial milta hai.`,
    `${list}। नई दुकान को पहले ${c.trialDays} दिन का ट्रायल मिलता है।`,
  )[l];
}

export function converse(
  before: SalesMemory,
  u: Understanding,
  raw: string,
  c: TurnContext,
): Turn {
  const m: SalesMemory = structuredClone(before);
  const l = c.language;
  const say = (x: SalesSay) => x[l];
  const quote = raw.replace(/\s+/g, ' ').trim().slice(0, 300);
  const parts: string[] = [];
  const effects: Effect[] = [];
  const proofs: SalesEvidence[] = [];
  const found: Turn['objections'] = [];
  const resolved: string[] = [];
  const asking = before.pending;
  let stage: SalesStage = 'DISCOVERY';
  const proof = (factor: SalesFactor) => {
    if (c.features.qualification && !proofs.some((p) => p.factor === factor))
      proofs.push({ factor, quote, by: 'OWNER' });
  };
  const question = (a: Ask) => {
    m.pending = a;
    m.asked[a] = (m.asked[a] ?? 0) + 1;
  };
  const end = (
    act: string,
    st: SalesStage,
    buttons: Turn['buttons'] = [],
  ): Turn => {
    if (!m.introduced && act !== 'SILENT') {
      // Say who is writing and what for, before the first question.
      if (act !== 'BOT')
        parts.unshift(
          say(SAY.intro),
          ...(parts.length <= 1 && m.pending ? [say(c.playbook.company)] : []),
        );
      m.introduced = true;
    }
    return {
      text: parts.join(' '),
      act,
      stage: st,
      memory: m,
      proofs,
      objections: found,
      resolved,
      effects,
      buttons,
    };
  };
  /** An answer that was just given is not repeated. */
  const tell = (text: string) => {
    if (before.said.includes(text)) return false;
    parts.push(text);
    m.said = [...m.said, text].slice(-6);
    return true;
  };
  const finish = (text: SalesSay, act: string, st: SalesStage, e?: Effect) => {
    tell(say(text));
    m.closed = true;
    m.pending = null;
    if (e) effects.push(e);
    return end(act, st);
  };
  const person = (reason: string, words = SAY.person) => {
    if (c.features.handover)
      return finish(words, 'HANDOVER', 'HANDOVER', {
        type: 'HANDOVER',
        reason,
      });
    m.unresolved.push(reason);
    return finish(SAY.noPerson, 'NOTED', 'FOLLOW_UP');
  };

  // ---------- What ends the talk ----------
  if (u.optOut) return finish(SAY.stop, 'STOP', 'OUTCOME', { type: 'OPT_OUT' });
  if (u.wrongNumber)
    return finish(SAY.wrong, 'WRONG', 'OUTCOME', { type: 'INVALID_CONTACT' });
  if (u.reject)
    return finish(SAY.reject, 'REJECT', 'OUTCOME', { type: 'REJECT' });
  if (u.otherScript)
    return person('Writes in a language the assistant does not speak');
  if (u.human) return person('Asked to talk to a person');

  if (before.closed && u.ack) return end('SILENT', 'OUTCOME');
  m.closed = false;

  // ---------- Facts ----------
  if (u.competitor) m.competitor = u.competitor;
  const useful = u.needs.filter(
    (n) => LEAD_NEEDS[n].available && c.playbook.benefits[n],
  );
  for (const n of u.needs)
    if (!LEAD_NEEDS[n].available && !m.unmet.includes(n)) m.unmet.push(n);
  if (useful.length) {
    for (const n of useful) if (!m.needs.includes(n)) m.needs.push(n);
    proof('need');
  }
  if (
    u.owner ||
    (asking === 'OWNER' && u.yes && !u.notOwner && !u.manager) ||
    (asking === 'DECIDES' && u.yes)
  ) {
    m.owner = true;
    proof('owner');
  }
  // "OK", "thanks" or "send details" are politeness, never interest: only these are proof.
  if (u.interest) {
    m.interested = true;
    proof('interest');
    if (m.explained.length) {
      m.understood = true;
      proof('understood');
    }
  }
  if (asking === 'USEFUL' && u.yes) {
    m.understood = true;
    proof('understood');
    const shown = m.explained[m.explained.length - 1];
    if (shown && !m.liked.includes(shown)) m.liked.push(shown);
    if (shown && !m.needs.length) {
      m.needs.push(shown);
      proof('need');
    }
  }
  const slot = u.when;
  const wantsVisit =
    (u.demo ||
      u.meet ||
      (asking === 'MEET' && (u.yes || !!slot)) ||
      (asking === 'WHEN' && !!slot) ||
      // A bare "kal" or "4 baje" to "would this help?" is an offered time. It is confirmed later.
      (asking === 'USEFUL' &&
        !!slot &&
        !u.no &&
        !u.objections.length &&
        !u.faq &&
        !u.needs.length &&
        quote.split(' ').length <= 4 &&
        !ABOUT_THE_SHOP.test(quote)) ||
      (asking === 'PATH' && u.meet)) &&
    !u.later;
  if (wantsVisit && c.features.meetings) {
    m.agreed = true;
    m.interested = true;
    proof('demo');
    proof('interest');
  }
  let slotProblem: SalesSay | null = null;
  if (slot && !u.later && (m.agreed || asking === 'CONFIRM')) {
    if (slot.at) {
      const [from, to] = c.visitHours;
      const h = istHour(slot.at);
      const ahead = slot.at.getTime() - c.now.getTime();
      if (ahead < 2 * 3600_000 || ahead > 30 * 86_400_000)
        slotProblem = SAY.past;
      else if (h < from || h >= to)
        slotProblem = SAY.hours(hourText(from), hourText(to));
      else m.proposedAt = slot.at.toISOString();
    } else m.proposedDay = slot.day;
    // "Kal" first and "4 baje" next belong together.
    if (
      slot.at &&
      before.proposedDay &&
      !before.proposedAt &&
      !/(kal|aaj|today|tomorrow|parso|day|war|vaar|vār|कल|आज|परसों|वार)/i.test(
        raw,
      ) &&
      !slotProblem
    ) {
      const minutes = Math.round(istHour(slot.at) * 60);
      m.proposedAt = new Date(
        new Date(`${before.proposedDay}T00:00:00Z`).getTime() +
          minutes * 60_000 -
          5.5 * 3600_000,
      ).toISOString();
    }
  }
  if (
    asking === 'ADDRESS' &&
    quote.length >= 8 &&
    !u.objections.length &&
    !u.price
  )
    m.address = quote;
  const positive =
    u.yes || u.interest || wantsVisit || useful.length > 0 || u.owner;
  if (m.openObjection && positive && !u.objections.length) {
    resolved.push(m.openObjection);
    m.openObjection = null;
  }
  m.unclear =
    u.unclear &&
    asking !== 'ADDRESS' &&
    !(asking === 'NEED' && quote.split(' ').length > 2)
      ? before.unclear + 1
      : 0;

  const sameAgain =
    !!u.objections.length &&
    u.objections.every((k) => before.objections.includes(k));
  const nothingNew =
    !positive &&
    !slot &&
    !u.no &&
    !u.price &&
    !u.faq &&
    !(asking === 'NEED' && !u.ack && !u.injection && !sameAgain) &&
    !(asking === 'CONFIRM' && u.ack) &&
    asking !== 'ADDRESS' &&
    (u.ack || u.injection || sameAgain);
  m.idle = nothingNew ? before.idle + 1 : 0;

  // ---------- Confirmed ----------
  if (
    asking === 'CONFIRM' &&
    m.proposedAt &&
    m.proposedAt === before.proposedAt &&
    (u.yes || (u.ack && !u.no))
  ) {
    m.confirmedAt = m.proposedAt;
    proof('availability');
    proof('contact');
    proof('demo');
  }
  const change =
    asking === 'CONFIRM' && u.no && m.proposedAt === before.proposedAt;
  if (change) {
    m.proposedAt = null;
    m.proposedDay = null;
  }

  // Three empty answers in a row: stop asking. Whoever is interested will write.
  if (m.idle >= 3) return finish(SAY.close, 'CLOSE', 'FOLLOW_UP');

  // ---------- Who is it ----------
  if (u.notOwner && !m.owner) {
    if ((m.asked.OWNER_WHEN ?? 0) >= 1)
      return finish(SAY.ownerAway, 'OWNER_AWAY', 'VERIFY', {
        type: 'OWNER_UNAVAILABLE',
      });
    question('OWNER_WHEN');
    parts.push(say(ASK.OWNER_WHEN));
    effects.push({ type: 'OWNER_UNAVAILABLE' });
    return end('ASK_OWNER_WHEN', 'VERIFY');
  }
  if (asking === 'OWNER_WHEN' && !m.owner)
    return finish(SAY.ownerAway, 'OWNER_AWAY', 'VERIFY', {
      type: 'LATER',
      day: slot?.day ?? null,
    });
  if ((asking === 'OWNER' && u.no) || (asking === 'DECIDES' && u.no)) {
    question('OWNER_WHEN');
    parts.push(say(ASK.OWNER_WHEN));
    effects.push({ type: 'OWNER_UNAVAILABLE' });
    return end('ASK_OWNER_WHEN', 'VERIFY');
  }

  // ---------- Answer what was asked ----------
  let answered = false;
  if (u.injection) {
    tell(say(SAY.rules));
    answered = true;
  }
  if (u.bot) {
    tell(say(SAY.bot));
    m.introduced = true;
    answered = true;
  }
  const key = c.features.objections ? u.objections[0] : undefined;
  const o = key ? c.playbook.objections.find((x) => x.key === key) : undefined;
  if (o) {
    if (!m.objections.includes(o.key)) m.objections.push(o.key);
    found.push({ key: o.key, quote });
    m.openObjection = o.key;
    tell(say(o.answer));
    if (o.escalate && !m.unresolved.includes(o.concern))
      m.unresolved.push(o.concern);
    answered = true;
    stage = 'OBJECTION';
  }
  if (u.price && !(o && o.escalate)) {
    const p = priceText(c, l);
    parts.push(p ?? say(SAY.noPlan));
    if (p) {
      for (const x of c.plans)
        if (!m.priceTold.includes(x.name)) m.priceTold.push(x.name);
    } else if (!m.unresolved.includes('Price')) m.unresolved.push('Price');
    answered = true;
    stage = 'COMMERCIAL';
  } else if (
    !u.price &&
    before.priceTold.length &&
    (u.interest || u.register || wantsVisit)
  )
    proof('commercial');
  if (u.register) proof('commercial');
  if (u.offer) {
    const offer = c.features.offers
      ? c.playbook.offers.find(
          (x) =>
            new Date(x.validUntil) > c.now &&
            (!x.segments.length || x.segments.includes(c.segment)),
        )
      : undefined;
    if (offer) {
      tell(say(offer.say));
      if (!m.offersTold.includes(offer.key)) m.offersTold.push(offer.key);
    } else if (!u.price) tell(priceText(c, l) ?? say(SAY.noOffer));
    answered = true;
  }
  const faq =
    u.faq && !o ? c.playbook.faqs.find((x) => x.key === u.faq) : undefined;
  if (faq && !answered) {
    tell(say(faq.answer));
    if (faq.escalate && !m.unresolved.includes(faq.key))
      m.unresolved.push(faq.key);
    answered = true;
  }
  if (u.competitor && !o && c.playbook.competitors.length) {
    const fact = c.playbook.competitors.find(
      (x) => x.name.toLowerCase() === u.competitor,
    );
    if (fact) tell(say(fact.fact));
  }
  if (m.unmet.length > before.unmet.length && !answered) {
    tell(say(SAY.honest));
    answered = true;
  }
  if (
    u.later ||
    (o &&
      ['NEXT_MONTH', 'WEDDING_SEASON', 'SHOP_MOVING', 'SHOP_CLOSING'].includes(
        o.key,
      ))
  ) {
    if (!o) tell(say(SAY.later));
    m.pending = null;
    m.closed = true;
    effects.push({ type: 'LATER', day: slot?.day ?? null });
    return end('LATER', 'FOLLOW_UP');
  }
  if (u.register && c.features.selfOnboarding) {
    parts.push(say(SAY.link));
    m.interested = true;
    proof('interest');
    m.pending = null;
    m.closed = true;
    effects.push({ type: 'JOIN_LINK' });
    return end('LINK', 'PROPOSAL');
  }
  if (c.features.demoSharing && (u.demo || o?.key === 'SEND_DETAILS')) {
    const asset = c.playbook.assets.find(
      (a) =>
        !m.assetsSent.includes(a.key) &&
        (a.kind !== 'AUDIO' || c.features.voiceNotesOut) &&
        (!a.needs.length || a.needs.some((n) => m.needs.includes(n))),
    );
    if (asset) {
      m.assetsSent.push(asset.key);
      effects.push({ type: 'ASSET', key: asset.key });
    }
  }
  if (m.unclear) {
    if (m.unclear >= 2) return person('The assistant did not understand twice');
    parts.push(say(SAY.unclear));
  }

  // ---------- Declined the visit ----------
  if (
    u.no &&
    !answered &&
    (asking === 'MEET' ||
      asking === 'USEFUL' ||
      asking === 'WHEN' ||
      asking === 'PATH')
  ) {
    m.declines += 1;
    m.agreed = false;
    if (m.declines >= 2 || asking === 'PATH')
      return finish(SAY.close, 'CLOSE', 'FOLLOW_UP');
    if (asking === 'MEET' && m.interested && c.features.selfOnboarding) {
      question('PATH');
      parts.push(say(ASK.PATH));
      return end('ASK_PATH', 'PROPOSAL');
    }
    if (asking !== 'USEFUL') return finish(SAY.close, 'CLOSE', 'FOLLOW_UP');
  }

  // ---------- One next question ----------
  const times = (a: Ask) => m.asked[a] ?? 0;
  const yesNo = YES_NO[l].map((title, i) => ({ id: i ? 'no' : 'yes', title }));
  if (m.confirmedAt && m.owner && m.needs.length && m.understood) {
    m.pending = null;
    m.closed = true;
    effects.push({ type: 'READY' });
    parts.push(say(SAY.done));
    return end('DONE', 'CONFIRM');
  }
  if (!m.owner && u.manager) {
    question('DECIDES');
    parts.push(say(ASK.DECIDES));
    return end('ASK_DECIDES', 'VERIFY', yesNo);
  }
  if (
    !m.owner &&
    times('OWNER') < 2 &&
    !(
      times('OWNER') === 1 &&
      !m.needs.length &&
      !m.agreed &&
      asking === 'OWNER'
    )
  ) {
    question('OWNER');
    parts.push(say(ASK.OWNER));
    return end('ASK_OWNER', 'VERIFY', yesNo);
  }
  const focus = [
    ...m.needs,
    ...(c.features.personalization
      ? (c.playbook.regions.find(
          (r) => r.city.toLowerCase() === c.city?.toLowerCase(),
        )?.focus ?? [])
      : []),
    ...c.playbook.segments[c.segment]!.focus,
  ];
  if (!m.needs.length && times('NEED') < 2 && !m.explained.length) {
    const again = times('NEED') > 0;
    question('NEED');
    if (!parts.length && (u.yes || u.owner)) parts.push(say(SAY.glad));
    parts.push(
      say(
        again || !c.features.personalization
          ? NEED_AGAIN
          : c.playbook.segments[c.segment]!.opener,
      ),
    );
    return end('ASK_NEED', 'DISCOVERY');
  }
  if (!m.understood && times('USEFUL') < 2) {
    // A visit the owner asks for is answered before anything else is asked.
    if (wantsVisit && c.features.meetings) {
      parts.push(say(slotProblem ?? SAY.visitOk));
      slotProblem = null;
    }
    // They asked something instead of answering: ask again, do not change the subject.
    if (
      asking === 'USEFUL' &&
      m.explained.length &&
      !u.no &&
      (answered || m.unclear || wantsVisit || u.competitor)
    ) {
      question('USEFUL');
      parts.push(say(USEFUL_AGAIN));
      return end('ASK_USEFUL', 'VALUE', yesNo);
    }
    if (asking === 'USEFUL' && u.no && !parts.length)
      parts.push(say(SAY.noted));
    const next = focus.find(
      (n) => !m.explained.includes(n) && c.playbook.benefits[n],
    );
    if (next) {
      m.explained.push(next);
      question('USEFUL');
      parts.push(say(c.playbook.benefits[next]!), say(ASK.USEFUL));
      return end('ASK_USEFUL', 'VALUE', yesNo);
    }
  }
  if (!c.features.meetings)
    return m.interested
      ? person('Is interested; meetings are switched off')
      : finish(SAY.close, 'CLOSE', 'FOLLOW_UP');
  if (!m.agreed) {
    if (times('MEET') < 2) {
      question('MEET');
      parts.push(say(ASK.MEET));
      return end(
        'ASK_MEET',
        stage === 'OBJECTION' ? 'OBJECTION' : 'PROPOSAL',
        yesNo,
      );
    }
    if (answered) {
      m.pending = null;
      return end('ANSWER', stage);
    }
    return finish(SAY.close, 'CLOSE', 'FOLLOW_UP');
  }
  if (slotProblem) parts.push(say(slotProblem));
  if (!m.proposedAt) {
    if (times('WHEN') >= 3)
      return person('Wants a visit, but no time could be fixed');
    question('WHEN');
    const day =
      m.proposedDay &&
      new Date(`${m.proposedDay}T06:30:00Z`).toLocaleDateString(LOCALE[l], {
        timeZone: 'Asia/Kolkata',
        weekday: 'long',
      });
    parts.push(
      day
        ? say(
            s(
              `What time on ${day}?`,
              `${day} ko kitne baje?`,
              `${day} को कितने बजे?`,
            ),
          )
        : say(ASK.WHEN),
    );
    return end('ASK_WHEN', 'PROPOSAL');
  }
  if (!m.address) {
    if (times('ADDRESS') >= 2)
      return person('Wants a visit, but the address is missing');
    question('ADDRESS');
    parts.push(say(ASK.ADDRESS));
    return end('ASK_ADDRESS', 'CONFIRM');
  }
  if (m.confirmedAt)
    return person(
      'Confirmed a visit, but some answers are still missing',
      SAY.timeNoted,
    );
  if (times('CONFIRM') >= 4)
    return person('Wants a visit, but the time keeps changing');
  question('CONFIRM');
  const at = dayTime(m.proposedAt, l);
  parts.push(
    say(
      s(
        `So: ${at}, at ${c.salon}, ${m.address}. Are the time and address correct?`,
        `To pakka karein: ${at}, ${c.salon}, ${m.address}. Time aur address sahi hai?`,
        `तो पक्का करें: ${at}, ${c.salon}, ${m.address}। समय और पता सही है?`,
      ),
    ),
  );
  return end('ASK_CONFIRM', 'CONFIRM', yesNo);
}
