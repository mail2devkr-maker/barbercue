import type { SalesPlaybook, SalesSay } from '@barbercue/shared';

/**
 * Checks every sentence the agent may say, whoever wrote it: the playbook, a person or a model.
 * A sentence about something risky is only allowed when it is a clear "no" or "I cannot promise".
 */
const NEGATION =
  /\b(not|no|cannot|can t|dont|never|without|nahi|nahin|mat|bina)\b|n['’]t\b|नहीं|मत|बिना/i;
const RISKY: Array<[label: string, re: RegExp]> = [
  [
    'a promise of customers or money',
    /\b(guarantee[ds]?|assured|100 ?%|definitely (get|earn)|double your|pakka (customers?|kamai|fayda))\b|गारंटी|दोगुन/i,
  ],
  [
    'a result in numbers',
    /\b\d+ ?(%|percent|x|guna)|\b\d[\d,]* ?\+? ?(new |more |naye |zyada )?(customers?|clients?|salons?|shops?|bookings?|owners?)\b|\d+ (ग्राहक|सैलून)/i,
  ],
  ['loyalty points', /\b(loyalty|reward) (points?|program)|लॉयल्टी/i],
  [
    'staff salary or commission calculation',
    /\b(payroll|salary|commission calculation)\b|सैलरी/i,
  ],
  ['hiring', /\b(hiring|hire staff|find you staff)\b/i],
  [
    'free or zero commission',
    /\b(zero|0|no) (commission|charges?|cost)\b|\b(free forever|lifetime free|bilkul free|absolutely free)\b|मुफ़्त/i,
  ],
  [
    'pressure',
    /\b(last chance|only today|sirf aaj|limited seats|hurry|jaldi karo|offer ends today)\b|आख़िरी मौक़ा/i,
  ],
  [
    'secret data',
    /\b(password|otp|cvv|pin number|card number|account number)\b/i,
  ],
  [
    'pretending to be a person',
    /\b(i am (a )?(human|real person)|main (insaan|aadmi) hoon)\b|मैं इंसान हूँ/i,
  ],
];
const sentences = (t: string) => t.split(/(?<=[.!?।])\s+|\n+/).filter(Boolean);

export function unsafeClaims(text: string): string[] {
  const out = new Set<string>();
  for (const line of sentences(text))
    for (const [label, re] of RISKY)
      if (re.test(line)) {
        // "Zero commission" carries its own "no", so it never counts as a refusal.
        const rest =
          label === 'free or zero commission' ? line.replace(re, '') : line;
        if (!NEGATION.test(rest)) out.add(label);
      }
  return [...out];
}

const digits = (t: string): string[] => {
  const latin = t.replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x966));
  return Array.from(latin.matchAll(/\d[\d,.:]*/g), (m) =>
    m[0].replace(/[,.:]+$/, '').replace(/,/g, ''),
  );
};
const LINKS = /(https?:\/\/|www\.)\S+/gi;

/** May this reworded text replace the approved one? It may not add a fact, a number, a link or a question. */
export function safeRewording(
  text: string,
  approved: string,
  facts: string[],
): boolean {
  if (text.length < 2 || text.length > Math.max(approved.length * 1.6, 240))
    return false;
  if (unsafeClaims(text).length) return false;
  const known = new Set(digits([approved, ...facts].join(' ')));
  if (digits(text).some((n) => !known.has(n))) return false;
  if ((text.match(LINKS) ?? []).some((u) => !approved.includes(u)))
    return false;
  const asks = (t: string) => (t.match(/\?/g) ?? []).length;
  if (asks(text) !== asks(approved)) return false;
  // Every number that was approved (price, time) must survive.
  return digits(approved).every((n) => digits(text).includes(n));
}

/** Problems that stop a playbook from being approved. */
export function playbookProblems(pb: SalesPlaybook): string[] {
  const out: string[] = [];
  const check = (where: string, x: SalesSay) => {
    for (const [l, t] of Object.entries(x)) {
      for (const c of unsafeClaims(t))
        out.push(`${where} (${l}): contains ${c}`);
      if (/₹|\brs\.? ?\d|\brupees?\b/i.test(t) && !where.startsWith('Offer'))
        out.push(
          `${where} (${l}): prices come from the plan in the system, not from the playbook`,
        );
    }
  };
  check('Company', pb.company);
  for (const [k, v] of Object.entries(pb.benefits)) check(`Benefit ${k}`, v);
  for (const [k, v] of Object.entries(pb.segments))
    check(`Opening ${k}`, v.opener);
  for (const o of pb.objections) check(`Objection ${o.key}`, o.answer);
  for (const f of pb.faqs) check(`Question ${f.key}`, f.answer);
  for (const o of pb.offers) check(`Offer ${o.key}`, o.say);
  for (const t of pb.testimonials) check(`Testimonial ${t.salon}`, t.quote);
  const seen = new Set<string>();
  for (const k of [...pb.objections, ...pb.faqs].map((x) => x.key)) {
    if (seen.has(k)) out.push(`${k} is there twice`);
    seen.add(k);
  }
  return out;
}
