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
    /\b(?:discount|offer|coupon|% off|free of cost|complimentary)\b|छूट|ऑफर|मुफ़्त|मुफ्त/iu,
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
  return { ok: true, reason: null };
}
