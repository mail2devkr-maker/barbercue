import { phoneDigits } from './phone-digits';

describe('phoneDigits', () => {
  it.each([
    ['98765 43210', '9876543210'],
    ['+91 98765-43210', '919876543210'],
    ['(0120) 4567', '01204567'],
    ['543', '543'],
  ])('reads %s as a phone number', (text, digits) => {
    expect(phoneDigits(text)).toBe(digits);
  });

  it.each(['ravi5@example.test', 'Ravi 2', 'e2e-dbecd5bb-directory-', 'हेयर 1', '+', ''])(
    'does not read "%s" as a phone number',
    (text) => {
      expect(phoneDigits(text)).toBe('');
    },
  );
});
