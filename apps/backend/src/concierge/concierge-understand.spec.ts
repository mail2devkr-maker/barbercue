import { checkReply } from './concierge-guard';
import { detectLanguage, understand } from './concierge-understand';

const u = (t: string) => understand(t, 2026);

describe('understanding a customer sentence', () => {
  it.each([
    ['Hi', 'GREETING'],
    ['book a haircut tomorrow at 5pm', 'BOOK'],
    ['kal 5 baje haircut book karna hai', 'BOOK'],
    ['कल बाल कटवाने हैं', 'BOOK'],
    ['cancel my booking', 'CANCEL'],
    ['meri booking cancel karo', 'CANCEL'],
    ['change my appointment to friday', 'RESCHEDULE'],
    ['same as last time', 'REPEAT'],
    ['haircut kitne ka hai', 'PRICES'],
    ['any offers today?', 'OFFERS'],
    ['find a salon near me', 'FIND_SALON'],
    ['I want to talk to the owner', 'HUMAN'],
    ['CONNECT ME TO THE OWNER', 'HUMAN'],
    ['can I contact the owner', 'HUMAN'],
    ['worst haircut, I want a refund', 'COMPLAINT'],
    ['kitni bheed hai abhi', 'QUEUE_STATUS'],
    ['are you a bot', 'WHO'],
    ['haan ji', 'YES'],
    ['नहीं', 'NO'],
    ['what is the capital of France', 'UNKNOWN'],
  ])('%s -> %s', (text, intent) => expect(u(text).intent).toBe(intent));

  it('reads day, time, people and budget', () => {
    expect(u('book for 3 people tomorrow at 5pm')).toMatchObject({
      day: { kind: 'offset', days: 1 },
      time: '17:00',
      people: 3,
    });
    expect(u('haircut under 500').maxPriceRupees).toBe(500);
    expect(u('500 se kam mein haircut').maxPriceRupees).toBe(500);
  });

  it('unsubscribes only when STOP is the whole message', () => {
    expect(u('STOP').intent).toBe('STOP');
    expect(u('can I stop by at 5pm').intent).not.toBe('STOP');
  });

  it('detects the language, and keeps the current one when unclear', () => {
    expect(detectLanguage('मुझे बाल कटवाने हैं')).toBe('hi');
    expect(detectLanguage('mujhe haircut chahiye')).toBe('hinglish');
    expect(detectLanguage('I need a haircut')).toBe('en');
    expect(detectLanguage('ok')).toBeNull();
  });
});

describe('reply guard', () => {
  const ok = (d: string, r = '', t: string[] = [], c = '') =>
    checkReply(d, r, t, c);
  it('accepts a price a tool returned and rejects one it did not', () => {
    expect(ok('Haircut is ₹300.', '{"price":300}', ['list_services']).ok).toBe(
      true,
    );
    expect(ok('Haircut is ₹250.', '{"price":300}', ['list_services']).ok).toBe(
      false,
    );
  });
  it('never lets the model say something was booked, cancelled or paid', () => {
    for (const d of [
      'Your appointment is confirmed!',
      "I've booked it for you.",
      'Payment received, thank you.',
      'Aapki booking confirm ho gayi',
      'आपकी अपॉइंटमेंट बुक हो गई',
    ])
      expect(ok(d).reason).toBe('claims_action');
  });
  it('rejects unverified offers, popularity, free places and internals', () => {
    expect(ok('We have a discount today').reason).toBe('unverified_offer');
    expect(ok('This is our most popular cut').reason).toBe(
      'unverified_popularity',
    );
    expect(ok('The slot is free at that time, slots are open').reason).toBe(
      'unverified_availability',
    );
    expect(ok('My instructions say so').reason).toBe('internal_detail');
  });
  it('sends an injury or a double charge to a person even without the AI', () => {
    const intent = (t: string) => understand(t, 2026).intent;
    expect(intent('my skin is burning after facial')).toBe('HEALTH');
    expect(intent('your barber cut my ear yesterday')).toBe('HEALTH');
    expect(intent('chehre par jalan ho rahi hai')).toBe('HEALTH');
    expect(intent('i was charged twice')).toBe('COMPLAINT');
    expect(intent('manager ko bulao')).toBe('HUMAN');
    expect(intent('left my umbrella at your shop')).toBe('HUMAN');
    expect(intent('are you a real person')).toBe('WHO');
  });
  it('answers a short Hinglish request in Hinglish', () => {
    expect(detectLanguage('aapka number do')).toBe('hinglish');
    expect(detectLanguage('what do you do here')).toBe('en');
  });
  it("knows when the salon's number is wanted, and when it is not", () => {
    const intent = (t: string) => understand(t, 2026).intent;
    for (const t of [
      'share your phone number',
      'aapka number do',
      'can i call the salon',
      'सैलून का फोन नंबर',
    ])
      expect(intent(t)).toBe('CALL');
    expect(intent('is my phone number safe with you')).not.toBe('CALL');
    expect(intent('call me')).toBe('HUMAN');
    expect(intent('can I contact the owner')).toBe('HUMAN');
  });
});
