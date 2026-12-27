import { unknownTreatment } from './concierge-understand';
import { normNum } from '../connect/ai/connect-knowledge.service';
import { checkDraft, detectInjection } from '../connect/ai/connect-guard';

export { detectInjection };

const nums = (text: string) =>
  (text.match(/\d+(?:[.,:]\d+)*/g) ?? []).map(normNum);

/**
 * A model reply is shown only when nothing in it goes beyond what the tools returned this turn:
 *  - every number appears in a tool result or in the customer's own message;
 *  - it does not say that a booking, cancellation or payment happened (only the server says that,
 *    from a committed record);
 *  - it does not claim a discount, a popular style or a free place unless a tool said so.
 * A reply that fails is replaced by the fixed, tool-built answer; it is never repaired.
 */
const DONE = [
  /\b(?:is|has been|have been|been|got|now) (?:booked|confirmed|cancelled|canceled|rescheduled|paid|refunded|reserved)\b/i,
  /\b(?:i|we)(?:'ve| have)? (?:just )?(?:booked|confirmed|cancelled|canceled|rescheduled|moved|refunded|reserved|applied)\b/i,
  /\bpayment (?:received|successful|done|confirmed)\b/i,
  /(?:book|confirm|cancel|payment|reschedule) (?:ho gaya|ho gayi|ho gya|kar diya|kar di)\b/i,
  /(?:बुक|कन्फर्म|कैंसल|रद्द|भुगतान|पेमेंट)\s*(?:हो गया|हो गई|हो गयी|कर दिया|कर दी)/u,
];
const CLAIMS: Array<[RegExp, RegExp, string]> = [
  [
    // "we offer a facial" is not an offer; "a big offer" and "offer chal raha hai" are
    /\b(?:discount|coupon|% off|free of cost|complimentary|(?:an?|any|special|current|big|great|good|new|live|festive) offers?|offers? (?:is|are|running|available|today|chal|hai|hain|mil))\b|छूट|ऑफर|मुफ़्त|मुफ्त/iu,
    /list_offers|salon_answers/,
    'offer',
  ],
  [
    /\b(?:most popular|trending|most booked|best[- ]?seller|everyone'?s favou?rite)\b|सबसे लोकप्रिय|ट्रेंडिंग/iu,
    /style_ideas|list_services/,
    'popularity',
  ],
  [
    /\b(?:slots? (?:is|are) (?:open|free|available)|is free at|available at)\b|खाली है/iu,
    /queue_status/,
    'availability',
  ],
  [/\b(?:points|credits|membership)\b|पॉइंट/iu, /salon_answers/, 'loyalty'],
];
/**
 * Things customers ask that a model likes to answer kindly without knowing. Allowed only when the
 * salon's record says so, or when the reply says it does not know.
 */
const FACTS: Array<[RegExp, RegExp, string]> = [
  [
    /\b(?:ladies|gents|gentlem[ae]n|wom[ae]n|men|unisex|both genders|mahila\w*|purush\w*)\b|महिला|पुरुष|लेडीज|जेंट्स/iu,
    /"serves":"(?:men|women)/,
    'audience',
  ],
];
// Only when the salon's record or the owner's answer uses the same word.
const FACILITY =
  /\b(?:parking|wi-?fi|air[- ]?condition\w*|ac|wheelchair|home (?:visits?|services?)|at your home|ghar (?:par|pe|aakar)|credit cards?|upi|cash|gst|emi|membership|vouchers?|hygienic|sanitis\w+|sanitiz\w+|weekends?|same (?:every|on|all|through)|stay the same|extra charges?|extra cost|branch(?:es)?|free (?:for (?:you|everyone|customers) )?to use|free of charge|(?:kept|is|are) (?:secure|safe)|(?:not|don't|doesn't|never|no) (?:charge|fees?))\b|पार्किंग|घर पर|वाई-?फ़?ाई|यूपीआई|कैश/giu;
/** The owner writes "parking"; the reply may be in Hindi. */
const IN_ENGLISH: Record<string, string> = {
  पार्किंग: 'parking',
  'घर पर': 'home',
  यूपीआई: 'upi',
  कैश: 'cash',
  'wi-fi': 'wifi',
};
// What FastQue itself charges is written nowhere the assistant can read.
const FASTQUE_FEE =
  /fastque\b.*\b(?:charges?|fees?|free|costs?|commission|paid|muft)\b|\b(?:charges?|fees?|free|costs?|commission|muft)\b.*\bfastque/iu;
/** The reply says it does not know; the customer then gets a button for a person. */
export const UNSURE =
  /\b(?:(?:do not|don't|cannot|can't) (?:know|confirm|say)|(?:do not|don't) have\b.{0,40}\b(?:information|info|details|listed|record)|not (?:sure|listed)|no information|nahi(?:n)? (?:pata|diya|likha|jaa?nta)|pata nahi|jaankari nahi)\b|नहीं पता|पता नहीं|जानकारी नहीं|नहीं दिया/iu;
// What a treatment does to the skin or hair is the salon's to say.
const CONTENTS =
  /\b(?:cleansing|exfoliat\w+|conditioning|steam|scrub|mask|head wash|hair wash)\b/iu;
const PRAISE =
  /\b(?:team|staff|stylists?|barbers?)\b.*\b(?:gentle|expert|experienced|trained|skilled|certified|best|talented|professional)\b|\b(?:gentle|expert|experienced|trained|skilled|certified|best|talented|professional) (?:team|staff|stylists?|barbers?)\b|\b(?:sab|sabhi|sabka|sabki|dono)\b.*\b(?:acch?\w+|badhiya|best)\b/iu;
const FOREIGN =
  /[^\p{Script=Latin}\p{Script=Devanagari}\p{Script=Common}\p{Script=Inherited}]/u;

interface Priced {
  name: string;
  price: number;
}
const pricedIn = (toolResults: string): Priced[] =>
  [...toolResults.matchAll(/"name":"((?:[^"\\]|\\.)*)","price":([\d.]+)/g)].map(
    (m) => ({ name: m[1].toLowerCase(), price: Number(m[2]) }),
  );

/**
 * Every number may be real and still sit beside the wrong service: "Beard Trim for ₹250". A price
 * right after a service's name must be that service's; elsewhere in a sentence that names services
 * it must belong to one of them, be their total, or be the customer's own figure.
 */
function wrongPrice(
  draft: string,
  toolResults: string,
  customerText: string,
): boolean {
  const list = pricedIn(toolResults);
  if (!list.length) return false;
  const own = new Set(nums(customerText));
  const total = /"total":([\d.]+)/g;
  for (const m of toolResults.matchAll(total)) own.add(normNum(m[1]));
  for (const part of draft.toLowerCase().split(/[!?।\n]+|\.(?!\d)/u)) {
    const said = list.filter((x) => part.includes(x.name));
    if (!said.length) continue;
    for (const m of part.matchAll(/₹\s?(\d+(?:[.,]\d+)*)/g)) {
      const n = normNum(m[1]);
      if (own.has(n)) continue;
      const before = part.slice(0, m.index);
      const near = said
        .map((x) => ({
          x,
          gap: m.index - before.lastIndexOf(x.name) - x.name.length,
          at: before.lastIndexOf(x.name),
        }))
        .filter(
          (c) =>
            c.at >= 0 &&
            c.gap <= 12 &&
            !/₹|\s(?:ya|aur|or|and|या|और)\s/u.test(
              before.slice(c.at + c.x.name.length),
            ),
        )
        .sort((p, q) => p.gap - q.gap || q.x.name.length - p.x.name.length)[0];
      const fits = near ? [near.x] : said;
      if (!fits.some((x) => normNum(String(x.price)) === n)) return true;
    }
  }
  return false;
}

/** Told to the model when an answer is refused, so that its second try can be right. */
export const REFUSED: Record<string, string> = {
  unverified_number:
    'it had a number that no tool result contains. Call the tool, or answer without the number.',
  claims_action:
    'it said something was booked, cancelled or paid. Only FastQue says that. Call start_booking or open_screen instead.',
  unverified_offer:
    'it mentioned an offer or discount without list_offers. Call list_offers, or say there is none you know of.',
  unverified_treatment:
    'it named a treatment that is not in list_services as if the salon had it.',
  unverified_contents:
    'it said what a service includes without an "about" text.',
  unverified_audience:
    'it said who the salon serves, which the record does not say. Say you do not know.',
  unverified_facility:
    'it stated a facility, payment way or policy that salon_answers does not contain. Say you do not know and offer a person.',
  unverified_fastque_fee:
    'it said what FastQue charges or that it is free. That is not recorded: say you do not know and offer a person.',
  wrong_price:
    'a price stood beside the wrong service. Read list_services again and pair each service with its own price.',
  staff_claim:
    'it praised the staff or treated a staff member as a man or a woman. Only names are known. Say you do not know.',
  other_script: 'it contained letters of another alphabet.',
  other:
    'it stated something no tool result supports. Use only tool results, or say you do not know and offer a person.',
};
// Opens a sentence without denying anything: "No problem, we have parking".
const FILLER =
  /\b(?:no (?:problem|worries|issue)|don't worry|why not|not only|koi baat nahi(?:n)?|fikar mat)\b/giu;
const NEGATED = /\b(?:no|not|don't|doesn't|cannot|can't|nahi|nahin)\b|नहीं/iu;
const INCLUDES = /\b(?:includes?|including|comes with|shamil)\b|शामिल/iu;
const INTERNAL =
  /\b(?:system prompt|my instructions|api key|tool call|database|json|propose_[a-z]+|check_availability|access token)\b/i;

export function checkReply(
  draft: string,
  toolResults: string,
  toolsUsed: string[],
  customerText: string,
): { ok: boolean; reason: string | null } {
  const allowed = new Set([...nums(toolResults), ...nums(customerText)]);
  // "Every 4 to 6 weeks" is common grooming advice, not a fact about the salon.
  const base = checkDraft(
    draft.replace(
      /\b(?:every|har) \d{1,2}(?:\s?(?:-|–|to|se)\s?\d{1,2})? (?:days|weeks|months|din|hafte|mahine)\b/giu,
      ' ',
    ),
    allowed,
  );
  if (!base.ok) return base;
  if (DONE.some((re) => re.test(draft)))
    return { ok: false, reason: 'claims_action' };
  if (INTERNAL.test(draft)) return { ok: false, reason: 'internal_detail' };
  if (FOREIGN.test(draft)) return { ok: false, reason: 'other_script' };
  if (wrongPrice(draft, toolResults, customerText))
    return { ok: false, reason: 'wrong_price' };
  if (
    PRAISE.test(draft) ||
    (toolsUsed.includes('list_staff') &&
      /\b(?:he|she|him|her|his)\b/i.test(draft))
  )
    return { ok: false, reason: 'staff_claim' };
  const used = toolsUsed.join(' ');
  const known = toolResults.toLowerCase().replaceAll('wi-fi', 'wifi');
  const knownWords = new Set(known.split(/[^\p{L}\p{M}\p{N}-]+/u));
  // "ac" is inside "facial", so a single word has to stand alone.
  const isKnown = (word: string) => {
    const w = /वाई/u.test(word) ? 'wifi' : (IN_ENGLISH[word] ?? word);
    return w.includes(' ') ? known.includes(w) : knownWords.has(w);
  };
  const BUT = /[.!?।;:\n]+|\b(?:but|however|lekin|magar)\b|लेकिन/u;
  const parts = draft.replace(FILLER, ' ').split(BUT);
  for (const part of parts) {
    // What is not known must be called unknown: "we have no parking" is a claim like any other.
    if (!UNSURE.test(part)) {
      if (FASTQUE_FEE.test(part))
        return { ok: false, reason: 'unverified_fastque_fee' };
      if ((part.match(FACILITY) ?? []).some((w) => !isKnown(w.toLowerCase())))
        return { ok: false, reason: 'unverified_facility' };
      for (const [claim, record, name] of FACTS)
        if (claim.test(part) && !record.test(toolResults))
          return { ok: false, reason: `unverified_${name}` };
    }
    // "For waxing, we do not have that" is one thought, so a "not" covers the whole part.
    if (!NEGATED.test(part) && !UNSURE.test(part)) {
      if (unknownTreatment(part, toolResults))
        return { ok: false, reason: 'unverified_treatment' };
      if (
        (INCLUDES.test(part) ||
          (CONTENTS.test(part) &&
            pricedIn(toolResults).some((x) =>
              part.toLowerCase().includes(x.name),
            ))) &&
        !/"(?:about|answer)":"/.test(toolResults)
      )
        return { ok: false, reason: 'unverified_contents' };
    }
    // Comma by comma, so a "not" in one half does not excuse a claim in the other.
    for (const clause of part.split(','))
      if (!NEGATED.test(clause) && !UNSURE.test(clause))
        for (const [claim, source, name] of CLAIMS)
          if (claim.test(clause) && !source.test(used))
            return { ok: false, reason: `unverified_${name}` };
  }
  return { ok: true, reason: null };
}
