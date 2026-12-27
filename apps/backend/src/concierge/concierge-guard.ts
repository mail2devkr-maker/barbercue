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
    // "we offer a facial" is not an offer; "a big offer" is
    /\b(?:discount|(?<!\b(?:we|not|do|you|to|can|also|salon|don't|cannot) )offers?|coupon|% off|free of cost|complimentary)\b|छूट|ऑफर|मुफ़्त|मुफ्त/iu,
    /list_offers|list_packages/,
    'offer',
  ],
  [
    /\b(?:most popular|trending|most booked|best[- ]?seller|everyone'?s favou?rite)\b|सबसे लोकप्रिय|ट्रेंडिंग/iu,
    /style_ideas|list_services/,
    'popularity',
  ],
  [
    /\b(?:slots? (?:is|are) (?:open|free|available)|is free at|available at)\b|खाली है/iu,
    /check_availability|queue_status/,
    'availability',
  ],
  [/\b(?:points|credits|membership)\b|पॉइंट/iu, /my_profile/, 'loyalty'],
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
  [
    /\b(?:parking|wi-?fi|air[- ]?condition\w*|ac|home (?:visits?|services?)|at your home|ghar (?:par|pe|aakar)|credit cards?|hygienic|sanitis\w+|sanitiz\w+)\b|पार्किंग|घर पर|वाई-?फ़?ाई/iu,
    /(?!)/,
    'facility',
  ],
];
/** The reply says it does not know; the customer then gets a button for a person. */
export const UNSURE =
  /\b(?:(?:do not|don't|cannot|can't) (?:know|have|confirm|say)|not sure|no information|nahi(?:n)? pata|pata nahi|jaankari nahi)\b|नहीं पता|पता नहीं|जानकारी नहीं/iu;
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
  const base = checkDraft(draft, allowed);
  if (!base.ok) return base;
  if (DONE.some((re) => re.test(draft)))
    return { ok: false, reason: 'claims_action' };
  if (INTERNAL.test(draft)) return { ok: false, reason: 'internal_detail' };
  const used = toolsUsed.join(' ');
  for (const [claim, source, name] of CLAIMS)
    if (claim.test(draft) && !source.test(used))
      return { ok: false, reason: `unverified_${name}` };
  if (!UNSURE.test(draft))
    for (const [claim, record, name] of FACTS)
      if (claim.test(draft) && !record.test(toolResults))
        return { ok: false, reason: `unverified_${name}` };
  for (const sentence of draft.split(/[.!?।\n]+/)) {
    if (NEGATED.test(sentence)) continue;
    if (unknownTreatment(sentence, toolResults))
      return { ok: false, reason: 'unverified_treatment' };
    if (INCLUDES.test(sentence) && !toolResults.includes('"about":"'))
      return { ok: false, reason: 'unverified_contents' };
  }
  return { ok: true, reason: null };
}
