import { converse, newMemory, type SalesMemory } from './converse';
import { PLAYBOOK_SEED } from './playbook-seed';
import { simContext } from './simulate';
import { detectLanguage, parseWhen, understand } from './understand';

/** Everyday owner messages that once got "I did not understand" or a change of subject. */
const NOW = new Date('2026-12-29T05:00:00Z');
const base = simContext(NOW, [{ name: 'Basic', rupees: 999, days: 30 }], 14);
function chat(...lines: string[]) {
  let m: SalesMemory = newMemory(null);
  let language: 'en' | 'hinglish' | 'hi' = 'hinglish';
  return lines.map((line) => {
    language = detectLanguage(line).language ?? language;
    const u = understand(line, PLAYBOOK_SEED, NOW, m.pending === 'NEED');
    const t = converse(m, u, line, {
      ...base,
      playbook: PLAYBOOK_SEED,
      segment: 'SMALL_BARBER',
      language,
    });
    m = t.memory;
    return { u, t, m };
  });
}
/** The reply to one message, after the owner has heard about the Live Queue. */
const reply = (line: string) =>
  chat(
    'Namaste',
    'Haan main owner hoon',
    'Customer ko bahut wait karna padta hai',
    line,
  )[3];

describe('replies corrected after practice', () => {
  it.each([
    ['Commission lete ho kya?', 'COMMISSION'],
    ['Do you take commission?', 'COMMISSION'],
    ['Internet nahi hai shop mein', 'BAD_INTERNET'],
    ['Main already Fresha use karta hoon', 'USES_OTHER_APP'],
    ['Sochke batata hoon', 'THINK_ABOUT_IT'],
    ['Wife se puchke bataunga', 'PARTNER_DECIDES'],
    ['Yeh fraud to nahi hai?', 'NO_TRUST_ONLINE'],
    ['Payment online ho sakta hai?', 'ONLINE_PAYMENT'],
    ['Mere data ka kya hoga?', 'CUSTOMER_DATA'],
    ['Cancel kar sakte hain kabhi bhi?', 'STOP_USING'],
    ['Laptop chahiye kya?', 'NO_COMPUTER'],
    ['Agar problem aayi to kaun help karega?', 'SUPPORT'],
    ['Chhota shop hai mera, sirf ek chair', 'TOO_SMALL'],
    ['Mere 3 branch hain', 'BRANCH_CONTROL'],
    ['Mere customer to walk-in hi aate hain', 'WALK_IN_ONLY'],
    ['Koi fayda nahi hai iska', 'WHY_FASTQUE'],
    ['Where did you get my number?', 'HOW_GOT_NUMBER'],
    ['Kitne din mein chalu hoga', 'SETUP_TIME'],
    ['ok send me details', 'SEND_DETAILS'],
    ['What if customer does not come after booking?', 'NO_SHOWS'],
  ])('understands the worry in "%s"', (line, key) => {
    expect(reply(line).u.objections[0]).toBe(key);
  });

  it.each([
    ['Kaise kaam karta hai?', 'HOW_WORKS'],
    ['कैसे काम करता है?', 'HOW_WORKS'],
    ['Customer ko app download karna padega?', 'APP_DOWNLOAD'],
    ['iPhone pe chalega?', 'APP_DOWNLOAD'],
    ['Training doge?', 'TRAINING'],
    ['GST bill banega?', 'GST_BILL'],
    ['Home service bhi hai kya', 'HOME_SERVICE'],
    ['Website kya hai aapki', 'WEBSITE'],
    ['Kya customer ko reminder jaata hai?', 'REMINDERS'],
    ['Reviews ka kya system hai', 'REVIEWS'],
    ['Customer ka number milega mujhe?', 'CUSTOMER_LIST'],
    ['Can customer choose the barber?', 'CHOOSE_STAFF'],
    ['Can I change prices myself?', 'OWN_PRICES'],
    ['Offers laga sakte hain?', 'OWN_OFFERS'],
    ['Report milti hai kya roz ki', 'REPORTS'],
    ['Kya main ghar se dekh sakta hoon', 'REMOTE'],
    ['Staff ki attendance ho sakti hai?', 'ATTENDANCE'],
    ['Customer cancel kare to?', 'CUSTOMER_CANCELS'],
    ['Aadhaar dena padega?', 'DOCUMENTS'],
    ['Advance lena padega customer se?', 'ADVANCE'],
  ])('answers the question "%s"', (line, key) => {
    const { t, u } = reply(line);
    const faq = PLAYBOOK_SEED.faqs.find((x) => x.key === key)!;
    expect(u.faq).toBe(key);
    expect(Object.values(faq.answer).some((a) => t.text.includes(a))).toBe(
      true,
    );
  });

  it.each([
    'Free hai kya?',
    'Is it free?',
    'क्या यह फ्री है?',
    'Mahine ka kitna doge?',
  ])('tells the price for "%s"', (line) =>
    expect(reply(line).t.text).toContain('₹999'),
  );

  it('does not change the subject when a question is asked', () => {
    const { t } = reply('Kitna paisa lagega?');
    expect(t.text).not.toContain('FastQue page');
    expect(t.text).toContain('FastQue aapki shop mein kaam aayega?');
  });

  it('hears an invitation and keeps the day', () => {
    for (const line of ['Kal aana', 'Kal', 'Do din baad aana', 'आप कब आओगे'])
      expect(reply(line).m.agreed).toBe(true);
    expect(reply('Kal aana').m.proposedDay).toBe('2026-12-30');
    expect(reply('Shaam ko 9 baje aao').t.text).toContain('10 am');
    expect(reply('Agle hafte aao').u.later).toBe(false);
    expect(reply('Agle hafte baat karte hain').u.later).toBe(true);
  });

  it('does not take a refusal or news about the shop as an invitation', () => {
    for (const line of [
      'Aap mat aao',
      'Nahi aana',
      'Please dont come',
      'आप मत आना',
      'Customer ka aana kam ho gaya hai',
      'Customers aana band ho gaye',
      'Staff time par aana chahiye',
      'ग्राहक का आना कम हो गया है',
      'Kal customer bahut the',
      'Kal staff nahi tha',
      'Aaj band hai',
    ]) {
      const { u, m } = reply(line);
      expect([line, u.meet, m.agreed]).toEqual([line, false, false]);
    }
    // Only the refused day is left out, and an ordinary invitation still counts.
    for (const line of [
      'Sunday ko nahi aana, Monday ko aana',
      'Kal aana, customer kam hote hain',
      'Staff ke saath aana',
      'Kal 4 baje',
    ])
      expect([line, reply(line).m.agreed]).toEqual([line, true]);
  });

  it('does not take the closed day as the day of the visit', () => {
    const day = (x: string) => parseWhen(x, NOW)?.day ?? null;
    expect(day('Sunday ko band rehta hai, Monday 11 baje aana')).toBe(
      '2027-01-04',
    );
    expect(day('रविवार को बंद रहता है, सोमवार को 11 बजे आना')).toBe(
      '2027-01-04',
    );
    expect(day('Kal nahi, parso aao')).toBe('2026-12-31');
    expect(day('Sunday ko band rehta hai')).toBeNull();
    expect(day('Monday 11 baje')).toBe('2027-01-04');
  });

  it('answers in the language of the owner', () => {
    expect(
      detectLanguage('Agar problem aayi to kaun help karega?').language,
    ).toBe('hinglish');
    expect(detectLanguage('Customer care number do').language).toBeNull();
    expect(detectLanguage('Do you take commission').language).toBe('en');
  });

  it('still obeys a no and a stop', () => {
    expect(reply('Nahi chahiye bhai').t.effects).toEqual([{ type: 'REJECT' }]);
    expect(reply('Mat bhejo message').t.effects).toEqual([{ type: 'OPT_OUT' }]);
  });

  it('an owner who mentions haircuts is not taken for a customer', () => {
    expect(reply('Customer haircut ke liye aate hain').u.faq).toBeNull();
    expect(reply('Appointment chahiye haircut ke liye').u.faq).toBe(
      'IS_CUSTOMER',
    );
  });
});
