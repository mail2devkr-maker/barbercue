/**
 * The digits to look for in phone numbers, or '' when the search text is not a phone number.
 * A name or an email with a digit in it ("ravi5@example.test") must not match every phone that has a 5.
 */
export function phoneDigits(text: string): string {
  return /^[\d\s+().-]+$/.test(text) ? text.replace(/\D/g, '') : '';
}
